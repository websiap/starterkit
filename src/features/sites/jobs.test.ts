// The job queue in the Db alarm (SPEC section 4, "Job queue"): one job per site, four sites at once, 40 requests per
// alarm, stale claims, paused sites. Sites here answer every call without checking signatures: connect.test.ts
// covers what a ping means for a site.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Actor, Site } from './contract'
import { JOB_LIMITS } from './jobs'
import { STATE } from './test-helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const raw = <T>(query: string, ...params: unknown[]) =>
  runInDurableObject(main(), (_, state) => state.storage.sql.exec(query, ...params).toArray() as T[])
const alarmAt = () => runInDurableObject(main(), (_, state) => state.storage.getAlarm())
/** One alarm, now. */
async function alarm() {
  await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
  await runDurableObjectAlarm(main())
}

const FUTURE = new Date(Date.now() + 60_000).toISOString()
const host = (i: number) => `s${i}.example.com`

/** `count` connected sites, s0.example.com and on. */
async function connectedSites(count: number, actor: Actor) {
  const ids: number[] = []
  for (let i = 0; i < count; i++) {
    const site = await database(env).sitesCreate(actor, `Situs ${i}`, i.toString(16).padStart(64, '0'), FUTURE)
    await raw("UPDATE sit_sites SET url = ?, ajax_url = ?, status = 'connected' WHERE id = ?",
      `https://${host(i)}`, `https://${host(i)}/wp-admin/admin-ajax.php`, site!.id)
    ids.push(site!.id)
  }
  return ids
}
const queue = (siteId: number, kind = 'sync') => raw("INSERT INTO sit_jobs (site_id, kind, run_at) VALUES (?, ?, '2000-01-01T00:00:00.000Z')", siteId, kind)

/** Sites that answer after `delayMs`, counting calls and how many run at once, per site and in all. */
function slowSites(delayMs = 20) {
  const seen = { calls: 0, now: 0, most: 0, perSite: new Map<string, number>(), overlap: false }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const site = new URL(input instanceof Request ? input.url : String(input)).host
    // Vulnerability lookups follow the first syncs (src/features/monitor/vulns.ts): not the queue's calls.
    if (site === 'www.wpvulnerability.net') return Response.json({ error: 0, data: { name: null, vulnerability: null } })
    seen.calls++
    seen.most = Math.max(seen.most, ++seen.now)
    if (seen.perSite.get(site)) seen.overlap = true
    seen.perSite.set(site, (seen.perSite.get(site) ?? 0) + 1)
    await new Promise(resolve => setTimeout(resolve, delayMs))
    seen.now--
    seen.perSite.set(site, seen.perSite.get(site)! - 1)
    return Response.json({ ok: true, ...STATE })
  })
  return seen
}

afterEach(() => { vi.restoreAllMocks() })

describe('the queue (TC-09)', () => {
  it('never runs two jobs of one site together, and runs at most four sites at once', { timeout: 30_000 }, async () => {
    const { user } = await bootstrapAdmin()
    const ids = await connectedSites(6, { id: user.id, role: 'admin', name: 'Admin' })
    for (const id of ids) await queue(id)
    for (let i = 0; i < 3; i++) await queue(ids[0])
    const seen = slowSites()
    await alarm()
    expect(seen.calls).toBe(9)
    expect(seen.overlap).toBe(false)
    expect(seen.most).toBe(JOB_LIMITS.slots)
    expect(await raw("SELECT status, count(*) AS n FROM sit_jobs GROUP BY status")).toEqual([{ status: 'done', n: 9 }])
    // Nothing is queued: the alarm waits for monitoring's next uptime check or vulnerability lookup (src/features/monitor).
    const [{ next }] = await raw<{ next: string }>('SELECT min(next_at) AS next FROM (SELECT next_at FROM mon_checks UNION ALL SELECT next_at FROM mon_vulns)')
    // A time already past (a lookup due) sets the alarm to now.
    const at = await alarmAt()
    expect(at).toBeGreaterThanOrEqual(Math.min(Date.parse(next), Date.now() - 5_000))
    expect(at).toBeLessThanOrEqual(Math.max(Date.parse(next), Date.now()))
  })

  it('makes at most 40 requests in one alarm and leaves the rest for the next', { timeout: 60_000 }, async () => {
    const { user } = await bootstrapAdmin()
    const ids = await connectedSites(45, { id: user.id, role: 'admin', name: 'Admin' })
    for (const id of ids) await queue(id)
    const seen = slowSites(1)
    await alarm()
    expect(seen.calls).toBe(40)
    expect(await raw("SELECT count(*) AS n FROM sit_jobs WHERE status = 'queued'")).toEqual([{ n: 5 }])
    expect(await alarmAt()).not.toBeNull()

    await runDurableObjectAlarm(main())
    expect(seen.calls).toBe(45)
    expect(await raw("SELECT count(*) AS n FROM sit_jobs WHERE status = 'done'")).toEqual([{ n: 45 }])
  })

  it('treats a job claimed by an alarm that died as timed out, and never sends it again', async () => {
    const { user } = await bootstrapAdmin()
    const [id] = await connectedSites(1, { id: user.id, role: 'admin', name: 'Admin' })
    const claimed = new Date(Date.now() - JOB_LIMITS.staleMs - 1_000).toISOString()
    await raw("INSERT INTO sit_jobs (site_id, kind, payload, status, claimed_at) VALUES (?, 'ping', ?, 'running', ?)",
      id, JSON.stringify({ log_as: 'Periksa koneksi', actor: 'Admin' }), claimed)
    const seen = slowSites()
    await alarm()
    expect(seen.calls).toBe(0)
    const [job] = await raw<{ status: string; result: string }>('SELECT status, result FROM sit_jobs')
    expect(job.status).toBe('failed')
    expect(JSON.parse(job.result)).toEqual({ error: 'Waktu habis: pekerjaan berhenti sebelum selesai.' })
    expect(await raw('SELECT status, error FROM sit_sites')).toEqual([{ status: 'error', error: 'Waktu habis: pekerjaan berhenti sebelum selesai.' }])
    expect(await raw('SELECT actor_name, action, result FROM sit_activity WHERE action = ?', 'Periksa koneksi'))
      .toEqual([{ actor_name: 'Admin', action: 'Periksa koneksi', result: 'gagal' }])
  })

  it('fails a job of a kind it does not know without calling the site', async () => {
    const { user } = await bootstrapAdmin()
    const [id] = await connectedSites(1, { id: user.id, role: 'admin', name: 'Admin' })
    await queue(id, 'nothing')
    const seen = slowSites()
    await alarm()
    expect(seen.calls).toBe(0)
    expect(await raw('SELECT status, result FROM sit_jobs')).toEqual([{ status: 'failed', result: JSON.stringify({ error: 'Jenis pekerjaan ini tidak dikenal.' }) }])
  })
})

describe('Coba lagi', () => {
  it('queues one check however often it is pressed, and shows the site busy until it ran', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const [id] = await connectedSites(1, { id: user.id, role: 'admin', name: 'Admin' })
    const sync = () => call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    expect((await sync()).status).toBe(202)
    await sync()
    expect(await raw('SELECT kind FROM sit_jobs')).toEqual([{ kind: 'sync' }])
    expect(await (await call(`/api/sites/${id}`, { cookie })).json<Site>()).toMatchObject({ busy: true })
    expect(await alarmAt()).not.toBeNull()

    slowSites()
    await runDurableObjectAlarm(main())
    expect(await (await call(`/api/sites/${id}`, { cookie })).json<Site>()).toMatchObject({ busy: false, status: 'connected' })
    expect(await raw('SELECT created_by FROM sit_jobs')).toEqual([{ created_by: user.id }])
  })

  it('gives a paused site no jobs (TC-12)', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const [id] = await connectedSites(1, { id: user.id, role: 'admin', name: 'Admin' })
    await queue(id)
    await raw("UPDATE sit_sites SET status = 'paused' WHERE id = ?", id)
    const response = await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    expect(await response.json()).toEqual({ queued: 0, paused: 1, unenrolled: 0 })

    const seen = slowSites()
    await alarm()
    expect(seen.calls).toBe(0)
    expect(await raw('SELECT status, result FROM sit_jobs')).toEqual([{ status: 'failed', result: JSON.stringify({ error: 'Situs sedang dijeda.' }) }])
  })
})

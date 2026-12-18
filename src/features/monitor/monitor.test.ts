// Uptime checks, incidents, daily totals, and the daily sync (SPEC section 9), run by the Db alarm against the fake
// site of sites/test-helpers.ts. Alerts come with the next step.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { addSite, connect, drain, fakeSite, main, raw } from '@/features/sites/test-helpers'
import { summarize, type MonitorPanel } from './contract'
import { MONITOR_LIMITS } from './server'

afterEach(() => { vi.restoreAllMocks() })

async function connected(cookie: string, name = 'Zaduna', host = 'wp.example.com') {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  return { site, id: ticket.site.id }
}

/** Makes the site's uptime check due, then runs one alarm. */
async function check(id: number) {
  await raw("UPDATE mon_checks SET next_at = '2000-01-01T00:00:00.000Z' WHERE site_id = ?", id)
  await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
  await runDurableObjectAlarm(main())
}
const panel = async (cookie: string, id: number) => (await call(`/api/sites/${id}/monitor`, { cookie })).json<MonitorPanel>()
const settings = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/monitor`, { method: 'PUT', cookie, body })
const incidents = (id: number) => raw<{ ended_at: string | null; problem: string }>('SELECT ended_at, problem FROM mon_incidents WHERE site_id = ? ORDER BY id', id)
const broken = () => new Response('Fatal error', { status: 500 })

describe('uptime (TC-20)', () => {
  it('opens no incident on one failure, opens one on the second, and closes it on a success', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    expect(await raw('SELECT interval, keyword FROM mon_checks WHERE site_id = ?', id)).toEqual([{ interval: 5, keyword: '' }])

    site.home = broken
    await check(id)
    expect(await incidents(id)).toEqual([])
    const [retry] = await raw<{ next_at: string; last_at: string }>('SELECT next_at, last_at FROM mon_checks WHERE site_id = ?', id)
    // The failure is checked again about a minute later, not after the site's interval.
    expect(Date.parse(retry.next_at) - Date.parse(retry.last_at)).toBeLessThanOrEqual(2 * 60_000)

    await check(id)
    expect(await incidents(id)).toEqual([{ ended_at: null, problem: 'Beranda menjawab HTTP 500.' }])
    await check(id)
    expect((await incidents(id)).length).toBe(1)
    expect((await panel(cookie, id)).down_since).not.toBeNull()

    site.home = () => new Response('<title>Beranda</title>')
    await check(id)
    const [closed] = await incidents(id)
    expect(closed.ended_at).not.toBeNull()
    expect(await panel(cookie, id)).toMatchObject({ down_since: null, last: { ok: true, problem: null } })
  })

  it('does not count a failure followed by a success as an incident', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.home = broken
    await check(id)
    site.home = () => new Response('<title>Beranda</title>')
    await check(id)
    site.home = broken
    await check(id)
    expect(await incidents(id)).toEqual([])
  })
})

describe('what counts as down (TC-21)', () => {
  it('counts a missing keyword as down, case ignored', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    expect((await settings(cookie, id, { interval: 15, keyword: '  Toko Zaduna ' })).status).toBe(200)
    site.home = () => new Response('<h1>toko zaduna</h1>')
    await check(id)
    expect(await panel(cookie, id)).toMatchObject({ interval: 15, keyword: 'Toko Zaduna', last: { ok: true } })

    site.home = () => new Response('<h1>Situs sedang dalam perawatan</h1>')
    await check(id)
    expect((await panel(cookie, id)).last).toMatchObject({ ok: false, problem: 'tidak memuat kata kunci "Toko Zaduna"' })
  })

  it('does not check a paused site, or one whose checks are off', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const visits = site.visits
    expect((await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })).status).toBe(200)
    await check(id)
    expect(site.visits).toBe(visits)
    expect(await panel(cookie, id)).toMatchObject({ watched: false, last: null })

    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: false } })
    await drain()
    const resumed = site.visits
    await settings(cookie, id, { interval: 0, keyword: '' })
    await check(id)
    expect(site.visits).toBe(resumed)
    expect(await panel(cookie, id)).toMatchObject({ interval: 0, watched: false })
  })

  it('ends an open incident when checks are turned off', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.home = broken
    await check(id)
    await check(id)
    await settings(cookie, id, { interval: 0, keyword: '' })
    expect((await incidents(id))[0].ended_at).not.toBeNull()
  })

  it('refuses intervals and keywords outside the choices', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await addSite(cookie).then(ticket => ticket.site)
    expect((await settings(cookie, id, { interval: 10, keyword: '' })).status).toBe(400)
    expect((await settings(cookie, id, { interval: 5, keyword: 'x'.repeat(101) })).status).toBe(400)
    expect((await settings(cookie, 9999, { interval: 5, keyword: '' })).status).toBe(404)
  })
})

describe('totals (TC-22)', () => {
  it('reports the share of checks that passed and their average time', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    for (const ok of [true, true, false, true]) {
      site.home = ok ? () => new Response('<title>Beranda</title>') : broken
      await check(id)
    }
    const [today] = await raw<{ checks: number; failures: number }>('SELECT checks, failures FROM mon_daily WHERE site_id = ?', id)
    expect(today).toMatchObject({ checks: 4, failures: 1 })
    expect((await panel(cookie, id)).uptime).toEqual({ d7: 75, d30: 75 })
  })

  it('sums only the days in range', () => {
    const days = [
      { day: '2026-12-01', checks: 100, failures: 100, total_ms: 0 },
      { day: '2026-12-15', checks: 10, failures: 1, total_ms: 900 },
      { day: '2026-12-16', checks: 10, failures: 0, total_ms: 1000 },
    ]
    expect(summarize(days, '2026-12-12')).toEqual({ uptime: 95, avg_ms: 100 })
    expect(summarize(days, '2026-11-20')).toEqual({ uptime: 19 / 120 * 100, avg_ms: 100 })
    expect(summarize([], '2026-12-12')).toEqual({ uptime: null, avg_ms: null })
  })
})

describe('daily sync', () => {
  it('syncs each site once a day and keeps its time of day', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const [{ sync_at }] = await raw<{ sync_at: string }>('SELECT sync_at FROM mon_checks WHERE site_id = ?', id)
    expect(Date.parse(sync_at)).toBeGreaterThan(Date.now() + MONITOR_LIMITS.dayMs - 60_000)

    const due = new Date(Date.now() - 3 * 60_000).toISOString()
    await raw('UPDATE mon_checks SET sync_at = ? WHERE site_id = ?', due, id)
    const syncs = site.actions.filter(action => action === 'state').length
    await drain()
    expect(site.actions.filter(action => action === 'state').length).toBe(syncs + 1)
    const [after] = await raw<{ sync_at: string }>('SELECT sync_at FROM mon_checks WHERE site_id = ?', id)
    expect(Date.parse(after.sync_at)).toBe(Date.parse(due) + MONITOR_LIMITS.dayMs)
  })

  it('does not sync a paused site', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    await raw("UPDATE mon_checks SET sync_at = '2000-01-01T00:00:00.000Z' WHERE site_id = ?", id)
    const calls = site.actions.length
    await drain()
    expect(site.actions.length).toBe(calls)
  })
})

describe('budget', () => {
  it('leaves the job queue what the checks did not use of the alarm\'s 40 requests', { timeout: 60_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const ids: number[] = []
    for (let i = 0; i < 25; i++) ids.push((await connected(cookie, `Situs ${i}`, `s${i}.example.com`)).id)
    await raw("UPDATE mon_checks SET next_at = '2000-01-01T00:00:00.000Z'")
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    const [{ checked }] = await raw<{ checked: number }>("SELECT count(*) AS checked FROM mon_checks WHERE next_at > '2000-01-01T00:00:00.000Z'")
    expect(checked).toBe(MONITOR_LIMITS.checksPerAlarm)
    await runDurableObjectAlarm(main())
    const [{ left }] = await raw<{ left: number }>("SELECT count(*) AS left FROM mon_checks WHERE next_at = '2000-01-01T00:00:00.000Z'")
    expect(left).toBe(0)
  })
})

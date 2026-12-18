// Updates through the queue (SPEC section 7), the dashboard's side, against the fake site of test-helpers.ts: one job
// per item in install order, the connector's refusals as messages, and TC-10 (a change that timed out is not sent
// again; the next sync decides). The connector's side (TC-17) is wordpress/jagawp-connector/tests/updates.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { parseSnapshot, parseUpdateItems, SITE_MESSAGES, updateApplied, type ActivityEntry, type BatchResult, type Site } from './contract'
import { JOB_LIMITS } from './jobs'
import { addSite, applyUpdate, connect, drain, fakeSite, getSite, member, raw, STATE } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const YOAST = { kind: 'plugin', file: 'wordpress-seo/wp-seo.php' } as const
const ASTRA = { kind: 'theme', file: 'astra' } as const
const TRANSLATIONS = { kind: 'translation', file: 'translations' } as const

async function connected(cookie: string, name = 'Zaduna', host = 'wp.example.com') {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  return { site, id: ticket.site.id }
}
const start = (cookie: string, items: unknown) => call('/api/batches', { method: 'POST', cookie, body: { items } })
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const jobs = (id: number) => raw<{ kind: string; status: string; result: string; batch_id: string | null }>(
  'SELECT kind, status, result, batch_id FROM sit_jobs WHERE site_id = ? ORDER BY id', id)
const updateJobs = async (id: number) => (await jobs(id)).filter(job => job.kind === 'update')
  .map(job => ({ status: job.status, ...JSON.parse(job.result ?? '{}') as Record<string, unknown> }) as { status: string; [key: string]: unknown })
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }

describe('Mulai pembaruan', () => {
  it('makes one job per item, runs them in install order, then syncs (TC-14 order)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const response = await start(cookie, [{ site: id, ...TRANSLATIONS }, { site: id, ...ASTRA }, { site: id, ...YOAST }])
    expect(response.status).toBe(202)
    const batch = await response.json<BatchResult>()
    expect(batch).toMatchObject({ queued: 3, skipped: 0 })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Mulai pembaruan', target: '3 item', result: 'berhasil' })

    const before = site.actions.length
    await drain()
    expect(site.updates).toEqual([YOAST, ASTRA, TRANSLATIONS])
    expect(site.actions.slice(before)).toEqual(['update', 'update', 'update', 'state'])
    expect(await updateJobs(id)).toEqual([{ status: 'done', version: '27.3' }, { status: 'done', version: '4.12.2' }, { status: 'done', version: null }])
    expect((await jobs(id)).filter(job => job.kind === 'update').every(job => job.batch_id === batch.batch)).toBe(true)
    expect(await getSite(cookie, id)).toMatchObject<Partial<Site>>({ updates: 0, busy: false })
    expect((await activity(cookie, id)).slice(0, 4).map(entry => [entry.action, entry.target, entry.result])).toEqual([
      ['Sinkronkan', 'https://wp.example.com', 'berhasil'],
      ['Perbarui terjemahan', '2 terjemahan', 'berhasil'],
      ['Perbarui tema', 'Astra 4.12.0 → 4.12.2', 'berhasil'],
      ['Perbarui plugin', 'Yoast SEO 27.1 → 27.3', 'berhasil'],
    ])
  })

  it('skips items the snapshot does not offer and sites that are not connected', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const paused = await connected(cookie, 'Dijeda', 'paused.example.com')
    await call(`/api/sites/${paused.id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    const pending = await addSite(cookie, 'Baru')
    const response = await start(cookie, [
      { site: id, ...YOAST }, { site: id, kind: 'plugin', file: 'akismet/akismet.php' }, { site: id, kind: 'core', file: 'wordpress' },
      { site: paused.id, ...YOAST }, { site: pending.site.id, ...YOAST }, { site: 9999, ...YOAST },
    ])
    expect(await response.json()).toMatchObject({ queued: 1, skipped: 5 })
    await drain()
    expect(site.updates).toEqual([YOAST])
    expect(paused.site.updates).toEqual([])
  })

  it('refuses an empty or malformed choice, and answers 404 to a member (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    for (const items of [undefined, [], [{ site: id, kind: 'database', file: 'x' }], [{ site: 'x', ...YOAST }]]) {
      const response = await start(cookie, items)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: SITE_MESSAGES.noItems })
    }
    expect((await start(await member(cookie), [{ site: id, ...YOAST }])).status).toBe(404)
    expect(await updateJobs(id)).toEqual([])
    expect(site.updates).toEqual([])
  })
})

describe('update results', () => {
  it('shows each known refusal and WordPress’s own message, and does not stop the site’s other items', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.update = args => args.kind === 'plugin' ? Response.json({ ok: false, error: 'failed', code: 'file_mods', message: '' }, { status: 422 })
      : args.kind === 'theme' ? Response.json({ ok: false, error: 'failed', code: 'update_failed', message: 'Download failed.  Not Found' }, { status: 422 })
        : applyUpdate(site, args)
    await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }, { site: id, ...TRANSLATIONS }])
    await drain()
    expect(await updateJobs(id)).toEqual([
      { status: 'failed', error: 'Situs ini melarang perubahan file (DISALLOW_FILE_MODS).' },
      { status: 'failed', error: 'Pembaruan gagal di situs: Download failed. Not Found' },
      { status: 'done', version: null },
    ])
    expect(await activity(cookie, id)).toContainEqual(expect.objectContaining({ action: 'Perbarui plugin', result: 'gagal', detail: SITE_MESSAGES.fileMods }))
  })

  it('maps the other refusals to their messages', async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const codes = ['no_package', 'no_update', 'credentials']
    site.update = () => Response.json({ ok: false, error: 'failed', code: codes.shift(), message: '' }, { status: 422 })
    await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }, { site: id, ...TRANSLATIONS }])
    await drain()
    expect((await updateJobs(id)).map(job => job.error)).toEqual([SITE_MESSAGES.noPackage, SITE_MESSAGES.noUpdate, SITE_MESSAGES.credentials])
  })

  it('fails an update after which the site reports the old version', async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.update = () => Response.json({ ok: true, version: '27.1' })
    await start(cookie, [{ site: id, ...YOAST }])
    await drain()
    expect(await updateJobs(id)).toEqual([{ status: 'failed', error: SITE_MESSAGES.unchanged }])
  })
})

describe('TC-10: a change whose result is unknown', () => {
  it('is not sent again, and the next sync marks it done when the new version is installed', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.update = args => { applyUpdate(site, args); return timeout() }
    await start(cookie, [{ site: id, ...YOAST }])
    await drain()
    expect(site.updates).toEqual([YOAST])
    expect(await updateJobs(id)).toEqual([{ status: 'done', settled: true }])
    const entries = await activity(cookie, id)
    expect(entries.slice(0, 3).map(entry => [entry.action, entry.result, entry.detail])).toEqual([
      ['Perbarui plugin', 'berhasil', 'Dipastikan dari sinkronisasi setelah hasilnya tidak diketahui.'],
      ['Sinkronkan', 'berhasil', ''],
      ['Perbarui plugin', 'tidak diketahui', 'Waktu habis: situs tidak menjawab dalam 120 detik. Sinkronisasi berikutnya memastikan hasilnya.'],
    ])
  })

  it('is marked failed by the next sync when the old version is still installed, and stays unknown while the site is down', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    // The update answers 500, and the site is down for the sync after it: the update stays unknown.
    site.update = () => { site.mode = 'unreachable'; return new Response('Fatal error', { status: 500 }) }
    await start(cookie, [{ site: id, ...YOAST }])
    await drain()
    expect(await updateJobs(id)).toEqual([{ status: 'unknown', error: 'Situs mengalami galat (HTTP 500).' }])
    site.mode = 'ok'
    await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    await drain()
    expect(site.updates).toEqual([YOAST])
    expect(await updateJobs(id)).toEqual([{ status: 'failed', error: SITE_MESSAGES.unchanged, settled: true }])
  })

  it('treats an update whose alarm died as unknown, and syncs', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const claimed = new Date(Date.now() - JOB_LIMITS.staleMs - 1_000).toISOString()
    const payload = JSON.stringify({ kind: 'plugin', file: YOAST.file, name: 'Yoast SEO', from: '27.1', to: '27.3', actor: 'admin' })
    await raw("INSERT INTO sit_jobs (site_id, kind, payload, status, claimed_at) VALUES (?, 'update', ?, 'running', ?)", id, payload, claimed)
    applyUpdate(site, YOAST)
    await drain()
    expect(site.updates).toEqual([])
    expect(await updateJobs(id)).toEqual([{ status: 'done', settled: true }])
    expect((await activity(cookie, id)).map(entry => entry.result)).toContain('tidak diketahui')
  })
})

describe('contract', () => {
  it('reads a choice of updates, dropping repeats', () => {
    expect(parseUpdateItems([{ site: 1, ...YOAST }, { site: 1, ...YOAST }, { site: 2, kind: 'core', file: 'wordpress' }]))
      .toEqual([{ site: 1, ...YOAST }, { site: 2, kind: 'core', file: 'wordpress' }])
    expect(parseUpdateItems(Array.from({ length: 501 }, (_, i) => ({ site: i, ...YOAST })))).toBeNull()
  })

  it('decides from a snapshot whether an update was applied', () => {
    const snapshot = parseSnapshot({ ...STATE, wp: '7.3', translations: 1 })!
    expect(updateApplied(snapshot, { kind: 'plugin', file: YOAST.file, from: '27.1' })).toBe(false)
    expect(updateApplied(snapshot, { kind: 'plugin', file: YOAST.file, from: '27.0' })).toBe(true)
    expect(updateApplied(snapshot, { kind: 'plugin', file: 'gone/gone.php', from: '1.0' })).toBe(false)
    expect(updateApplied(snapshot, { kind: 'core', file: 'wordpress', from: '7.2' })).toBe(true)
    expect(updateApplied(snapshot, { kind: 'translation', file: 'translations', from: '' })).toBe(false)
  })
})

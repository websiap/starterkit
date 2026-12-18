// Updates through the queue (SPEC section 7), the dashboard's side, against the fake site of test-helpers.ts: one job
// per item in install order, the connector's refusals as messages, and TC-10 (a change that timed out is not sent
// again; the next sync decides). The connector's side (TC-17) is wordpress/jagawp-connector/tests/updates.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import {
  CONNECTOR, CONNECTOR_FILE, homeBrokeAfter, parseSnapshot, parseUpdateItems, SITE_MESSAGES, updateApplied,
  type ActivityEntry, type AvailableUpdate, type Batch, type BatchResult, type BatchSummary, type Site,
} from './contract'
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
/** The site's update jobs as status and result; `home_before` (checked in "Cek beranda") left out. */
const updateJobs = async (id: number) => (await jobs(id)).filter(job => job.kind === 'update').map(job => {
  const { home_before: _, ...result } = JSON.parse(job.result ?? '{}') as Record<string, unknown>
  return { status: job.status, ...result } as { status: string; [key: string]: unknown }
})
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

describe('connector update (SPEC section 10)', () => {
  const CONNECTOR_ITEM = { kind: 'connector', file: CONNECTOR_FILE } as const
  const updates = async (cookie: string, id: number) =>
    (await (await call(`/api/updates?sites=${id}`, { cookie })).json<AvailableUpdate[]>()).filter(update => update.kind === 'connector')

  it('is offered to a connector that can update itself, last, and sends the zip’s version and hash', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.state = { ...site.state, connector: '0.1.9', self_update: true }
    await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    await drain()
    expect(await updates(cookie, id)).toEqual([expect.objectContaining({ ...CONNECTOR_ITEM, from: '0.1.9', to: CONNECTOR.version })])

    await start(cookie, [{ site: id, ...CONNECTOR_ITEM }, { site: id, ...YOAST }])
    await drain()
    expect(site.updates.map(args => args.kind)).toEqual(['plugin', 'connector'])
    expect(site.updates[1]).toEqual({ kind: 'connector', version: CONNECTOR.version, sha256: CONNECTOR.sha256 })
    expect(CONNECTOR.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(await updateJobs(id)).toEqual([{ status: 'done', version: '27.3' }, { status: 'done', version: CONNECTOR.version }])
    expect(await activity(cookie, id)).toContainEqual(expect.objectContaining({ action: 'Perbarui connector', result: 'berhasil', target: `Jagawp Connector 0.1.9 → ${CONNECTOR.version}` }))
    expect(await updates(cookie, id)).toEqual([])
  })

  it('is not offered to a connector that cannot update itself, nor to a current one', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    expect(await updates(cookie, id)).toEqual([])
    site.state = { ...site.state, connector: CONNECTOR.version, self_update: true }
    await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    await drain()
    expect(await updates(cookie, id)).toEqual([])
  })

  it('shows the connector’s refusals of the zip', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.state = { ...site.state, connector: '0.1.9', self_update: true }
    await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    await drain()
    site.update = () => Response.json({ ok: false, error: 'failed', code: 'checksum', message: '' }, { status: 422 })
    await start(cookie, [{ site: id, ...CONNECTOR_ITEM }])
    await drain()
    expect(await updateJobs(id)).toEqual([{ status: 'failed', error: SITE_MESSAGES.checksum }])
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
    expect(await updateJobs(id)).toEqual([{ status: 'unknown', error: 'Situs mengalami galat (HTTP 500).', home: 'Beranda tidak bisa dibuka sesudahnya.' }])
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

describe('Cek beranda', () => {
  const broken = () => new Response('<!doctype html><title>Galat</title>', { status: 500 })
  const critical = () => new Response('<body id="error-page"><div class="wp-die-message"><p>Ada kesalahan kritis di situs web ini.</p></div></body>')

  it('opens the home page before the first item and after each, and records it once', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const { batch } = await (await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }])).json<BatchResult>()
    await drain()
    expect(site.visits).toBe(3)
    expect((await jobs(id)).filter(job => job.kind === 'update').map(job => JSON.parse(job.result).home_before)).toEqual([true, undefined])
    const progress = await (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()
    expect(progress.sites).toEqual([{ id, name: 'Zaduna', home: 'ok', busy: false }])
  })

  it('cancels the rest of a site whose home page breaks, and only that site (TC-15)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const other = await connected(cookie, 'Lain', 'other.example.com')
    site.update = args => { site.home = broken; return applyUpdate(site, args) }
    const { batch } = await (await start(cookie, [
      { site: id, ...YOAST }, { site: id, ...ASTRA }, { site: id, ...TRANSLATIONS },
      { site: other.id, ...YOAST }, { site: other.id, ...ASTRA },
    ])).json<BatchResult>()
    await drain()
    expect(site.updates).toEqual([YOAST])
    expect(other.site.updates).toEqual([YOAST, ASTRA])
    const stopped = homeBrokeAfter('Yoast SEO')
    expect(await updateJobs(id)).toEqual([
      { status: 'done', version: '27.3', home: 'Beranda menjawab HTTP 500 sesudahnya.' },
      { status: 'failed', error: stopped, cancelled: true },
      { status: 'failed', error: stopped, cancelled: true },
    ])
    expect((await updateJobs(other.id)).map(job => job.status)).toEqual(['done', 'done'])
    const progress = await (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()
    expect(progress.items.map(item => [item.site, item.status, item.error, item.note])).toEqual([
      [id, 'done', null, 'Beranda menjawab HTTP 500 sesudahnya.'],
      [id, 'cancelled', stopped, null],
      [id, 'cancelled', stopped, null],
      [other.id, 'done', null, null],
      [other.id, 'done', null, null],
    ])
    expect((await activity(cookie, id)).filter(entry => entry.detail === stopped).map(entry => entry.action).sort())
      .toEqual(['Perbarui tema', 'Perbarui terjemahan'])
  })

  it('takes WordPress’s critical error page as broken', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.update = args => { site.home = critical; return applyUpdate(site, args) }
    await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }])
    await drain()
    expect((await updateJobs(id)).map(job => [job.status, job.home ?? job.error])).toEqual([
      ['done', 'Beranda menampilkan galat kritis WordPress sesudahnya.'],
      ['failed', homeBrokeAfter('Yoast SEO')],
    ])
  })

  it('does not cancel anything when the home page was already broken (TC-16)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    site.home = broken
    const { batch } = await (await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }, { site: id, ...TRANSLATIONS }])).json<BatchResult>()
    await drain()
    expect(site.updates).toEqual([YOAST, ASTRA, TRANSLATIONS])
    expect(await updateJobs(id)).toEqual([{ status: 'done', version: '27.3' }, { status: 'done', version: '4.12.2' }, { status: 'done', version: null }])
    expect((await (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()).sites[0].home).toBe('broken')
  })
})

describe('Pembaruan page and batches', () => {
  it('lists the connected sites’ updates, marks the ones running, and skips them when chosen again', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie)
    const paused = await connected(cookie, 'Dijeda', 'paused.example.com')
    await call(`/api/sites/${paused.id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    const list = async () => (await call('/api/updates', { cookie })).json<AvailableUpdate[]>()
    expect((await list()).map(update => [update.site, update.site_name, update.kind, update.name, update.running])).toEqual([
      [id, 'Zaduna', 'plugin', 'Yoast SEO', false],
      [id, 'Zaduna', 'theme', 'Astra', false],
      [id, 'Zaduna', 'translation', '2 terjemahan', false],
    ])
    await start(cookie, [{ site: id, ...YOAST }])
    expect((await list()).map(update => update.running)).toEqual([true, false, false])
    const again = await start(cookie, [{ site: id, ...YOAST }])
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ error: SITE_MESSAGES.nothingQueued })
    expect(await start(cookie, [{ site: id, ...YOAST }, { site: id, ...ASTRA }]).then(r => r.json())).toMatchObject({ queued: 1, skipped: 1 })
  })

  it('shows a batch’s progress and the latest batches; 404 for an unknown batch and for a member (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie)
    const { batch } = await (await start(cookie, [{ site: id, ...YOAST }, { site: id, ...TRANSLATIONS }])).json<BatchResult>()
    const before = await (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()
    expect(before).toMatchObject({ id: batch, actor: 'owner', sites: [{ id, name: 'Zaduna', home: null, busy: true }] })
    expect(before.items.map(item => [item.kind, item.name, item.from, item.to, item.status])).toEqual([
      ['plugin', 'Yoast SEO', '27.1', '27.3', 'queued'],
      ['translation', '2 terjemahan', '', '', 'queued'],
    ])
    await drain()
    expect((await (await call(`/api/batches/${batch}`, { cookie })).json<Batch>()).items.map(item => item.status)).toEqual(['done', 'done'])
    expect(await (await call('/api/batches', { cookie })).json<BatchSummary[]>())
      .toEqual([{ id: batch, created_at: before.created_at, actor: 'owner', sites: 1, items: 2, finished: 2, failed: 0 }])

    expect((await call('/api/batches/00000000-0000-4000-8000-000000000000', { cookie })).status).toBe(404)
    expect((await call('/api/batches/abc', { cookie })).status).toBe(404)
    const other = await member(cookie)
    expect((await call(`/api/batches/${batch}`, { cookie: other })).status).toBe(404)
    expect(await (await call('/api/batches', { cookie: other })).json()).toEqual([])
    expect(await (await call('/api/updates', { cookie: other })).json()).toEqual([])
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
    expect(updateApplied(snapshot, { kind: 'connector', file: CONNECTOR_FILE, from: '0.1.0' })).toBe(false)
    expect(updateApplied(snapshot, { kind: 'connector', file: CONNECTOR_FILE, from: '0.0.9' })).toBe(true)
  })
})

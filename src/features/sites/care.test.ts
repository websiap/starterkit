// Perawatan (SPEC section 10), the dashboard's side, against the fake site of test-helpers.ts: maintenance mode (TC-30: the words
// reach the site, the page shows the state at once, and the uptime check does not call it an outage) and the cleanup (TC-31: a count
// and a run ask the site the same thing, and what a run deleted is logged). The connector's side, on a real WordPress, is
// wordpress/jagawp-connector/tests/care.ts.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { MAINTENANCE_DEFAULTS, parseSnapshot, SITE_MESSAGES, type ActivityEntry, type Snapshot } from './contract'
import { checkHome } from './remote'
import { addSite, connect, fakeSite, HOME, member, retry, STATE } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

/** A connected site with a connector that has these features, synced so that the dashboard has its snapshot. */
async function ready() {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.3.0' }
  await retry(cookie, ticket.site.id)
  site.commands.length = 0
  return { cookie, site, id: ticket.site.id }
}
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const snapshotOf = async (cookie: string, id: number) => (await (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ snapshot: Snapshot }>()).snapshot
const failure = (code: string, message = '') => Response.json({ ok: false, error: 'failed', code, message }, { status: 422 })
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }

const WORDS = { title: 'Kembali sebentar lagi', message: 'Kami sedang memperbarui situs.\nTerima kasih.' }
const maintenance = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/maintenance`, { method: 'POST', cookie, body })
const countPath = (id: number, query = 'revisions=3&transients=1&spam=1') => `/api/sites/${id}/cleanup?${query}`
const count = (cookie: string, id: number, query?: string) => call(countPath(id, query), { cookie })
const clean = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/cleanup`, { method: 'POST', cookie, body })

describe('Mode pemeliharaan', () => {
  it('turns it on with the words, shows it in the snapshot at once, and logs it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: false, ...MAINTENANCE_DEFAULTS })
    const response = await maintenance(cookie, id, { on: true, ...WORDS })
    expect([response.status, await response.json()]).toEqual([200, { on: true, ...WORDS }])
    // The command carries the switch and the words, nothing else.
    expect(site.commands).toEqual([{ action: 'maintenance', args: { on: true, ...WORDS } }])
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: true, ...WORDS })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Nyalakan mode pemeliharaan', target: WORDS.title, result: 'berhasil', detail: '' })
  })

  it('turns it off and keeps the words for the next time', { timeout: 20_000 }, async () => {
    const { cookie, id } = await ready()
    await maintenance(cookie, id, { on: true, ...WORDS })
    const response = await maintenance(cookie, id, { on: false, ...WORDS })
    expect(await response.json()).toEqual({ on: false, ...WORDS })
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: false, ...WORDS })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Matikan mode pemeliharaan', target: '', result: 'berhasil' })
  })

  it('takes what the site keeps, which may differ from what was typed, and trims the words', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.maintenance = () => Response.json({ ok: true, on: true, title: 'Judul bersih', message: 'Pesan bersih' })
    const response = await maintenance(cookie, id, { on: true, title: '  <b>Judul</b> bersih  ', message: ' Pesan <i>bersih</i> ' })
    expect(await response.json()).toEqual({ on: true, title: 'Judul bersih', message: 'Pesan bersih' })
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: true, title: 'Judul bersih', message: 'Pesan bersih' })
    expect(site.commands[0].args).toEqual({ on: true, title: '<b>Judul</b> bersih', message: 'Pesan <i>bersih</i>' })
  })

  it('learns the state from a sync, as WP Admin or another tool left it, and shows the default words for a connector that does not say', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.state = { ...site.state, maintenance: { on: true, title: 'Diatur di WordPress', message: 'Sedang ditutup.' } }
    await retry(cookie, id)
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: true, title: 'Diatur di WordPress', message: 'Sedang ditutup.' })
    const { maintenance: _, ...older } = STATE
    expect(parseSnapshot(older)?.maintenance).toEqual({ on: false, ...MAINTENANCE_DEFAULTS })
    expect(parseSnapshot({ ...older, maintenance: { on: 'ya', title: 'x', message: 'y' } })?.maintenance).toEqual({ on: false, ...MAINTENANCE_DEFAULTS })
  })

  it('shows a snapshot stored before maintenance mode existed as off with the default words, and a toggle still writes into it', { timeout: 20_000 }, async () => {
    const { cookie, id } = await ready()
    // A row as an earlier version of the dashboard wrote it: no `maintenance` in the JSON.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec("UPDATE sit_snapshots SET data = json_remove(data, '$.maintenance') WHERE site_id = ?", id)
      expect(state.storage.sql.exec("SELECT json_type(data, '$.maintenance') AS type FROM sit_snapshots WHERE site_id = ?", id).toArray()).toEqual([{ type: null }])
    })
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: false, ...MAINTENANCE_DEFAULTS })
    await maintenance(cookie, id, { on: true, ...WORDS })
    expect((await snapshotOf(cookie, id)).maintenance).toEqual({ on: true, ...WORDS })
  })

  it('refuses a switch that is not yes or no, and words that are empty or too long, without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const body of [
      { ...WORDS }, { on: 'ya', ...WORDS }, { on: 1, ...WORDS }, { on: true, title: '', message: WORDS.message }, { on: true, title: '   ', message: WORDS.message },
      { on: true, title: 'x'.repeat(101), message: WORDS.message }, { on: true, title: WORDS.title, message: '' }, { on: true, title: WORDS.title, message: 'y'.repeat(501) },
      { on: true, title: 5, message: WORDS.message }, null, 'on',
    ]) {
      const response = await maintenance(cookie, id, body)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badMaintenance }])
    }
    expect(site.commands).toEqual([])
    // The limits are in characters, as the site counts them: 100 of them are 200 UTF-16 units.
    expect((await maintenance(cookie, id, { on: true, title: '😀'.repeat(100), message: 'y'.repeat(500) })).status).toBe(200)
    expect((await maintenance(cookie, id, { on: true, title: '😀'.repeat(101), message: 'y' })).status).toBe(400)
  })

  it('says why the site could not do it, logs the failure, and keeps the snapshot', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.maintenance = () => failure('bad_command')
    const response = await maintenance(cookie, id, { on: true, ...WORDS })
    expect([response.status, await response.json()]).toEqual([409, { error: 'Situs menolak perintah yang tidak lengkap.' }])
    expect((await snapshotOf(cookie, id)).maintenance.on).toBe(false)
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Nyalakan mode pemeliharaan', result: 'gagal', detail: 'Situs menolak perintah yang tidak lengkap.' })

    site.handle.maintenance = () => Response.json({ ok: false, error: 'refused', reason: 'action' }, { status: 403 })
    const old = await maintenance(cookie, id, { on: true, ...WORDS })
    expect(await old.json()).toEqual({ error: 'Connector Jagawp di situs terlalu lama untuk perintah ini. Perbarui connector-nya.' })
    site.handle.maintenance = () => Response.json({ ok: true, on: 'ya' })
    const odd = await maintenance(cookie, id, { on: true, ...WORDS })
    expect([odd.status, await odd.json()]).toEqual([409, { error: SITE_MESSAGES.badState }])
    expect((await activity(cookie, id))[0]).toMatchObject({ result: 'tidak diketahui', detail: `${SITE_MESSAGES.badState} Sinkronisasi berikutnya memastikan hasilnya.` })
  })

  it('logs a call that got no answer as not known, never repeats it, and leaves the snapshot to the next sync', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.maintenance = timeout
    const response = await maintenance(cookie, id, { on: true, ...WORDS })
    expect([response.status, await response.json()]).toEqual([409, { error: 'Waktu habis: situs tidak menjawab dalam 20 detik.' }])
    expect(site.commands.length).toBe(1)
    expect((await snapshotOf(cookie, id)).maintenance.on).toBe(false)
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Nyalakan mode pemeliharaan', result: 'tidak diketahui', detail: 'Waktu habis: situs tidak menjawab dalam 20 detik. Sinkronisasi berikutnya memastikan hasilnya.' })
  })

  it('does not contact a paused or unconnected site, and answers 404 to a member (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const other = await member(cookie)
    const refused = await maintenance(other, id, { on: true, ...WORDS })
    expect([refused.status, await refused.json()]).toEqual([404, { error: SITE_MESSAGES.notFound }])
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await (await maintenance(cookie, id, { on: true, ...WORDS })).json()).toEqual({ error: SITE_MESSAGES.paused })
    const pending = await addSite(cookie, 'Baru')
    expect(await (await maintenance(cookie, pending.site.id, { on: true, ...WORDS })).json()).toEqual({ error: SITE_MESSAGES.notConnected })
    expect((await maintenance(cookie, 9999, { on: true, ...WORDS })).status).toBe(404)
    expect(site.commands).toEqual([])
  })
})

describe('the uptime check and maintenance mode', () => {
  it('is not an outage: a 503 that says it is maintenance counts as fine, any other 503 does not', async () => {
    const site = fakeSite()
    site.home = () => new Response('<html><body>Sedang dalam pemeliharaan</body></html>', { status: 503, headers: { 'x-jagawp-maintenance': '1' } })
    expect(await checkHome(HOME)).toMatchObject({ ok: true })
    // The keyword is not asked of a page that says it is not the site.
    expect(await checkHome(HOME, { keyword: 'Beranda' })).toMatchObject({ ok: true })
    site.home = () => new Response('<html>Service Unavailable</html>', { status: 503 })
    expect(await checkHome(HOME)).toMatchObject({ ok: false, problem: 'menjawab HTTP 503' })
    site.home = () => new Response('<html></html>', { status: 503, headers: { 'x-jagawp-maintenance': 'ya' } })
    expect(await checkHome(HOME)).toMatchObject({ ok: false })
  })
})

describe('Bersihkan', () => {
  /** What a connector answers: the numbers of the kinds asked, as a count and as a run. */
  const answers = (numbers: { revisions: number; transients: number; spam: number }, complete = true) => (args: Record<string, unknown>) =>
    Response.json({ ok: true, revisions: args.revisions === null ? 0 : numbers.revisions, transients: args.transients ? numbers.transients : 0, spam: args.spam ? numbers.spam : 0, complete })

  it('counts what a cleanup would delete, from the site, and logs nothing (TC-31)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.cleanup = answers({ revisions: 12, transients: 5, spam: 3 })
    const response = await count(cookie, id)
    expect([response.status, await response.json()]).toEqual([200, { revisions: 12, transients: 5, spam: 3, complete: true }])
    expect(site.commands).toEqual([{ action: 'cleanup', args: { op: 'count', revisions: 3, transients: true, spam: true } }])
    expect((await activity(cookie, id)).map(entry => entry.action)).not.toContain('Bersihkan situs')
  })

  it('asks the number to keep as a number: 0 is one, and none leaves revisions alone', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.cleanup = answers({ revisions: 1, transients: 1, spam: 1 })
    await count(cookie, id, 'revisions=0&transients=0&spam=0')
    await count(cookie, id, 'revisions=&transients=1')
    await count(cookie, id, 'revisions=1000&spam=1')
    expect(site.commands.map(command => command.args)).toEqual([
      { op: 'count', revisions: 0, transients: false, spam: false },
      { op: 'count', revisions: null, transients: true, spam: false },
      { op: 'count', revisions: 1000, transients: false, spam: true },
    ])
  })

  it('runs the same question, answers what the site deleted, and logs the numbers of the kinds asked (TC-31)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.cleanup = answers({ revisions: 12, transients: 5, spam: 3 })
    const counted = await (await count(cookie, id)).json()
    const response = await clean(cookie, id, { revisions: 3, transients: true, spam: true })
    expect([response.status, await response.json()]).toEqual([200, counted])
    expect(site.commands.map(command => command.args)).toEqual([
      { op: 'count', revisions: 3, transients: true, spam: true },
      { op: 'run', revisions: 3, transients: true, spam: true },
    ])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Bersihkan situs', target: '12 revisi, 5 transient, 3 komentar spam', result: 'berhasil', detail: '' })
    await clean(cookie, id, { revisions: null, transients: true, spam: false })
    expect((await activity(cookie, id))[0]).toMatchObject({ target: '5 transient' })
  })

  it('says when a run stopped before the end, so that running it again goes on', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.cleanup = answers({ revisions: 700, transients: 0, spam: 0 }, false)
    const response = await clean(cookie, id, { revisions: 3, transients: false, spam: false })
    expect(await response.json()).toMatchObject({ revisions: 700, complete: false })
    expect((await activity(cookie, id))[0]).toMatchObject({ result: 'berhasil', target: '700 revisi', detail: SITE_MESSAGES.cleanupIncomplete })
  })

  it('refuses nothing chosen, a number out of range, and what is not a yes or no, without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const query of ['', 'revisions=', 'revisions=1001', 'revisions=-1', 'revisions=abc', 'revisions=2.5', 'transients=0&spam=0', 'revisions=00001']) {
      expect([query, (await count(cookie, id, query)).status]).toEqual([query, 400])
    }
    for (const body of [
      { revisions: null, transients: false, spam: false }, { revisions: '3', transients: true, spam: true }, { revisions: 2.5, transients: true, spam: true },
      { revisions: -1, transients: true, spam: true }, { revisions: 1001, transients: true, spam: true }, { revisions: 3, transients: 'ya', spam: true },
      { revisions: 3, transients: true }, { transients: true, spam: true }, null,
    ]) {
      const response = await clean(cookie, id, body)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badCleanup }])
    }
    expect(site.commands).toEqual([])
  })

  it('logs a run the site refused or did not answer, and never repeats it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.cleanup = () => failure('manage_failed', 'Table wp_posts is marked as crashed')
    const refused = await clean(cookie, id, { revisions: 3, transients: true, spam: true })
    expect([refused.status, await refused.json()]).toEqual([409, { error: 'Tindakan gagal di situs: Table wp_posts is marked as crashed' }])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Bersihkan situs', result: 'gagal', target: '', detail: 'Tindakan gagal di situs: Table wp_posts is marked as crashed' })

    site.handle.cleanup = timeout
    site.commands.length = 0
    const lost = await clean(cookie, id, { revisions: 3, transients: true, spam: true })
    expect([lost.status, await lost.json()]).toEqual([409, { error: 'Waktu habis: situs tidak menjawab dalam 60 detik.' }])
    expect(site.commands.length).toBe(1)
    expect((await activity(cookie, id))[0]).toMatchObject({ result: 'tidak diketahui', detail: 'Waktu habis: situs tidak menjawab dalam 60 detik. Hitung ulang untuk melihat sisanya.' })

    site.handle.cleanup = () => Response.json({ ok: true, revisions: -1, transients: 0, spam: 0, complete: true })
    const odd = await count(cookie, id)
    expect([odd.status, await odd.json()]).toEqual([409, { error: SITE_MESSAGES.badState }])
  })

  it('answers 404 to a member and does not contact a paused or unconnected site (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const other = await member(cookie)
    expect((await count(other, id)).status).toBe(404)
    expect((await clean(other, id, { revisions: 3, transients: true, spam: true })).status).toBe(404)
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await (await count(cookie, id)).json()).toEqual({ error: SITE_MESSAGES.paused })
    const pending = await addSite(cookie, 'Baru')
    expect(await (await clean(cookie, pending.site.id, { revisions: 3, transients: true, spam: true })).json()).toEqual({ error: SITE_MESSAGES.notConnected })
    expect(site.commands).toEqual([])
  })
})

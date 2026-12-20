// Sync, the site list, tags, notes, and pausing (SPEC section 5), against the fake site of test-helpers.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { filterSites, parseSnapshot, parseTags, updatesOf, type ActivityEntry, type Site, type Snapshot } from './contract'
import { addSite, connect, drain, fakeSite, getSite, raw, retry, STATE } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

/** A site connected through the API, at its own host. */
async function connected(cookie: string, name = 'Zaduna', host = 'wp.example.com') {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  return { site, id: ticket.site.id }
}
const snapshotOf = async (cookie: string, id: number) =>
  (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ snapshot: Snapshot | null; synced_at: string | null }>()
const patch = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}`, { method: 'PATCH', cookie, body })
const pause = (cookie: string, id: number, paused: boolean) => call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused } })

describe('sync (TC-11)', () => {
  it('stores what the connector reports after the enrolment, with its updates in install order', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie)
    const { snapshot, synced_at } = await snapshotOf(cookie, id)
    expect(snapshot).toEqual(parseSnapshot(STATE))
    expect(synced_at).toBe((await getSite(cookie, id)).last_sync_at)
    expect(updatesOf(snapshot!).map(u => [u.kind, u.name, u.from, u.to])).toEqual([
      ['plugin', 'Yoast SEO', '27.1', '27.3'], ['theme', 'Astra', '4.12.0', '4.12.2'], ['translation', '2 terjemahan', '', ''],
    ])
  })

  it('reads the list and the site page from stored data without contacting the site', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const calls = site.actions.length
    await call('/api/sites', { cookie })
    await getSite(cookie, id)
    await snapshotOf(cookie, id)
    await call(`/api/sites/${id}/activity`, { cookie })
    expect(site.actions.length).toBe(calls)
  })

  it('keeps the last snapshot when a sync fails, and says why', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    const before = await snapshotOf(cookie, id)
    site.mode = 'firewall'
    expect(await retry(cookie, id)).toMatchObject({ status: 'error', error: 'Diblokir firewall situs (HTTP 403).', last_sync_at: before.synced_at, updates: 3 })
    expect(await snapshotOf(cookie, id)).toEqual(before)

    site.mode = 'ok'
    site.state = { ...STATE, plugins: 'none' } as unknown as typeof STATE
    expect(await retry(cookie, id)).toMatchObject({ status: 'error', error: 'Jawaban situs tidak lengkap. Perbarui Connector Jagawp di situs.' })
    expect(await snapshotOf(cookie, id)).toEqual(before)

    site.state = { ...STATE, themes: [], translations: 0, core: '7.3' }
    expect(await retry(cookie, id)).toMatchObject({ status: 'connected', error: null, updates: 2 })
  })

  it('syncs every enrolled site that is not paused, and queues one sync per site however often it is asked', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'Satu', 'satu.example.com')
    const b = await connected(cookie, 'Dua', 'dua.example.com')
    await addSite(cookie, 'Belum')
    expect((await pause(cookie, b.id, true)).status).toBe(200)
    const sync = () => call('/api/sites/sync', { method: 'POST', cookie, body: {} })
    expect(await (await sync()).json()).toEqual({ queued: 1, paused: 1, unenrolled: 1 })
    expect(await (await sync()).json()).toEqual({ queued: 1, paused: 1, unenrolled: 1 })
    expect(await raw("SELECT site_id FROM sit_jobs WHERE status = 'queued'")).toEqual([{ site_id: a.id }])
    expect((await getSite(cookie, a.id)).busy).toBe(true)
    await drain()
    expect(a.site.actions.filter(action => action === 'state')).toHaveLength(2)
    expect(b.site.actions.filter(action => action === 'state')).toHaveLength(1)
    expect((await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [] } })).status).toBe(400)
  })
})

describe('checking a state answer', () => {
  it('refuses missing or malformed fields', () => {
    expect(parseSnapshot(STATE)).not.toBeNull()
    for (const broken of [{ wp: 7 }, { file_mods: 'yes' }, { admins: [''] }, { translations: -1 }, { core: 7 },
      { plugins: [{ file: 'a.php', slug: 'a', name: 'A', version: '1', active: 'yes', update: null }] },
      { themes: [{ file: 'x', slug: 'x', name: 'X', version: '1', active: true, update: 2 }] }]) {
      expect(parseSnapshot({ ...STATE, ...broken }), JSON.stringify(broken)).toBeNull()
    }
  })
})

describe('the list: search, filters, tags (TC-12)', () => {
  it('keeps tags per site, drops unused ones, and refuses too many or too long', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'Toko Batik', 'batik.example.com')
    const b = await connected(cookie, 'Klinik', 'klinik.example.com')
    expect(await (await patch(cookie, a.id, { tags: 'klien, Toko, klien ' })).json()).toMatchObject({ tags: ['klien', 'Toko'] })
    expect(await (await patch(cookie, b.id, { tags: ['KLIEN'], notes: 'Update di luar jam praktik.' })).json()).toMatchObject({ tags: ['klien'], notes: 'Update di luar jam praktik.' })
    expect(await raw('SELECT name FROM sit_tags ORDER BY name')).toEqual([{ name: 'klien' }, { name: 'Toko' }])
    await patch(cookie, a.id, { tags: '' })
    expect(await raw('SELECT name FROM sit_tags')).toEqual([{ name: 'klien' }])

    const tooMany = await patch(cookie, a.id, { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })
    expect(tooMany.status).toBe(400)
    expect(await tooMany.json()).toEqual({ error: 'Tag maksimal 10, masing-masing 1 sampai 40 karakter.' })
    expect((await patch(cookie, a.id, { tags: 'x'.repeat(41) })).status).toBe(400)
    expect(await (await patch(cookie, a.id, { notes: 'x'.repeat(5001) })).json()).toEqual({ error: 'Catatan maksimal 5000 karakter.' })
    expect(parseTags(' a ,, b ')).toEqual(['a', 'b'])
  })

  it('finds sites by name or address, status, tag, and pending updates', () => {
    const site = (over: Partial<Site>): Site => ({ id: 1, name: '', url: null, ajax_url: null, status: 'connected', error: null, public_key: '',
      login_user: null, notes: '', last_sync_at: null, created_at: '', busy: false, wp: null, php: null, updates: null, tags: [], client_id: null, client_name: null, ...over })
    const sites = [
      site({ id: 1, name: 'Toko Batik', url: 'https://batiksekar.my.id', tags: ['klien', 'toko'], updates: 3 }),
      site({ id: 2, name: 'Klinik', url: 'https://klinik.id', tags: ['klien'], updates: 0 }),
      site({ id: 3, name: 'Studio', url: 'https://studio.id', status: 'paused', updates: 1 }),
      site({ id: 4, name: 'Baru', status: 'pending' }),
    ]
    const ids = (filter: Partial<Parameters<typeof filterSites>[1]>) => filterSites(sites, { q: '', status: '', tag: '', client: '', updates: false, ...filter }).map(s => s.id)
    expect(ids({})).toEqual([1, 2, 3, 4])
    expect(ids({ q: 'SEKAR' })).toEqual([1])
    sites[0].client_id = 7
    expect(ids({ client: '7' })).toEqual([1])
    expect(ids({ client: 'none' })).toEqual([2, 3, 4])
    expect(ids({ q: ' klinik ' })).toEqual([2])
    expect(ids({ status: 'paused' })).toEqual([3])
    expect(ids({ tag: 'Klien' })).toEqual([1, 2])
    expect(ids({ updates: true })).toEqual([1, 3])
    expect(ids({ tag: 'klien', updates: true })).toEqual([1])
  })
})

describe('pausing (TC-12)', () => {
  it('gives a paused site no jobs, ends the queued ones, and syncs it again when resumed', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie)
    await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
    const paused = await pause(cookie, id, true)
    expect(await paused.json()).toMatchObject({ status: 'paused', busy: false })
    expect(await raw('SELECT status, result FROM sit_jobs ORDER BY id DESC LIMIT 1')).toEqual([{ status: 'failed', result: JSON.stringify({ error: 'Situs sedang dijeda.' }) }])
    expect(await (await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })).json()).toEqual({ queued: 0, paused: 1, unenrolled: 0 })
    const calls = site.actions.length
    await drain()
    expect(site.actions.length).toBe(calls)

    expect(await (await pause(cookie, id, false)).json()).toMatchObject({ status: 'connected', busy: true })
    await drain()
    expect(site.actions.length).toBe(calls + 1)
    const log = await (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
    expect(log.slice(0, 3).map(entry => entry.action)).toEqual(['Sinkronkan', 'Lanjutkan', 'Jeda'])
  })

  it('pauses only a connected site', async () => {
    const { cookie } = await bootstrapAdmin()
    const ticket = await addSite(cookie)
    const response = await pause(cookie, ticket.site.id, true)
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Hanya situs yang terhubung yang bisa dijeda.' })
  })
})

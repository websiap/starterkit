// Ignored updates (SPEC section 10), the dashboard's side: the version an update goes to can be set aside for one site or for
// every site. It leaves the Pembaruan page's default list, the site list's count, and the site page; a newer version shows
// again; and starting an update by hand still works. Schedules skipping them (TC-28) come with the scheduled updates.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { SITE_MESSAGES, type ActivityEntry, type AvailableUpdate, type BatchResult, type Ignore, type IgnoreItem, type IgnoreResult } from './contract'
import { addSite, connect, drain, fakeSite, getSite, member, raw, retry } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const YOAST = { kind: 'plugin', file: 'wordpress-seo/wp-seo.php', version: '27.3' } as const
const ASTRA = { kind: 'theme', file: 'astra', version: '4.12.2' } as const

async function connected(cookie: string, name: string, host: string) {
  const site = fakeSite(host)
  const ticket = await addSite(cookie, name)
  await connect(site, ticket, host)
  return { site, id: ticket.site.id }
}
const post = (path: string, cookie: string, body: unknown) => call(path, { method: 'POST', cookie, body })
const ignore = (cookie: string, items: unknown, everywhere?: unknown) => post('/api/updates/ignore', cookie, { items, everywhere })
const unignore = (cookie: string, items: unknown) => post('/api/updates/unignore', cookie, { items })
const item = (site: number, what: Omit<IgnoreItem, 'site'>): IgnoreItem => ({ site, ...what })
const listed = async (cookie: string) => (await call('/api/updates', { cookie })).json<AvailableUpdate[]>()
const ignoresOf = async (cookie: string, id: number) => (await (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ ignores: Ignore[] }>()).ignores
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const counts = async (cookie: string, ...ids: number[]) => Promise.all(ids.map(async id => (await getSite(cookie, id)).updates))

describe('setting an update aside for one site', () => {
  it('leaves it out of the count, marks it in the list, and tells the site page (what is ignored)', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    // Yoast, Astra, and the translations are on offer at each.
    expect(await counts(cookie, a.id, b.id)).toEqual([3, 3])

    const response = await ignore(cookie, [item(a.id, YOAST)])
    expect([response.status, await response.json<IgnoreResult>()]).toEqual([200, { done: 1, skipped: 0 }])
    expect(await counts(cookie, a.id, b.id)).toEqual([2, 3])
    expect((await listed(cookie)).map(update => [update.site_name, update.name, update.ignored])).toEqual([
      ['A', 'Yoast SEO', 'site'], ['A', 'Astra', null], ['A', '2 terjemahan', null],
      ['B', 'Yoast SEO', null], ['B', 'Astra', null], ['B', '2 terjemahan', null],
    ])
    expect(await ignoresOf(cookie, a.id)).toEqual([{ ...YOAST, scope: 'site' }])
    expect(await ignoresOf(cookie, b.id)).toEqual([])
    expect((await activity(cookie, a.id))[0]).toMatchObject({ action: 'Abaikan pembaruan', target: 'Yoast SEO 27.1 → 27.3', result: 'berhasil', actor_name: 'owner', detail: '' })
    expect((await activity(cookie, b.id)).map(entry => entry.action)).not.toContain('Abaikan pembaruan')
  })

  it('keeps it out of the count after the site syncs again, and shows the next version', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    await ignore(cookie, [item(id, YOAST)])
    expect((await retry(cookie, id)).updates).toBe(2)

    // Yoast 27.4 comes out: the ignore was for 27.3 only.
    site.state = { ...site.state, plugins: site.state.plugins.map(plugin => plugin.file === YOAST.file ? { ...plugin, update: '27.4' } : plugin) }
    expect((await retry(cookie, id)).updates).toBe(3)
    expect((await listed(cookie)).find(update => update.file === YOAST.file)).toMatchObject({ to: '27.4', ignored: null })
    // The old ignore is still there for 27.3: a site that goes back to offering it does not show it.
    expect(await ignoresOf(cookie, id)).toEqual([{ ...YOAST, scope: 'site' }])
    site.state = { ...site.state, plugins: site.state.plugins.map(plugin => plugin.file === YOAST.file ? { ...plugin, update: '27.3' } : plugin) }
    expect((await retry(cookie, id)).updates).toBe(2)
  })

  it('does the same for a theme and for WordPress itself', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    site.state = { ...site.state, core: '7.3' }
    await retry(cookie, id)
    expect((await getSite(cookie, id)).updates).toBe(4)
    const response = await ignore(cookie, [item(id, ASTRA), item(id, { kind: 'core', file: 'wordpress', version: '7.3' })])
    expect(await response.json<IgnoreResult>()).toEqual({ done: 2, skipped: 0 })
    expect((await getSite(cookie, id)).updates).toBe(2)
    expect((await listed(cookie)).filter(update => update.ignored).map(update => update.name)).toEqual(['Astra', 'WordPress'])
  })

  it('lists a site whose updates are all ignored, so they can be shown again', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    site.state = { ...site.state, translations: 0, themes: site.state.themes.map(theme => ({ ...theme, update: null })) }
    await retry(cookie, id)
    await ignore(cookie, [item(id, YOAST)])
    expect((await getSite(cookie, id)).updates).toBe(0)
    expect((await listed(cookie)).map(update => [update.name, update.ignored])).toEqual([['Yoast SEO', 'site']])
    expect((await unignore(cookie, [item(id, YOAST)])).status).toBe(200)
    expect((await getSite(cookie, id)).updates).toBe(1)
    expect((await listed(cookie)).map(update => [update.name, update.ignored])).toEqual([['Yoast SEO', null]])
  })
})

describe('setting an update aside for every site', () => {
  it('applies to each site that offers that version, and ends everywhere when one site shows it again', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    // C offers 27.4, not 27.3: the ignore is for the version.
    const c = await connected(cookie, 'C', 'c.example.com')
    c.site.state = { ...c.site.state, plugins: c.site.state.plugins.map(plugin => plugin.file === YOAST.file ? { ...plugin, update: '27.4' } : plugin) }
    await retry(cookie, c.id)

    const response = await ignore(cookie, [item(a.id, YOAST)], true)
    expect(await response.json<IgnoreResult>()).toEqual({ done: 1, skipped: 0 })
    expect(await counts(cookie, a.id, b.id, c.id)).toEqual([2, 2, 3])
    expect((await listed(cookie)).filter(update => update.file === YOAST.file).map(update => [update.site_name, update.to, update.ignored])).toEqual([
      ['A', '27.3', 'all'], ['B', '27.3', 'all'], ['C', '27.4', null],
    ])
    expect(await ignoresOf(cookie, b.id)).toEqual([{ ...YOAST, scope: 'all' }])
    expect((await activity(cookie, a.id))[0]).toMatchObject({ action: 'Abaikan pembaruan', detail: 'Berlaku untuk semua situs.' })
    // It is logged on the site it was chosen on.
    expect((await activity(cookie, b.id)).map(entry => entry.action)).not.toContain('Abaikan pembaruan')

    // A sync of B keeps it out.
    expect((await retry(cookie, b.id)).updates).toBe(2)
    // B shows it again: it ends for A as well.
    const undone = await unignore(cookie, [item(b.id, YOAST)])
    expect(await undone.json<IgnoreResult>()).toEqual({ done: 1, skipped: 0 })
    expect(await counts(cookie, a.id, b.id, c.id)).toEqual([3, 3, 3])
    expect((await activity(cookie, b.id))[0]).toMatchObject({ action: 'Batal abaikan pembaruan', target: 'Yoast SEO 27.1 → 27.3', result: 'berhasil', detail: 'Berlaku untuk semua situs.' })
    expect(await raw('SELECT * FROM sit_ignored')).toEqual([])
  })

  it('takes both the site’s own ignore and the one for every site off when the site shows it again', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await ignore(cookie, [item(a.id, YOAST)])
    await ignore(cookie, [item(a.id, YOAST)], true)
    // A has both: the one for every site is what the list says.
    expect((await listed(cookie)).find(update => update.site === a.id && update.file === YOAST.file)?.ignored).toBe('all')
    expect(await raw('SELECT count(*) AS n FROM sit_ignored')).toEqual([{ n: 2 }])
    await unignore(cookie, [item(a.id, YOAST)])
    expect(await raw('SELECT count(*) AS n FROM sit_ignored')).toEqual([{ n: 0 }])
    expect(await counts(cookie, a.id, b.id)).toEqual([3, 3])
  })

  it('is not repeated by choosing the same update twice, and an ignore of one site goes with the site', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await connected(cookie, 'A', 'a.example.com')
    const b = await connected(cookie, 'B', 'b.example.com')
    await ignore(cookie, [item(a.id, YOAST), item(a.id, YOAST)])
    await ignore(cookie, [item(a.id, YOAST)])
    await ignore(cookie, [item(b.id, ASTRA)])
    await ignore(cookie, [item(b.id, YOAST)], true)
    expect(await raw('SELECT site_id, kind, file, version FROM sit_ignored ORDER BY id')).toEqual([
      { site_id: a.id, ...YOAST }, { site_id: b.id, ...ASTRA }, { site_id: null, ...YOAST },
    ])
    expect((await call(`/api/sites/${b.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await raw('SELECT site_id, kind FROM sit_ignored ORDER BY id')).toEqual([{ site_id: a.id, kind: 'plugin' }, { site_id: null, kind: 'plugin' }])
  })
})

describe('what is refused or left out', () => {
  it('refuses a malformed choice with 400, and a member with 404 (TC-19)', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    const valid = item(id, YOAST)
    const bad = [undefined, [], 'x', [{ ...valid, kind: 'translation' }], [{ ...valid, kind: 'connector' }], [{ ...valid, kind: 'database' }], [{ ...valid, version: '' }],
      [{ ...valid, version: 'x'.repeat(61) }], [{ ...valid, file: '' }], [{ ...valid, file: 'x'.repeat(301) }], [{ ...valid, site: 'a' }], [{ ...valid, version: 3 }]]
    for (const items of bad) {
      for (const send of [ignore, unignore]) {
        const response = await send(cookie, items)
        expect([JSON.stringify(items), response.status, await response.json()]).toEqual([JSON.stringify(items), 400, { error: SITE_MESSAGES.badIgnore }])
      }
    }
    expect((await ignore(cookie, [valid], 'yes')).status).toBe(400)
    expect((await ignore(await member(cookie), [valid])).status).toBe(404)
    expect((await unignore(await member(cookie), [valid])).status).toBe(404)
    expect(await raw('SELECT * FROM sit_ignored')).toEqual([])
    expect(await getSite(cookie, id)).toMatchObject({ updates: 3 })
  })

  it('ignores only what the site’s last snapshot still offers, and says so when nothing is', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    const pending = await addSite(cookie, 'Baru')
    const gone = [item(id, { ...YOAST, version: '27.9' }), item(id, { kind: 'plugin', file: 'akismet/akismet.php', version: '5.7.3' }), item(9999, YOAST), item(pending.site.id, YOAST)]
    const none = await ignore(cookie, gone)
    expect([none.status, await none.json()]).toEqual([409, { error: SITE_MESSAGES.nothingIgnored }])
    const some = await ignore(cookie, [...gone, item(id, ASTRA)])
    expect([some.status, await some.json()]).toEqual([200, { done: 1, skipped: 4 }])
    expect(await raw('SELECT kind, file, version FROM sit_ignored')).toEqual([{ ...ASTRA }])

    const notIgnored = await unignore(cookie, [item(id, YOAST)])
    expect([notIgnored.status, await notIgnored.json()]).toEqual([409, { error: SITE_MESSAGES.notIgnoredNow }])
    const partly = await unignore(cookie, [item(id, YOAST), item(id, ASTRA)])
    expect(await partly.json<IgnoreResult>()).toEqual({ done: 1, skipped: 1 })
  })

  it('counts a snapshot stored before ignores existed, and writes the counts when an ignore touches it', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await connected(cookie, 'A', 'a.example.com')
    await raw("UPDATE sit_snapshots SET data = json_remove(data, '$.ignored')")
    expect((await listed(cookie)).map(update => update.ignored)).toEqual([null, null, null])
    expect((await getSite(cookie, id)).updates).toBe(3)
    await ignore(cookie, [item(id, YOAST)])
    expect(await raw("SELECT json_extract(data, '$.updates') AS updates, json_extract(data, '$.ignored') AS ignored FROM sit_snapshots")).toEqual([{ updates: 2, ignored: 1 }])
  })
})

describe('starting an update by hand', () => {
  it('still works on an ignored update: choosing it is the person’s own decision', { timeout: 30_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const { site, id } = await connected(cookie, 'A', 'a.example.com')
    await ignore(cookie, [item(id, YOAST)])
    const response = await post('/api/batches', cookie, { items: [{ site: id, kind: 'plugin', file: YOAST.file }] })
    expect([response.status, await response.json<BatchResult>()]).toMatchObject([202, { queued: 1, skipped: 0 }])
    await drain()
    expect(site.updates).toEqual([{ kind: 'plugin', file: YOAST.file }])
    // Updated, it is no longer on offer, ignored or not.
    expect((await getSite(cookie, id)).updates).toBe(2)
    expect((await listed(cookie)).find(update => update.file === YOAST.file)).toBeUndefined()
  })
})

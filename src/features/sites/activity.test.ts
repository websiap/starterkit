// The Aktivitas page (SPEC section 8): every entry, filters, pages, entries of removed sites (TC-18), and the deletion
// of old jobs and entries (SPEC section 3).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { ACTIVITY_PAGE, parseActivityFilter, type ActivityPage } from './contract'
import { addSite, connect, fakeSite, main, member, raw } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

const page = async (cookie: string, query = '') => {
  const response = await call(`/api/activity${query}`, { cookie })
  expect(response.status).toBe(200)
  return response.json<ActivityPage>()
}
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

describe('Aktivitas', () => {
  it('lists every site’s entries newest first, and keeps a removed site’s entries (TC-18)', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const site = fakeSite()
    const first = await addSite(cookie, 'Zaduna')
    await connect(site, first)
    const second = await addSite(cookie, 'Toko')
    await call(`/api/sites/${second.site.id}`, { method: 'DELETE', cookie })

    const { entries, next } = await page(cookie)
    expect(next).toBeNull()
    expect(entries.map(entry => [entry.action, entry.site_name, entry.site_exists, entry.actor_name, entry.result])).toEqual([
      ['Hapus situs', 'Toko', false, 'owner', 'berhasil'],
      ['Tambah situs', 'Toko', false, 'owner', 'berhasil'],
      ['Sinkronkan', 'Zaduna', true, 'Sistem', 'berhasil'],
      ['Hubungkan', 'Zaduna', true, 'Sistem', 'berhasil'],
      ['Tambah situs', 'Zaduna', true, 'owner', 'berhasil'],
    ])
    expect(entries.every(entry => entry.site_id !== null)).toBe(true)
  })

  it('filters by site, action, and time, and comes in pages', { timeout: 20_000 }, async () => {
    const { cookie } = await bootstrapAdmin()
    const a = await addSite(cookie, 'A')
    const b = await addSite(cookie, 'B')
    await raw(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 150)
      INSERT INTO sit_activity (at, actor_name, site_id, site_name, action, result) SELECT ?, 'owner', ?, 'A', 'Sinkronkan', 'berhasil' FROM n`,
    '2026-01-02T03:00:00.000Z', a.site.id)

    const one = await page(cookie, `?site=${a.site.id}`)
    expect(one.entries).toHaveLength(ACTIVITY_PAGE)
    expect(one.next).toBe(one.entries.at(-1)!.id)
    const two = await page(cookie, `?site=${a.site.id}&before=${one.next}`)
    expect(two.entries).toHaveLength(51)
    expect(two.next).toBeNull()
    expect(two.entries.at(-1)!.action).toBe('Tambah situs')

    expect((await page(cookie, `?site=${b.site.id}`)).entries.map(entry => entry.site_name)).toEqual(['B'])
    expect((await page(cookie, '?action=Tambah+situs')).entries.map(entry => entry.site_name)).toEqual(['B', 'A'])
    const day = await page(cookie, '?from=2026-01-02T00:00:00.000Z&to=2026-01-03T00:00:00.000Z')
    expect(day.entries).toHaveLength(ACTIVITY_PAGE)
    expect(day.entries.every(entry => entry.action === 'Sinkronkan')).toBe(true)
    expect((await page(cookie, '?from=2026-01-03T00:00:00.000Z&to=2026-01-04T00:00:00.000Z')).entries).toEqual([])
  })

  it('refuses a malformed filter, and answers 404 to a member (TC-19)', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const query of ['?site=x', '?action=Hack', '?from=kemarin', '?before=0']) {
      expect((await call(`/api/activity${query}`, { cookie })).status).toBe(400)
    }
    expect((await call('/api/activity', { cookie: await member(cookie) })).status).toBe(404)
  })

  it('reads the filter', () => {
    const get = (query: string) => (name: string) => new URLSearchParams(query).get(name)
    expect(parseActivityFilter(get(''))).toEqual({ site: null, action: null, from: null, to: null, before: null })
    expect(parseActivityFilter(get('site=3&action=Jeda&before=9'))).toEqual({ site: 3, action: 'Jeda', from: null, to: null, before: 9 })
    expect(parseActivityFilter(get('to=2026-02-30T00:00:00Z'))).toBeNull()
  })
})

describe('old data', () => {
  it('deletes finished jobs after 30 days and entries after 365 days, keeping the rest', async () => {
    const { cookie } = await bootstrapAdmin()
    const { site } = await addSite(cookie, 'A')
    await raw(`INSERT INTO sit_jobs (site_id, kind, status, finished_at) VALUES
      (?, 'sync', 'done', ?), (?, 'sync', 'failed', ?), (?, 'update', 'unknown', ?), (?, 'sync', 'done', ?)`,
    site.id, daysAgo(31), site.id, daysAgo(40), site.id, daysAgo(29), site.id, daysAgo(1))
    await raw("INSERT INTO sit_activity (at, actor_name, action, result) VALUES (?, 'x', 'Jeda', 'berhasil'), (?, 'x', 'Lanjutkan', 'berhasil')", daysAgo(366), daysAgo(364))
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
    expect(await raw<{ status: string }>('SELECT status FROM sit_jobs ORDER BY id')).toEqual([{ status: 'unknown' }, { status: 'done' }])
    expect((await raw<{ action: string }>('SELECT action FROM sit_activity ORDER BY id')).map(entry => entry.action)).toEqual(['Tambah situs', 'Lanjutkan'])
  })
})

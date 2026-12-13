import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { DAY_MS, dayStart, DIMENSIONS, OTHER, type Link, type Stats } from './contract'
import { createLink } from './links'
import { readStats, SHOWN_VALUES, statsRange } from './stats'
import type { Visit } from './visit'
import { dropOldVisits, recordVisit, rollupDay } from './visits'

const visit = (patch: Partial<Visit> = {}): Visit => ({ qr: false, visitor: 'a', country: 'ID', city: 'Bandung', device: 'Android', browser: 'Chrome', referrer: '', ...patch })
const inside = <T>(run: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage))
const NOON = dayStart('2026-03-10', 'Asia/Jakarta') + DAY_MS / 2
function link(storage: DurableObjectStorage, code: string) {
  const result = createLink(storage, { destination: 'https://example.org/', code, title: code, tags: [] }, 'x.test')
  if ('error' in result) throw new Error(result.error)
  return result.link.id
}

it('answers the same before and after days are summed up and raw visits dropped', async () => {
  await inside(storage => {
    const [one, two] = [link(storage, 'satu'), link(storage, 'dua')]
    for (let day = 0; day < 4; day++) for (let i = 0; i < 12; i++) {
      recordVisit(storage, i % 3 ? one : two, visit({ qr: i % 4 === 0, visitor: `v${i % 5}`, city: `Kota ${i}`, country: i % 2 ? 'ID' : '', device: i % 2 ? 'Android' : 'iPhone' }), NOON + day * DAY_MS)
    }
    const now = NOON + 3 * DAY_MS
    const read = () => [null, one, two].map(id => readStats(storage.sql, id, '2026-03-09', '2026-03-13', now)!)
    const before = read()
    expect(before[0]!.totals).toEqual({ clicks: 36, scans: 12, visitors: 36 })
    expect(before[0]!.days.map(day => day.clicks + day.scans)).toEqual([0, 12, 12, 12, 12])
    expect(before[1]!.totals.clicks + before[1]!.totals.scans).toBe(32)
    expect(before[0]!.top).toEqual([{ id: one, code: 'satu', title: 'satu', visits: 32 }, { id: two, code: 'dua', title: 'dua', visits: 16 }])
    expect(before[1]!.top).toEqual([])
    expect(before[0]!.breakdown.country).toEqual([{ value: '', visits: 24 }, { value: 'ID', visits: 24 }])
    expect(before[0]!.breakdown.city).toHaveLength(SHOWN_VALUES + 1)
    expect(before[0]!.breakdown.city.at(-1)).toEqual({ value: OTHER, visits: 8 })
    for (const stats of before) for (const dimension of DIMENSIONS) {
      expect(stats.breakdown[dimension].reduce((sum, share) => sum + share.visits, 0)).toBe(stats.totals.clicks + stats.totals.scans)
    }
    expect(rollupDay(storage, now)).toBe(true) // one day only: half summed up, half raw
    expect(read()).toEqual(before)
    while (rollupDay(storage, now)) { /* the rest */ }
    dropOldVisits(storage.sql, now + 30 * DAY_MS)
    expect(read()).toEqual(before)
  })
})

it('reads periods', () => {
  const today = '2026-03-10'
  expect(statsRange(null, null, today)).toEqual({ from: '2026-02-09', to: today })
  expect(statsRange('2026-03-01', '2026-03-05', today)).toEqual({ from: '2026-03-01', to: '2026-03-05' })
  expect(statsRange('2026-03-01', '2099-01-01', today)).toEqual({ from: '2026-03-01', to: today })
  expect(statsRange('2001-01-01', today, today)).toEqual({ from: '2025-03-10', to: today })
  expect(statsRange('kacau', "' OR 1=1", today)).toEqual({ from: '2026-02-09', to: today })
})

it('serves statistics and visit counts over the API', async () => {
  expect((await call('/api/pintaslink/stats')).status).toBe(401)
  const { cookie } = await bootstrapAdmin()
  const [one, two] = await inside(storage => {
    const ids = [link(storage, 'satu'), link(storage, 'dua')] as const
    recordVisit(storage, ids[1], visit(), Date.now())
    recordVisit(storage, ids[1], visit({ qr: true }), Date.now())
    return ids
  })
  const stats = async (path: string) => (await call(path, { cookie })).json<Stats>()
  expect((await stats('/api/pintaslink/stats')).totals).toEqual({ clicks: 1, scans: 1, visitors: 1 })
  expect((await stats(`/api/pintaslink/links/${one}/stats`)).totals).toEqual({ clicks: 0, scans: 0, visitors: 0 })
  expect((await stats(`/api/pintaslink/links/${two}/stats`)).days).toHaveLength(30)
  for (const id of ['999', 'x']) expect((await call(`/api/pintaslink/links/${id}/stats`, { cookie })).status).toBe(404)
  const list = await (await call('/api/pintaslink/links?sort=-visits', { cookie })).json<ListPage<Link>>()
  expect(list.items.map(({ code, clicks, scans }) => [code, clicks, scans])).toEqual([['dua', 1, 1], ['satu', 0, 0]])
})

// 1,000 links and 100,000 visits over 90 days: the overview must stay quick on one Durable Object.
it('reads 90 days of a large database quickly', async () => {
  await inside(storage => {
    const { sql } = storage
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
      INSERT INTO pintaslink_links (code, destination, title, created_at, updated_at) SELECT 'kode' || i, 'https://example.org/' || i, 'Link ' || i, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z' FROM n`)
    sql.exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 99999)
      INSERT INTO pintaslink_visits SELECT i + 1, 1 + (i * 7919) % 1000, 0, date('2026-01-01', '+' || (i * 90 / 100000) || ' days'), i % 2, 'v' || (i % 997), 'ID', 'Kota ' || (i % 60), 'Android', 'Chrome', '' FROM n`)
    sql.exec('INSERT INTO pintaslink_daily (link_id, day, clicks, scans) SELECT link_id, day, sum(1 - qr), sum(qr) FROM pintaslink_visits GROUP BY link_id, day')
    const now = dayStart('2026-04-01', 'Asia/Jakarta')
    while (rollupDay(storage, now)) { /* every day */ }
  })
  const { cookie } = await bootstrapAdmin()
  for (const path of ['/api/pintaslink/stats?from=2026-01-01&to=2026-03-31', '/api/pintaslink/links/5/stats?from=2026-01-01&to=2026-03-31', '/api/pintaslink/links?sort=-visits']) {
    const started = Date.now()
    const body = await (await call(path, { cookie })).json<Partial<Stats> & { total?: number }>()
    const took = Date.now() - started
    if (path.includes('/stats?') && !path.includes('links')) expect(body.totals!.clicks + body.totals!.scans).toBe(100_000)
    console.info(`load ${path}: ${took} ms`)
    expect(took, path).toBeLessThan(1500)
  }
}, 60_000)

import { describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { OrderCreated } from './order'
import { BUYER, productInput } from './order.sample'
import { alarm, dayOf, inMain, main, poShop } from './po.sample'
import { adjustPoints, closeCustomerPeriod, customerPoints, pointSettings, pointsDue, runPointsAlarm, savePointSettings, type CustomerPointsView, type PointSettingsView } from './points'
import { post } from './ledger'
import { settleOrder } from './settle'
import { call } from '../../../tests/helpers'

type DbWithPoints = {
  shopkitPointSettings(): Promise<PointSettingsView>
  shopkitSavePointSettings(actorId: number, input: unknown): Promise<{ ok: true } | { errors: Record<string, string> }>
  shopkitCustomerPoints(code: string, page?: number): Promise<CustomerPointsView | null>
  shopkitAdjustPoints(actorId: number, input: { customerCode: string; periodId: number | null; delta: number; seen: number; reason: string }): Promise<{ ok: true; balance: number; periodId: number } | { status: 409; error: string } | { errors: Record<string, string> } | null>
}
const db = () => main() as unknown as DbWithPoints

type EntryRow = { id: number; customer_id: number | null; period_id: number; delta: number; after: number; kind: string; order_id: number | null; reason: string; actor_id: number | null; at: number }
type PeriodRow = { id: number; first_day: string; last_day: string | null; usable_until: string | null; rupiah_per_point: number; closed_at: number | null }

const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const entriesOf = (sql: SqlStorage) =>
  sql.exec<EntryRow>('SELECT * FROM shopkit_point_entries ORDER BY id').toArray()

const periodsOf = (sql: SqlStorage) =>
  sql.exec<PeriodRow>('SELECT * FROM shopkit_point_periods ORDER BY id').toArray()

/** Asserts every ledger row's `after` equals running sum of `delta`, no periods overlap, and at most one period is open-ended. */
export function assertPointLedgerInvariant(sql: SqlStorage) {
  const running = new Map<string, number>()
  for (const row of entriesOf(sql)) {
    const key = `${row.customer_id ?? 'null'}:${row.period_id}`
    const next = (running.get(key) ?? 0) + row.delta
    expect(row.delta, `entry ${row.id} delta non-zero`).not.toBe(0)
    expect(row.after, `entry ${row.id} (${key}) running sum`).toBe(next)
    running.set(key, next)
  }
  const periods = periodsOf(sql).sort((a, b) => a.first_day.localeCompare(b.first_day) || a.id - b.id)
  const openEnded = periods.filter((p) => p.last_day === null)
  expect(openEnded.length, 'at most one open-ended period').toBeLessThanOrEqual(1)
  for (let i = 0; i < periods.length - 1; i++) {
    const a = periods[i]!
    const b = periods[i + 1]!
    expect(a.last_day !== null && a.last_day < b.first_day, `periods ${a.id} (${a.first_day}..${a.last_day}) and ${b.id} (${b.first_day}..${b.last_day}) overlap`).toBe(true)
  }
}

const yearStartOf = (at = Date.now()) => `${dayOf(at).slice(0, 4)}-01-01`

const markDeliveredSql = (orderId: number, at: number) => inMain((sql) => {
  sql.exec("UPDATE shopkit_orders SET shipping_status = 'delivered' WHERE id = ?", orderId)
  sql.exec("INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'delivered', '', 1, ?)", orderId, at)
})

async function setupStore(zone = 'Asia/Jakarta') {
  const shop = await poShop()
  const { send, admin } = shop
  const general = await (await send('general')).json<Record<string, unknown>>()
  expect((await send('general', 'PUT', { ...general, timezone: zone })).status).toBe(200)
  const paySettings = await (await send('payment')).json<Record<string, unknown>>()
  expect((await send('payment', 'PUT', { ...paySettings, uniqueCode: 'off', cod: true })).status).toBe(200)
  const courier = (await (await send('couriers')).json<{ id: number }[]>())[0]!
  const makeProd = async (name: string, price: number, extra: object = {}) => {
    const r = await send('products', 'POST', productInput(100, {
      name, priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: null }], ...extra,
    }))
    expect(r.status, await r.clone().text()).toBe(201)
    return r.json<Product>()
  }
  let ip = 10
  const place = async (prod: Product, price: number, email: string, cookie?: string, payment: 'transfer' | 'cod' = 'transfer') => {
    const r = await call('/api/shopkit/checkout', {
      method: 'POST', ip: `203.0.114.${ip++}`, cookie,
      body: { ...BUYER, email, lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment, expectedTotal: price + 10_000 },
    })
    expect(r.status, await r.clone().text()).toBe(201)
    return r.json<OrderCreated>()
  }
  const markPaid = async (o: OrderCreated) => {
    expect((await send(`orders/${o.number}/payment`, 'POST', { action: 'paid' })).status).toBe(200)
  }
  const markDelivered = async (o: OrderCreated) => {
    expect((await send(`orders/${o.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: `R${o.number}`, items: null })).status).toBe(200)
    expect((await send(`orders/${o.number}/shipping`, 'POST', { action: 'delivered' })).status).toBe(200)
  }
  const orderId = (o: OrderCreated) => inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', o.number).one().id)
  const customerId = (code: string) => inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', code).one().id)
  const enablePoints = async (patch: Record<string, unknown> = {}) => {
    const cur = await db().shopkitPointSettings()
    const res = await db().shopkitSavePointSettings(1, {
      enabled: true, from: cur.from || yearStartOf(), for: cur.for, per: cur.per, when: cur.when,
      yearly: cur.yearly, until: cur.until, arrivalDays: cur.arrivalDays, waitDays: cur.waitDays, ...patch,
    })
    expect(res).toEqual({ ok: true })
  }
  const enablePointsAt = async (now: number, patch: Record<string, unknown> = {}) => {
    const res = await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      return savePointSettings(storage, 1, {
        enabled: true, from: cur.from || yearStartOf(now), for: cur.for, per: cur.per, when: cur.when,
        yearly: cur.yearly, until: cur.until, arrivalDays: cur.arrivalDays, waitDays: cur.waitDays, ...patch,
      }, now)
    })
    expect(res).toEqual({ ok: true })
  }
  const drainAlarm = async (limit = 10) => {
    for (let i = 0; i < limit; i++) {
      const has = await inMain((_sql, storage) => storage.getAlarm())
      if (has === null) break
      await inMain((_sql, storage) => storage.setAlarm(Date.now()))
      await alarm()
    }
  }
  return { ...shop, admin, courier, makeProd, place, markPaid, markDelivered, orderId, customerId, enablePoints, enablePointsAt, drainAlarm }
}

describe('TC-34 accumulation (floor(sum/rate), never per order)', () => {
  it('gives 1 point for 30k + 30k at 50k/pt, 2nd on +40k; and 1 point for three 25k (0.5 pt) orders', async () => {
    const s = await setupStore()
    await s.enablePoints({ from: dayOf(Date.now()), when: 'paid', per: 50_000 })
    const p30 = await s.makeProd('Barang 30k', 30_000)
    const p40 = await s.makeProd('Barang 40k', 40_000)
    const p25 = await s.makeProd('Barang 25k', 25_000)

    const o1 = await s.place(p30, 30_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o1)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(0)

    const o2 = await s.place(p30, 30_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o2)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(1)

    const o3 = await s.place(p40, 40_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o3)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(2)

    // Siti: three orders of 25,000 (0.5 point each) -> sum 75,000 -> floor(75000 / 50000) = 1 point!
    for (let i = 0; i < 3; i++) {
      const o = await s.place(p25, 25_000, s.siti.email, s.siti.cookie)
      await s.markPaid(o)
    }
    const siti = await db().shopkitCustomerPoints(s.siti.code)
    expect(siti?.totals.usable).toBe(1)
    await inMain(assertPointLedgerInvariant)
  })
})

describe('TC-35 year boundary by store time zone', () => {
  it('turns at Asia/Jakarta midnight (17:00 UTC) and differs in Asia/Jayapura (15:00 UTC)', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Barang 100k', 100_000)
    // Place and pay orders while points are off so real Date.now() never creates periods in another year.
    const o2026 = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o2026); await s.markDelivered(o2026)
    const id2026 = await s.orderId(o2026)
    const o2027 = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o2027)
    const id2027 = await s.orderId(o2027)
    const oJayapura = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oJayapura)
    const idJ = await s.orderId(oJayapura)

    await s.enablePointsAt(jakarta(2026, 12, 31, 23, 59), { from: '2026-01-01', when: 'arrived', per: 50_000, yearly: true, until: '01-31' })

    // 2026-12-31 23:59 WIB = 2026-12-31 16:59 UTC -> year 2026 even when delivered on 2027-01-05.
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 12, 31, 23, 59), id2026)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2027, 1, 5, 10, 0), id2026)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id2026)
      settleOrder(sql, id2026, jakarta(2026, 12, 31, 23, 59))
      settleOrder(sql, id2026, jakarta(2027, 1, 13, 0, 0))
    })

    // 2027-01-01 00:00 WIB = 2026-12-31 17:00 UTC -> year 2027.
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2027, 1, 1, 0, 0), id2027)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id2027)
      settleOrder(sql, id2027, jakarta(2027, 1, 1, 0, 0))
    })

    const periods = await inMain(periodsOf)
    expect(periods.map((p) => [p.first_day, p.last_day, p.usable_until])).toEqual([
      ['2026-01-01', '2026-12-31', '2027-01-31'],
      ['2027-01-01', '2027-12-31', '2028-01-31'],
    ])
    const rows = await inMain((sql) => sql.exec<{ order_id: number; paid_day: string; period_id: number }>('SELECT order_id, paid_day, period_id FROM shopkit_turnover WHERE order_id IN (?, ?) ORDER BY order_id', id2026, id2027).toArray())
    expect(rows).toEqual([
      { order_id: id2026, paid_day: '2026-12-31', period_id: periods[0]!.id },
      { order_id: id2027, paid_day: '2027-01-01', period_id: periods[1]!.id },
    ])

    // Asia/Jayapura (UTC+9): 2026-12-31 15:00 UTC is 2027-01-01 00:00 WIT -> year 2027.
    const general = await (await s.send('general')).json<Record<string, unknown>>()
    expect((await s.send('general', 'PUT', { ...general, timezone: 'Asia/Jayapura' })).status).toBe(200)
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', Date.UTC(2026, 11, 31, 15, 0, 0), idJ)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', idJ)
      settleOrder(sql, idJ, Date.UTC(2026, 11, 31, 15, 0, 0))
    })
    const jRow = await inMain((sql) => sql.exec<{ paid_day: string; period_id: number }>('SELECT paid_day, period_id FROM shopkit_turnover WHERE order_id = ?', idJ).one())
    expect(jRow).toEqual({ paid_day: '2027-01-01', period_id: periods[1]!.id })
  })
})

describe('TC-36 full year playthrough and closing rules', () => {
  it('plays through a whole year with hand-written numbers, late alarm, idempotent close, interrupted close, and post-close refund', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p120 = await s.makeProd('Buku 120k', 120_000)
    const p80 = await s.makeProd('Buku 80k', 80_000)
    const p100 = await s.makeProd('Buku 100k', 100_000)
    const budiId = await s.customerId(s.budi.code)
    const sitiId = await s.customerId(s.siti.code)

    // Place/pay orders while points are off so real Date.now() never creates periods outside 2026-2027.
    const b1 = await s.place(p120, 120_000, s.budi.email, s.budi.cookie)
    await s.markPaid(b1); await s.markDelivered(b1)
    const b1Id = await s.orderId(b1)
    const b2 = await s.place(p80, 80_000, s.budi.email, s.budi.cookie)
    await s.markPaid(b2)
    const b2Id = await s.orderId(b2)
    const s1 = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(s1); await s.markDelivered(s1)
    const s1Id = await s.orderId(s1)
    const s2 = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(s2); await s.markDelivered(s2)
    const s2Id = await s.orderId(s2)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover') })

    await s.enablePointsAt(jakarta(2026, 3, 1, 10, 0), { from: '2026-01-01', when: 'arrived', per: 50_000, yearly: true, until: '01-31' })
    // Orders were pre-created before enabling points so real Date.now() never creates periods; settle them explicitly below.
    await inMain((sql) => { sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'count'") })

    // --- Budi ---
    // Order 1: paid 2026-03-01, delivered 2026-03-05 -> ready 2026-03-13 (120k -> 2 pts).
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 3, 1, 10, 0), b1Id)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2026, 3, 5, 10, 0), b1Id)
      settleOrder(sql, b1Id, jakarta(2026, 3, 13, 0, 0))
    })
    const p2026 = (await inMain(periodsOf))[0]!
    expect(p2026).toMatchObject({ first_day: '2026-01-01', last_day: '2026-12-31', usable_until: '2027-01-31', rupiah_per_point: 50_000 })
    // Order 2: paid 2026-12-20 (80k), NOT shipped yet -> waits across year boundary!
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 12, 20, 10, 0), b2Id)
      settleOrder(sql, b2Id, jakarta(2026, 12, 20, 10, 0))
    })
    // Before closing: Budi has 2 usable pts (from 120k), 2 pending pts (floor((120k+80k)/50k) - 2 = 2).
    const budiBefore = await inMain((sql) => ({
      e: entriesOf(sql).filter((x) => x.customer_id === budiId),
    }))
    expect(budiBefore.e.map((x) => [x.kind, x.delta, x.after])).toEqual([['order', 2, 2]])

    // --- Siti ---
    // Order 1: paid 2026-05-01, delivered 2026-05-05 (100k -> 2 pts).
    // Staff takes 1 pt (after = 1). Full refund (order delta -2 -> after = -1!).
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 5, 1, 10, 0), s1Id)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2026, 5, 5, 10, 0), s1Id)
      settleOrder(sql, s1Id, jakarta(2026, 5, 13, 0, 0))
    })
    expect(await inMain((_sql, storage) =>
      adjustPoints(storage, 1, { customerCode: s.siti.code, periodId: p2026.id, delta: -1, seen: 2, reason: 'Tukar manual' }, jakarta(2026, 5, 14, 0, 0)),
    )).toMatchObject({ ok: true, balance: 1 })
    await inMain((sql) => {
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 110000 WHERE id = ?`, s1Id)
      settleOrder(sql, s1Id, jakarta(2026, 6, 1, 0, 0))
    })
    const sitiEntriesBefore = await inMain((sql) => entriesOf(sql).filter((x) => x.customer_id === sitiId))
    expect(sitiEntriesBefore.map((x) => [x.kind, x.delta, x.after])).toEqual([['order', 2, 2], ['staff', -1, 1], ['order', -2, -1]])

    // Simulate interrupted close: close ONLY Budi first, before alarm runs for Siti.
    // usable_until is 2027-01-31, so the closing moment is 2027-02-01 00:00 WIB.
    await inMain((sql) => { closeCustomerPeriod(sql, budiId, p2026, jakarta(2027, 2, 1, 0, 0)) })
    // Run closing alarm for everyone (and run it TWICE to confirm idempotency!).
    await inMain((sql) => { runPointsAlarm(sql, jakarta(2027, 2, 1, 0, 0)) })
    const afterFirstClose = await inMain(entriesOf)
    await inMain((sql) => { runPointsAlarm(sql, jakarta(2027, 2, 1, 0, 5)) })
    const afterSecondClose = await inMain(entriesOf)
    expect(afterSecondClose).toEqual(afterFirstClose)

    const periods = await inMain(periodsOf)
    expect(periods).toHaveLength(2)
    expect(periods[0]!.closed_at).not.toBeNull()
    const p2027 = periods[1]!

    // Budi: 2 pts expired in 2026; waiting order b2 moved to 2027 (not lost!).
    const budiAfterClose = afterFirstClose.filter((x) => x.customer_id === budiId)
    expect(budiAfterClose.map((x) => [x.period_id, x.kind, x.delta, x.after])).toEqual([
      [p2026.id, 'order', 2, 2],
      [p2026.id, 'expire', -2, 0],
    ])
    const b2Period = await inMain((sql) => sql.exec<{ period_id: number }>('SELECT period_id FROM shopkit_turnover WHERE order_id = ?', b2Id).one().period_id)
    expect(b2Period).toBe(p2027.id)

    // Siti: -1 carried out of 2026 (+1 carry -> 0) and carried into 2027 (-1 carry -> -1) EXACTLY ONCE.
    const sitiAfterClose = afterFirstClose.filter((x) => x.customer_id === sitiId)
    expect(sitiAfterClose.map((x) => [x.period_id, x.kind, x.delta, x.after])).toEqual([
      [p2026.id, 'order', 2, 2],
      [p2026.id, 'staff', -1, 1],
      [p2026.id, 'order', -2, -1],
      [p2026.id, 'carry', 1, 0],
      [p2027.id, 'carry', -1, -1],
    ])

    // Refund of b1 AFTER closing changes turnover only, NOT points!
    await inMain((sql) => {
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 130000 WHERE id = ?`, b1Id)
      settleOrder(sql, b1Id, jakarta(2027, 2, 5, 0, 0))
    })
    expect(await inMain((sql) => sql.exec<{ net: number }>('SELECT net FROM shopkit_turnover WHERE order_id = ?', b1Id).one().net)).toBe(0)
    expect(await inMain(entriesOf)).toEqual(afterFirstClose)

    // Now b2 (80k) arrives in 2027 -> Budi earns floor(80k/50k) = 1 pt in 2027.
    await markDeliveredSql(b2Id, jakarta(2027, 2, 10, 10, 0))
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_turnover SET ready_at = NULL, ready = 0 WHERE order_id = ?', b2Id)
      settleOrder(sql, b2Id, jakarta(2027, 2, 18, 0, 0))
    })
    expect(await inMain((sql) => entriesOf(sql).filter((x) => x.customer_id === budiId && x.period_id === p2027.id).map((x) => [x.kind, x.delta, x.after]))).toEqual([
      ['order', 1, 1],
    ])

    // Siti buys 100k in 2027 (2 pts): first covers -1 carry, leaving +1 pt!
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2027, 2, 20, 10, 0), s2Id)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2027, 2, 21, 10, 0), s2Id)
      settleOrder(sql, s2Id, jakarta(2027, 3, 1, 0, 0))
    })
    expect(await inMain((sql) => entriesOf(sql).filter((x) => x.customer_id === sitiId && x.period_id === p2027.id).map((x) => [x.kind, x.delta, x.after]))).toEqual([
      ['carry', -1, -1],
      ['order', 2, 1],
    ])
    await inMain(assertPointLedgerInvariant)
  })

  it('handles late alarm: refund after usable_until closes first (turnover only); waiting order moves to next year', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Buku 100k', 100_000)
    const o1 = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o1)
    const id1 = await s.orderId(o1)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover') })
    await s.enablePointsAt(jakarta(2026, 6, 1, 10, 0), { from: '2026-01-01', when: 'paid', per: 50_000, yearly: true, until: '01-31' })

    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 6, 1, 10, 0), id1)
      settleOrder(sql, id1, jakarta(2026, 6, 1, 10, 0))
    })
    // Alarm has NOT run yet; it is now 2027-02-05 (> usable_until 2027-01-31).
    // Before closing: customerPoints reports usable = 0 because usable_until has passed!
    const viewLate = await inMain((sql) => customerPoints(sql, s.budi.code, 1, jakarta(2027, 2, 5, 0, 0)))
    expect(viewLate?.totals.usable).toBe(0)

    // Refund o1!
    await inMain((sql) => {
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 110000 WHERE id = ?`, id1)
      settleOrder(sql, id1, jakarta(2027, 2, 5, 0, 0))
    })
    const rows = await inMain(entriesOf)
    // Points were NOT taken back (old period closed first); instead +2 expired!
    expect(rows.map((x) => [x.kind, x.delta, x.after])).toEqual([['order', 2, 2], ['expire', -2, 0]])
    expect(await inMain((sql) => sql.exec<{ net: number }>('SELECT net FROM shopkit_turnover WHERE order_id = ?', id1).one().net)).toBe(0)
    await inMain(assertPointLedgerInvariant)
  })

  it('late alarm: order ready BEFORE usable_until settles in old period; order ready AFTER moves to next year', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Buku 100k', 100_000)
    const oBefore = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(oBefore); await s.markDelivered(oBefore)
    const idBefore = await s.orderId(oBefore)
    const oAfter = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oAfter); await s.markDelivered(oAfter)
    const idAfter = await s.orderId(oAfter)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover') })
    await s.enablePointsAt(jakarta(2026, 12, 28, 10, 0), { from: '2026-01-01', when: 'arrived', per: 50_000, yearly: true, until: '01-31' })

    // Budi: delivered 2027-01-10 -> ready_at 2027-01-18 (< 2027-01-31) -> settles in 2026 and expires.
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 12, 28, 10, 0), idBefore)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2027, 1, 10, 10, 0), idBefore)
      settleOrder(sql, idBefore, jakarta(2027, 1, 10, 10, 0))
    })
    // Siti: delivered 2027-01-28 -> ready_at 2027-02-05 (>= 2027-01-31) -> moves to 2027!
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', jakarta(2026, 12, 28, 10, 0), idAfter)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, jakarta(2027, 1, 28, 10, 0), idAfter)
      settleOrder(sql, idAfter, jakarta(2027, 1, 28, 10, 0))
    })

    // Late alarm runs on 2027-02-10.
    await inMain((sql) => { runPointsAlarm(sql, jakarta(2027, 2, 10, 0, 0)) })
    const [p2026, p2027] = await inMain(periodsOf)
    const entries = await inMain(entriesOf)
    const budiId = await s.customerId(s.budi.code)
    const sitiId = await s.customerId(s.siti.code)
    expect(entries.filter((e) => e.customer_id === budiId).map((e) => [e.period_id, e.kind, e.delta, e.after])).toEqual([
      [p2026!.id, 'order', 2, 2],
      [p2026!.id, 'expire', -2, 0],
    ])
    expect(entries.filter((e) => e.customer_id === sitiId).map((e) => [e.period_id, e.kind, e.delta, e.after])).toEqual([
      [p2027!.id, 'order', 2, 2],
    ])
    await inMain(assertPointLedgerInvariant)
  })
})

describe('TC-37 eligibility and customer type/group changes', () => {
  it('excludes guest, manual, and unchosen groups; changing group/type does not affect older orders', async () => {
    const s = await setupStore()
    await s.enablePoints({ from: yearStartOf(), when: 'paid', for: [s.gold], per: 50_000 })
    const p100 = await s.makeProd('Barang 100k', 100_000)

    // Guest order: turnover exists, earns = 0.
    const oGuest = await s.place(p100, 100_000, 'guest@example.com')
    await s.markPaid(oGuest)
    const gId = await s.orderId(oGuest)
    expect(await inMain((sql) => sql.exec<{ earns: number; net: number }>('SELECT earns, net FROM shopkit_turnover WHERE order_id = ?', gId).one())).toEqual({ earns: 0, net: 100_000 })

    // Manual customer in Gold: earns = 0 (not login).
    const manual = await (await s.send('customers', 'POST', {
      firstName: 'Manual', lastName: '', email: 'manual@example.com', phone: '', newsletter: false,
      type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: s.gold,
    })).json<{ code: string }>()
    const oManual = await s.place(p100, 100_000, 'manual@example.com')
    await s.markPaid(oManual)
    const mId = await s.orderId(oManual)
    expect(await inMain((sql) => sql.exec<{ earns: number }>('SELECT earns FROM shopkit_turnover WHERE order_id = ?', mId).one().earns)).toBe(0)

    // Turn manual into login: older order stays earns = 0, new order earns!
    expect((await s.send(`customers/${manual.code}/password`, 'PUT', { password: 'Password-Manual-1' })).status).toBe(200)
    const oManual2 = await s.place(p100, 100_000, 'manual@example.com')
    await s.markPaid(oManual2)
    expect((await db().shopkitCustomerPoints(manual.code))?.totals.usable).toBe(2)

    // Switch pointsFor to Silver only; move Siti from Gold to Silver -> Siti's old order stays earns = 0, new earns!
    await s.enablePoints({ for: [s.silver] })
    const oSiti1 = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oSiti1)
    expect((await db().shopkitCustomerPoints(s.siti.code))?.totals.usable).toBe(0)
    await inMain((sql) => { sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE code = ?', s.silver, s.siti.code) })
    const oSiti2 = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oSiti2)
    expect((await db().shopkitCustomerPoints(s.siti.code))?.totals.usable).toBe(2)
    const sitiRows = await inMain((sql) => sql.exec<{ order_id: number; group_id: number; earns: number }>('SELECT order_id, group_id, earns FROM shopkit_turnover WHERE order_id IN (?, ?) ORDER BY order_id',
      sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oSiti1.number).one().id,
      sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oSiti2.number).one().id,
    ).toArray())
    expect(sitiRows.map((r) => [r.group_id, r.earns])).toEqual([[s.gold, 0], [s.silver, 1]])
  })
})

describe('TC-38 refunds, negative balance, staff adjustment, and off mode', () => {
  it('takes back points on partial/whole refund even below zero and when points are turned off; cancel_refund restores', async () => {
    const s = await setupStore()
    await s.enablePoints({ from: yearStartOf(), when: 'paid', per: 50_000 })
    const p150 = await s.makeProd('Barang 150k', 150_000)

    const o1 = await s.place(p150, 150_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o1)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(3)

    // Staff takes 2 pts -> 1 left.
    const periodId = (await inMain(periodsOf))[0]!.id
    expect(await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId, delta: -2, seen: 3, reason: 'Penyesuaian uji' })).toMatchObject({ ok: true, balance: 1 })
    // Rejects stale seen, bad reason, and going below zero by hand.
    expect(await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId, delta: 1, seen: 3, reason: 'Stale seen' })).toMatchObject({ status: 409 })
    expect(await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId, delta: 1, seen: 1, reason: 'No' })).toMatchObject({ errors: { reason: expect.any(String) } })
    expect(await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId, delta: -2, seen: 1, reason: 'Terlalu banyak' })).toMatchObject({ status: 409 })

    // Turn points OFF: refund of already-earning order STILL takes points back!
    await s.enablePoints({ enabled: false })
    expect((await s.send(`orders/${o1.number}/payment`, 'POST', { action: 'refund', mode: 'total', amount: null, reason: 'Refund penuh' })).status).toBe(200)
    const afterRefund = (await db().shopkitCustomerPoints(s.budi.code))!
    expect(afterRefund.totals).toMatchObject({ balance: -2, usable: 0 })

    // cancel_refund restores +3 -> back to 1!
    expect((await s.send(`orders/${o1.number}/payment`, 'POST', { action: 'cancel_refund' })).status).toBe(200)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals).toMatchObject({ balance: 1, usable: 1 })

    // Delete customer with points succeeds, leaving rows with customer_id = NULL.
    expect((await s.send(`customers/${s.budi.code}`, 'DELETE')).status).toBe(200)
    const kept = await inMain(entriesOf)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.every((e) => e.customer_id === null)).toBe(true)
    await inMain(assertPointLedgerInvariant)
  })
})

describe('TC-42 setting changes, switching on/off/on, and alarm safety', () => {
  it('keeps running period rate when it has entries; counts earlier same-day orders on switch-on without double counting', async () => {
    const s = await setupStore()
    const p100 = await s.makeProd('Barang 100k', 100_000)

    // Points OFF: order placed and paid sets no extra alarm and writes no point entries.
    const oEarly = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(oEarly)
    expect(await inMain(entriesOf)).toEqual([])
    expect(await inMain((_sql, storage) => storage.getAlarm())).toBeNull()

    // Switch ON with from = today: picks up oEarly via count job!
    const today = dayOf(Date.now())
    await s.enablePoints({ from: today, when: 'paid', per: 50_000 })
    await s.drainAlarm()
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(2)

    // Turn OFF, then ON again from Jan 1 -> oEarly is NOT counted twice!
    await s.enablePoints({ enabled: false })
    await s.enablePoints({ enabled: true, from: yearStartOf(), when: 'paid', per: 50_000 })
    await s.drainAlarm()
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(2)

    // Change pointsPer while running period has entries -> running period stays at 50,000!
    await s.enablePoints({ per: 100_000 })
    const p = (await inMain(periodsOf))[0]!
    expect(p.rupiah_per_point).toBe(50_000)
    const o2 = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o2)
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(4)

    // Switch pointsWhen from arrived to paid while an order waits -> ready job marks it ready!
    await s.enablePoints({ when: 'arrived' })
    const oWait = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oWait)
    expect((await db().shopkitCustomerPoints(s.siti.code))?.totals).toMatchObject({ usable: 0, pending: 2 })
    await s.enablePoints({ when: 'paid' })
    await s.drainAlarm()
    expect((await db().shopkitCustomerPoints(s.siti.code))?.totals).toMatchObject({ usable: 2, pending: 0 })

    // Changing arrivalDays / waitDays while an order waits recomputes ready_at via the ready job.
    await s.enablePoints({ when: 'arrived', arrivalDays: 14, waitDays: 7 })
    const oWait2 = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oWait2)
    await s.markDelivered(oWait2)
    const idWait2 = await s.orderId(oWait2)
    const beforeReady = await inMain((sql) => sql.exec<{ ready_at: number }>('SELECT ready_at FROM shopkit_turnover WHERE order_id = ?', idWait2).one().ready_at)
    await s.enablePoints({ waitDays: 10 })
    await s.drainAlarm()
    const afterReady = await inMain((sql) => sql.exec<{ ready_at: number }>('SELECT ready_at FROM shopkit_turnover WHERE order_id = ?', idWait2).one().ready_at)
    expect(afterReady - beforeReady).toBe(3 * 86_400_000)

    // Once all jobs finish and nothing is due, pointsDue does NOT return "now" again.
    expect(await inMain((sql) => sql.exec('SELECT 1 FROM shopkit_settle_jobs').toArray())).toEqual([])
    const nextDue = await inMain((sql) => pointsDue(sql))
    expect(nextDue === null || nextDue > Date.now() + 60_000).toBe(true)

    // Multiple posts in one transaction keep `after` equal to exact running sum of delta.
    const sitiId = await s.customerId(s.siti.code)
    const pId = (await inMain(periodsOf))[0]!.id
    await inMain((sql, storage) => {
      storage.transactionSync(() => {
        post(sql, 'shopkit_point_entries', { customerId: sitiId, periodId: pId, delta: 5, kind: 'staff', reason: 'Satu', actorId: 1, at: Date.now() })
        post(sql, 'shopkit_point_entries', { customerId: sitiId, periodId: pId, delta: -2, kind: 'staff', reason: 'Dua', actorId: 1, at: Date.now() })
        post(sql, 'shopkit_point_entries', { customerId: sitiId, periodId: pId, delta: 3, kind: 'staff', reason: 'Tiga', actorId: 1, at: Date.now() })
      })
    })
    await inMain(assertPointLedgerInvariant)
  })

  it('non-expiring mode: updates empty period immediately, ends period with entries today on rate/mode change', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Barang 100k', 100_000)
    await s.enablePoints({ yearly: false, per: 50_000, when: 'paid', from: yearStartOf() })
    const o1 = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o1)
    expect((await inMain(periodsOf))[0]).toMatchObject({ last_day: null, usable_until: null, rupiah_per_point: 50_000 })

    // Change rate while period has entries -> closes last_day to today!
    const today = dayOf(Date.now())
    await s.enablePoints({ per: 100_000 })
    expect((await inMain(periodsOf))[0]).toMatchObject({ last_day: today, usable_until: null, rupiah_per_point: 50_000 })
    await inMain(assertPointLedgerInvariant)
  })

  it('updates a running period with no entries when rate or yearly changes', async () => {
    const s = await setupStore('Asia/Jakarta')
    const today = dayOf(Date.now())
    await s.enablePoints({ yearly: true, per: 50_000, until: '01-31', from: today })
    // Seed an empty period by calling savePointSettings then adjust via finding directly.
    await inMain((sql) => {
      sql.exec('INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 50000, NULL)',
        `${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`, `${Number(today.slice(0, 4)) + 1}-01-31`)
    })
    await s.enablePoints({ per: 75_000, until: '02-15' })
    expect((await inMain(periodsOf))[0]).toMatchObject({
      rupiah_per_point: 75_000,
      usable_until: `${Number(today.slice(0, 4)) + 1}-02-15`,
    })
  })

  it('measures rows read and written for settling one paid order with points off vs on', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Barang 100k', 100_000)
    const measure = (orderId: number) => inMain((sql) => {
      let read = 0
      let written = 0
      const wrapped = {
        exec: (...args: Parameters<SqlStorage['exec']>) => {
          const cur = sql.exec(...args)
          const rows = cur.toArray()
          read += cur.rowsRead
          written += cur.rowsWritten
          return {
            toArray: () => rows,
            one: () => rows[0]!,
            rowsRead: cur.rowsRead,
            rowsWritten: cur.rowsWritten,
          }
        },
      } as unknown as SqlStorage
      settleOrder(wrapped, orderId, Date.now())
      return { read, written }
    })

    const oOff = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(oOff)
    const idOff = await s.orderId(oOff)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', idOff) })
    const offStats = await measure(idOff)

    await s.enablePoints({ from: yearStartOf(), when: 'paid', per: 50_000 })
    const oOn = await s.place(p100, 100_000, s.siti.email, s.siti.cookie)
    await s.markPaid(oOn)
    const idOn = await s.orderId(oOn)
    await inMain((sql) => {
      sql.exec('DELETE FROM shopkit_point_entries')
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', idOn)
    })
    const onStats = await measure(idOn)
    console.info(`POINTS_ROW_COST off=${JSON.stringify(offStats)} on=${JSON.stringify(onStats)}`)
    expect(offStats.written).toBeGreaterThan(0)
    expect(onStats.written).toBeGreaterThan(offStats.written)
  })
})

describe('16b review fixes (A to G)', () => {
  const setPaid = (id: number, at: number) => inMain((sql) => {
    sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', at, id)
    sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
  })
  const now0 = jakarta(2026, 12, 20, 10, 0)

  it('A: points are usable through the last minute of usable_until (31 January) and close on 1 February', async () => {
    const s = await setupStore()
    const p = await s.makeProd('A', 100_000)
    const o = await s.place(p, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o)
    const id = await s.orderId(o)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover') })
    await s.enablePointsAt(now0, { from: '2026-01-01', when: 'paid', per: 50_000 })
    await setPaid(id, now0)
    await inMain((sql) => { settleOrder(sql, id, now0) })
    const r = await inMain((sql) => [
      customerPoints(sql, s.budi.code, 1, jakarta(2027, 1, 30, 12))?.totals.usable,
      customerPoints(sql, s.budi.code, 1, jakarta(2027, 1, 31, 23, 59))?.totals.usable,
      customerPoints(sql, s.budi.code, 1, jakarta(2027, 2, 1, 0, 0))?.totals.usable,
    ])
    expect(r).toEqual([2, 2, 0])
    // Running alarm at 23:59 on 31 Jan does NOT close the period; at 00:00 on 1 Feb it closes.
    await inMain((sql) => { runPointsAlarm(sql, jakarta(2027, 1, 31, 23, 59)) })
    expect((await inMain(periodsOf))[0]!.closed_at).toBeNull()
    await inMain((sql) => { runPointsAlarm(sql, jakarta(2027, 2, 1, 0, 0)) })
    expect((await inMain(periodsOf))[0]!.closed_at).not.toBeNull()
  })

  it('B: not expiring, counted from 1 January, orders confirmed out of order stay in one period', async () => {
    const s = await setupStore()
    const p = await s.makeProd('B', 30_000)
    const ids: number[] = []
    for (let i = 0; i < 3; i++) {
      const o = await s.place(p, 30_000, s.budi.email, s.budi.cookie)
      await s.markPaid(o)
      ids.push(await s.orderId(o))
    }
    await setPaid(ids[0]!, jakarta(2026, 1, 10, 9))
    await setPaid(ids[1]!, jakarta(2026, 1, 5, 9))
    await setPaid(ids[2]!, jakarta(2026, 1, 12, 9))
    await s.enablePointsAt(now0, { from: '2026-01-01', yearly: false, when: 'paid', per: 45_000 })
    await inMain((sql) => { runPointsAlarm(sql, now0) })
    const r = await inMain((sql) => ({
      periods: periodsOf(sql).length,
      usable: customerPoints(sql, s.budi.code, 1, now0)?.totals.usable,
    }))
    expect(r).toEqual({ periods: 1, usable: 2 })
  })

  it('C: switched off while the count job still waits drops the job and gives nothing', async () => {
    const s = await setupStore()
    const p = await s.makeProd('C', 100_000)
    const o = await s.place(p, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o)
    await s.enablePoints({ when: 'paid', per: 50_000 })
    await s.enablePoints({ enabled: false })
    const n = await inMain((sql) => { runPointsAlarm(sql, Date.now()); return entriesOf(sql).length })
    expect(n).toBe(0)
  })

  it('D: a lower rate on a period without entries settles orders that are already ready', async () => {
    const s = await setupStore()
    await s.enablePoints({ when: 'paid', per: 50_000 })
    const p = await s.makeProd('D', 40_000)
    const o = await s.place(p, 40_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o)
    await inMain((sql) => { runPointsAlarm(sql) })
    await s.enablePoints({ per: 10_000 })
    await inMain((sql) => { runPointsAlarm(sql) })
    expect((await db().shopkitCustomerPoints(s.budi.code))?.totals.usable).toBe(4)
  })

  it('E: staff may add points to a negative amount', async () => {
    const s = await setupStore()
    await s.enablePoints({ when: 'paid', per: 50_000 })
    const cid = await s.customerId(s.budi.code)
    await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId: null, delta: 1, seen: 0, reason: 'Bonus awal' })
    const r = await inMain((sql, storage) => {
      const pid = periodsOf(sql)[0]!.id
      post(sql, 'shopkit_point_entries', { customerId: cid, periodId: pid, delta: -6, kind: 'order', at: Date.now() })
      return adjustPoints(storage, 1, { customerCode: s.budi.code, periodId: pid, delta: 3, seen: -5, reason: 'Koreksi sebagian' })
    })
    expect(r).toMatchObject({ ok: true, balance: -2 })
  })

  it('F: a period made by Ubah Poin schedules its closing alarm', async () => {
    const s = await setupStore()
    await s.enablePoints({ when: 'paid', per: 50_000 })
    await inMain((sql) => { runPointsAlarm(sql) })
    await inMain((_q, st) => st.deleteAlarm())
    expect(await db().shopkitAdjustPoints(1, { customerCode: s.budi.code, periodId: null, delta: 5, seen: 0, reason: 'Bonus awal' })).toMatchObject({ ok: true })
    expect(await inMain((_q, st) => st.getAlarm())).not.toBeNull()
  })

  it('G: refuses a start date outside today or 1 January of this year, while keeping an unchanged stored date', async () => {
    const s = await setupStore()
    const c = await db().shopkitPointSettings()
    expect(await db().shopkitSavePointSettings(1, { ...c, enabled: true, from: '2020-01-01' })).toHaveProperty('errors')
    // Seed an older stored date (e.g. from last year) and confirm saving other settings keeps it valid.
    await inMain((sql) => {
      sql.exec("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('shopkit.pointsFrom', '\"2025-01-01\"', '2026-01-01T00:00:00.000Z', 1) ON CONFLICT(key) DO UPDATE SET value = '\"2025-01-01\"'")
    })
    const cur = await db().shopkitPointSettings()
    expect(cur.from).toBe('2025-01-01')
    expect(await db().shopkitSavePointSettings(1, { ...cur, enabled: true, per: 60_000 })).toEqual({ ok: true })
  })

  it('decision 19: order paid while on still earns when ready after switching off; order paid while off earns nothing; switching back on with today gives nothing twice', async () => {
    const s = await setupStore('Asia/Jakarta')
    const p100 = await s.makeProd('Buku 100k', 100_000)
    await s.enablePoints({ from: dayOf(Date.now()), when: 'arrived', per: 50_000, waitDays: 7 })

    // Paid while ON (waiting for arrival).
    const oOn = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(oOn)
    await s.markDelivered(oOn)

    // Switch OFF.
    await s.enablePoints({ enabled: false })

    // Paid while OFF -> earns nothing!
    const oOff = await s.place(p100, 100_000, s.budi.email, s.budi.cookie)
    await s.markPaid(oOff)
    await s.markDelivered(oOff)

    // oOn becomes ready after waitDays -> STILL gets its 2 points (one entry); oOff gets nothing.
    await inMain((sql) => { runPointsAlarm(sql, Date.now() + 9 * 86_400_000) })
    const afterOff = await inMain(entriesOf)
    expect(afterOff.map((e) => [e.kind, e.delta, e.after])).toEqual([['order', 2, 2]])
    const offId = await s.orderId(oOff)
    expect(await inMain((sql) => sql.exec<{ earns: number }>('SELECT earns FROM shopkit_turnover WHERE order_id = ?', offId).one().earns)).toBe(0)

    // Switch back ON with 'today' -> nothing twice! Wait: oOff was paid today, so count job visits it if paid today;
    // SPEC says switching on with today counts orders paid earlier the same day, so move oOff to yesterday to verify oOn is never doubled.
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', Date.now() - 86_400_000, offId)
      sql.exec('UPDATE shopkit_turnover SET paid_day = ? WHERE order_id = ?', dayOf(Date.now() - 86_400_000), offId)
    })
    await s.enablePoints({ enabled: true, from: dayOf(Date.now()), when: 'arrived', per: 50_000 })
    await inMain((sql) => { runPointsAlarm(sql, Date.now() + 10 * 86_400_000) })
    const afterReEnable = await inMain(entriesOf)
    expect(afterReEnable).toEqual(afterOff)
    await inMain(assertPointLedgerInvariant)
  })

  it('I: rate changed while points are off on a period without entries settles already-paid orders', async () => {
    const s = await setupStore()
    const p = await s.makeProd('I', 40_000)
    const o = await s.place(p, 40_000, s.budi.email, s.budi.cookie)
    await s.markPaid(o)
    const id = await s.orderId(o)
    await inMain((sql) => { sql.exec('DELETE FROM shopkit_turnover') })
    await s.enablePointsAt(now0, { from: '2026-01-01', when: 'paid', per: 50_000 })
    // Order was pre-created before enabling points so real Date.now() never creates periods; settle it at now0 - 1d below.
    await inMain((sql) => { sql.exec("DELETE FROM shopkit_settle_jobs WHERE kind = 'count'") })
    await inMain((sql) => { runPointsAlarm(sql, now0) })
    await setPaid(id, now0 - 86_400_000)
    await inMain((sql) => { settleOrder(sql, id, now0) })
    await s.enablePointsAt(now0, { enabled: false })
    await s.enablePointsAt(now0, { enabled: false, per: 10_000 })
    await inMain((sql) => { runPointsAlarm(sql, now0) })
    await s.enablePointsAt(now0, { enabled: true, from: dayOf(now0) })
    await inMain((sql) => { runPointsAlarm(sql, now0) })
    await inMain((sql) => { runPointsAlarm(sql, now0) })
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, now0)?.totals.usable)).toBe(4)
  })
})

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FUZZ_SEEDS = [2026123102, 7524, 8310, 7131, 7262, 7393] as const

describe('randomized points invariants across two year ends', () => {
  for (const seed of FUZZ_SEEDS) {
    it(`seed=${seed}: holds running sums, no period overlap, single open-ended period, order sum == floor(net/rate), and idempotent alarm`, async () => {
      const rng = mulberry32(seed)
    const pick = <T,>(items: readonly T[]) => items[Math.floor(rng() * items.length)]!

    const s = await setupStore('Asia/Jakarta')
    const pA = await s.makeProd('Fuzz A', 30_000)
    const pB = await s.makeProd('Fuzz B', 70_000)
    const customers = [s.budi, s.siti]
    const budiId = await s.customerId(s.budi.code)
    const sitiId = await s.customerId(s.siti.code)
    const cIds = [budiId, sitiId]
    const orderIds: number[] = []

    let clock = jakarta(2026, 11, 15, 10, 0)
    const saveSettings = (patch: Record<string, unknown>) => inMain((sql, storage) => {
      const cur = {
        enabled: sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.points'").toArray()[0]?.value === 'true',
        from: JSON.parse(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.pointsFrom'").toArray()[0]?.value ?? '""') as string,
        for: 'all' as const,
        per: Number(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.pointsPer'").toArray()[0]?.value ?? '50000'),
        when: JSON.parse(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.pointsWhen'").toArray()[0]?.value ?? '"arrived"') as 'arrived' | 'paid',
        yearly: sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.pointsYearly'").toArray()[0]?.value !== 'false',
        until: JSON.parse(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.pointsUntil'").toArray()[0]?.value ?? '"01-31"') as string,
        arrivalDays: Number(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.arrivalDays'").toArray()[0]?.value ?? '14'),
        waitDays: Number(sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.waitDays'").toArray()[0]?.value ?? '7'),
      }
      const next = { ...cur, ...patch }
      if (next.enabled && !next.from) next.from = dayOf(clock)
      const saveFn = (raw: unknown) => {
        // Save directly through settings + points logic at the simulated clock.
        return savePointSettingsAt(storage, 1, raw, clock)
      }
      return saveFn(next)
    })

    const { savePointSettings: savePointSettingsAt } = await import('./points')
    await saveSettings({ enabled: true, from: '2026-01-01', per: 50_000, when: 'arrived', yearly: true, until: '01-31', waitDays: 5 })

    const checkAll = async (step: number, label: string) => {
      await inMain((sql) => {
        assertPointLedgerInvariant(sql)
        const today = dayOf(clock)
        const periods = periodsOf(sql)
        for (const p of periods) {
          if (p.closed_at !== null) continue
          if (p.usable_until !== null && today > p.usable_until) continue
          for (const cid of cIds) {
            const readyNet = sql.exec<{ n: number }>(
              'SELECT coalesce(sum(net), 0) AS n FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 1',
              cid, p.id,
            ).one().n
            const orderPts = sql.exec<{ n: number }>(
              "SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries WHERE customer_id = ? AND period_id = ? AND kind = 'order'",
              cid, p.id,
            ).one().n
            // When rate changed on an empty period or a count job is still pending, alarm settles it next.
            const pendingJobs = sql.exec('SELECT 1 FROM shopkit_settle_jobs LIMIT 1').toArray().length
            if (pendingJobs === 0) {
              expect(orderPts, `step ${step} (${label}): c=${cid} p=${p.id} orderPts vs floor(${readyNet}/${p.rupiah_per_point})`).toBe(Math.floor(readyNet / p.rupiah_per_point))
            }
          }
        }
        // Running runPointsAlarm a second time at the exact same timestamp writes 0 rows when no jobs are pending.
        const before = entriesOf(sql)
        runPointsAlarm(sql, clock)
        const after1 = entriesOf(sql)
        const jobsLeft = sql.exec('SELECT 1 FROM shopkit_settle_jobs LIMIT 1').toArray().length
        if (jobsLeft === 0) {
          runPointsAlarm(sql, clock)
          const after2 = entriesOf(sql)
          expect(after2, `step ${step} (${label}): second runPointsAlarm wrote rows`).toEqual(after1)
          void before
        }
      })
    }

    const targetClock = jakarta(2028, 2, 1)
    const ops = ['order', 'deliver', 'refund', 'cancel_refund', 'advance', 'advance', 'toggle', 'rate', 'when', 'yearly', 'adjust', 'alarm'] as const
    for (let step = 1; step <= 180 || clock <= targetClock; step++) {
      if (step > 500) break
      const op = pick(ops)
      switch (op) {
        case 'order': {
          const who = pick(customers)
          const prod = pick([pA, pB])
          const price = prod.code === pA.code ? 30_000 : 70_000
          const o = await s.place(prod, price, who.email, who.cookie)
          // Keep shopkit.points off during markPaid so real Date.now() never creates periods outside the simulated clock.
          const wasEnabled = await inMain((sql) => {
            const row = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.points'").toArray()[0]?.value
            sql.exec("UPDATE settings SET value = 'false' WHERE key = 'shopkit.points'")
            return row
          })
          await s.markPaid(o)
          await inMain((sql) => {
            if (wasEnabled !== undefined) sql.exec("UPDATE settings SET value = ? WHERE key = 'shopkit.points'", wasEnabled)
          })
          const id = await s.orderId(o)
          // Simulate an order sometimes paid a few days earlier (out-of-order confirmation).
          const paidTime = clock - (rng() > 0.7 ? Math.floor(rng() * 10 + 1) * 86_400_000 : 0)
          await inMain((sql) => {
            sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', paidTime, id)
            sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
            sql.exec('DELETE FROM shopkit_point_entries WHERE order_id = ?', id)
            settleOrder(sql, id, clock)
          })
          orderIds.push(id)
          break
        }
        case 'deliver': {
          if (!orderIds.length) break
          const id = pick(orderIds)
          await inMain((sql) => {
            const st = sql.exec<{ shipping_status: string; payment_status: string }>('SELECT shipping_status, payment_status FROM shopkit_orders WHERE id = ?', id).one()
            if (st.shipping_status === 'unshipped' && st.payment_status === 'paid') {
              sql.exec("UPDATE shopkit_orders SET shipping_status = 'delivered' WHERE id = ?", id)
              sql.exec("INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'delivered', '', 1, ?)", id, clock)
              settleOrder(sql, id, clock)
            }
          })
          break
        }
        case 'refund': {
          if (!orderIds.length) break
          const id = pick(orderIds)
          await inMain((sql) => {
            const o = sql.exec<{ payment_status: string; total: number }>('SELECT payment_status, total FROM shopkit_orders WHERE id = ?', id).one()
            if (o.payment_status === 'paid') {
              sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = ? WHERE id = ?", o.total, id)
              sql.exec("INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'refunded', '', 1, ?)", id, clock)
              settleOrder(sql, id, clock)
            }
          })
          break
        }
        case 'cancel_refund': {
          if (!orderIds.length) break
          const id = pick(orderIds)
          await inMain((sql) => {
            const o = sql.exec<{ payment_status: string }>('SELECT payment_status FROM shopkit_orders WHERE id = ?', id).one()
            if (o.payment_status === 'refunded') {
              sql.exec("UPDATE shopkit_orders SET payment_status = 'paid', refund_amount = NULL WHERE id = ?", id)
              settleOrder(sql, id, clock)
            }
          })
          break
        }
        case 'advance':
          clock += Math.floor(rng() * 45 + 1) * 86_400_000
          break
        case 'toggle': {
          const on = rng() > 0.4
          await saveSettings({ enabled: on, from: on ? pick([dayOf(clock), `${dayOf(clock).slice(0, 4)}-01-01`]) : undefined })
          break
        }
        case 'rate':
          await saveSettings({ per: pick([25_000, 50_000, 100_000]) })
          break
        case 'when':
          await saveSettings({ when: pick(['arrived', 'paid']) })
          break
        case 'yearly':
          await saveSettings({ yearly: rng() > 0.5 })
          break
        case 'adjust': {
          const who = pick(customers)
          const delta = pick([2, -1, 1, -2])
          await inMain((sql, storage) => {
            const cur = customerPoints(sql, who.code, 1, clock)
            const open = cur?.periods.find((p) => !p.closed)
            if (open) adjustPoints(storage, 1, { customerCode: who.code, periodId: open.periodId, delta, seen: open.balance, reason: 'Fuzz adj' }, clock)
          })
          break
        }
        case 'alarm':
          await inMain((sql) => { runPointsAlarm(sql, clock) })
          break
      }
      // Run alarm to clear any queued jobs before verifying orderPts == floor(net/rate).
      await inMain((sql) => { runPointsAlarm(sql, clock) })
      await checkAll(step, op)
    }
    expect(clock).toBeGreaterThan(targetClock)
    }, 120_000)
  }
})

import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AdminOrder, OrderCreated } from './order'
import { addDays, dayIn, dayStart, parseReportQuery, type HomeFigures, type SalesReport } from './report'
import { productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const TZ = 'Asia/Jakarta'
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
const report = async (query: string) => (await call(`/api/admin/shopkit/reports/sales?${query}`, { cookie: admin })).json<SalesReport>()
const payment = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body })

describe('report dates', () => {
  it('reads the query and finds where a store date starts', () => {
    expect(dayStart('2026-12-13', TZ)).toBe(Date.UTC(2026, 11, 12, 17))
    expect(dayIn(Date.UTC(2026, 11, 12, 17), TZ)).toBe('2026-12-13')
    expect(dayIn(Date.UTC(2026, 11, 12, 16, 59), TZ)).toBe('2026-12-12')
    expect(parseReportQuery(new URLSearchParams(''), '2026-12-13')).toMatchObject({ from: '2026-11-14', to: '2026-12-13', data: 'products', payment: 'valid' })
    expect(parseReportQuery(new URLSearchParams('from=2026-12-14&to=2026-12-13'), '2026-12-13')).toBeNull()
    expect(parseReportQuery(new URLSearchParams('from=2025-01-01&to=2026-12-13'), '2026-12-13')).toBeNull()
    expect(parseReportQuery(new URLSearchParams('data=laba'), '2026-12-13')).toBeNull()
  })
})

describe('Laporan Penjualan', () => {
  it('sums each Data over the period, by day, product, customer, and province, with the filters', async () => {
    const { order, product } = await readyStore(admin, 50, { priceRules: [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: 30_000 }] })
    const today = dayIn(Date.now(), TZ)
    const yesterday = addDays(today, -1)
    const a = await order(2)
    const b = await order(1, '203.0.113.51')
    const c = await order(3, '203.0.113.52')
    await payment(a, { action: 'paid', sendEmail: false })
    await payment(c, { action: 'expire' })
    await inMain((sql) => {
      // A Rp10.000 product discount on A; B was placed yesterday.
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', a.number).one().id
      sql.exec('UPDATE shopkit_orders SET discount = 10000, total = total - 10000 WHERE id = ?', id)
      sql.exec(`INSERT INTO shopkit_order_discounts (order_id, position, discount_id, name, code, type, amount, shipping) VALUES (?, 0, NULL, 'Buka Toko', '', 'fixed', 10000, 0)`, id)
      sql.exec('UPDATE shopkit_orders SET created_at = ? WHERE number = ?', dayStart(yesterday, TZ) + 3_600_000, b.number)
    })
    const totalA = (await (await call(`/api/admin/shopkit/orders/${a.number}`, { cookie: admin })).json<AdminOrder>()).total!

    const period = `from=${yesterday}&to=${today}`
    const sales = await report(period)
    expect(sales.bucket).toBe('day')
    expect(sales.totals).toMatchObject({ value: 140_000, orders: 2, qty: 3, products: 140_000, profit: 30_000 + 20_000 })
    expect(sales.series).toEqual([{ key: yesterday, value: 50_000, orders: 1 }, { key: today, value: 90_000, orders: 1 }])
    expect(sales.byProduct).toEqual([{ key: product.code, label: 'Kaos', value: 140_000, qty: 3, orders: 2 }])
    expect(sales.byCustomer).toMatchObject([{ label: 'Budi', value: 140_000, orders: 2 }])
    expect(sales.byProvince).toMatchObject([{ label: 'Jawa Timur', value: 140_000 }])

    expect((await report(`${period}&data=orders`)).totals.value).toBe(2)
    expect((await report(`${period}&data=profit`)).totals.value).toBe(50_000)
    expect((await report(`${period}&data=total`)).series.at(-1)!.value).toBe(totalA)
    expect((await report(`${period}&payment=paid`)).totals.orders).toBe(1)
    expect((await report(`${period}&payment=all`)).totals.orders).toBe(3) // the expired one too
    expect((await report(`${period}&shipping=shipped`)).totals.orders).toBe(0)
    expect((await report(`${period}&method=cod`)).totals.orders).toBe(0)
    expect((await report(`from=${today}&to=${today}`)).totals.orders).toBe(1)
    expect((await call(`/api/admin/shopkit/reports/sales?from=${today}&to=${yesterday}`, { cookie: admin })).status).toBe(400)
  })

  it('per product: only that product counts, by variation', async () => {
    const { order, product } = await readyStore(admin, 50)
    const other = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(5, { name: 'Topi' }) })).json<{ code: string }>()
    await order(2)
    const sales = await report(`product=${product.code}`)
    expect(sales.totals).toMatchObject({ orders: 1, qty: 2, value: 100_000 })
    expect(sales.byVariation).toEqual([{ key: `${product.code}|`, label: 'Kaos', value: 100_000, qty: 2, orders: 1 }])
    expect((await report(`product=${other.code}`)).totals.orders).toBe(0)
    expect((await report(`from=2026-01-01&to=2026-12-31`)).bucket).toBe('month')
  })
})

describe('Home', () => {
  it("shows today's sales and the orders needing action", async () => {
    const { order } = await readyStore(admin, 50)
    const a = await order(1)
    await order(1, '203.0.113.51') // stays unpaid
    await order(1, '203.0.113.52').then((c) => payment(c, { action: 'expire' }))
    await payment(a, { action: 'paid', sendEmail: false })
    await call(`/api/shopkit/invoice/${a.number}/refund`, { method: 'POST', ip: '203.0.113.61', body: { secret: a.secret, reason: 'Tidak jadi dipakai.' } })
    const figures = await (await call('/api/admin/shopkit/home', { cookie: admin })).json<HomeFigures>()
    expect(figures.today.orders).toBe(2)
    expect(figures.week.orders).toBeGreaterThanOrEqual(2)
    expect(figures.needs).toEqual({ confirmable: 0, unshipped: 0, refund: 1 })
  })
})

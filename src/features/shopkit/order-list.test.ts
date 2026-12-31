// Part 1 (0.3.1): admin order list parity, cache invalidation across every write door, and row-read benchmarks.
import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { orderLabelsSql, saveLabelSet, setOrderLabel } from './labels'
import type { OrderSummary } from './order'
import { dayStart, listOrders, TABS } from './order-admin'
import { hasPreorderSql } from './preorder'
import { inMain, poShop, restored } from './po.sample'
import { invalidateOrderListCache } from './cache'
import { expireDue } from './expiry'
import { readyStore } from './order.sample'

const ALL_TABS = ['', 'active', 'unshipped', 'packed', 'shipped', 'unpaid', 'paid', 'refunded', 'succeeded', 'failed', 'done']
const PAYMENT_VALUES = ['unpaid', 'confirmable', 'processing', 'cod', 'failed', 'paid', 'rejected', 'cancelled', 'expired', 'refund_requested', 'refunded', 'refund_rejected', 'awaiting_shipping_cost']
const SHIPPING_VALUES = ['unshipped', 'packed', 'partial', 'shipped', 'delivered', 'none', 'return_sent', 'return_received']
const METHODS = ['transfer', 'online', 'cod'] as const
const valuesOf = (list: string[]) => Object.fromEntries(list.map((v) => [v, v]))

// Exact pre-0.3.1 reference query kept here to prove parity across every filter, sort, facet, page, and total.
const REF_ORDER_LIST: ListSpec = {
  search: 'haystack',
  sort: { created_at: 'id', total: 'total' },
  defaultSort: '-created_at',
  facets: {
    payment: { column: 'payment_status', values: valuesOf(PAYMENT_VALUES) },
    shipping: { column: 'shipping_status', values: valuesOf(SHIPPING_VALUES) },
    method: { column: 'payment_method', values: { transfer: 'transfer', online: 'online', cod: 'cod' } },
  },
}
const REF_ORDER_ROWS = `(SELECT o.id, o.number, o.name, o.email, o.phone, o.total, o.payment_status, o.shipping_status, o.payment_method, o.shipping_cost, o.created_at,
  (SELECT coalesce(sum(qty), 0) FROM shopkit_order_items i WHERE i.order_id = o.id) AS item_count, ${orderLabelsSql('o.id')} AS labels, ${hasPreorderSql('o.id')} AS preorder,
  o.number || ' ' || o.name || ' ' || o.email || ' ' || o.phone || ' ' || replace(replace(replace(o.phone, ' ', ''), '-', ''), '+', '')
    || ' ' || coalesce((SELECT group_concat(resi, ' ') FROM shopkit_shipments s WHERE s.order_id = o.id), '') AS haystack
  FROM shopkit_orders o)`

function referenceListOrders(sql: SqlStorage, search: string): ListPage<OrderSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const tab = TABS[params.get('tab') ?? '']
  if (tab) where.push(tab)
  const zone = getSetting(sql, 'shopkit.timezone')
  const from = dayStart(params.get('from') ?? '', zone)
  if (from !== null) { where.push('created_at >= ?'); values.push(from) }
  const to = dayStart(params.get('to') ?? '', zone)
  if (to !== null) { where.push('created_at < ?'); values.push(to + 86_400_000) }
  const label = params.get('label') ?? ''
  if (/^[1-9]\d{0,9}$/.test(label)) { where.push('EXISTS (SELECT 1 FROM json_each(labels) WHERE value = ?)'); values.push(Number(label)) }
  if (params.get('preorder') === '1') where.push('preorder = 1')
  const base = where.length ? { where: where.map((w) => `(${w})`).join(' AND '), params: values } : undefined
  const page = listPage<Omit<OrderSummary, 'labels' | 'preorder'> & { haystack?: string; labels: string; preorder: number }>(sql, REF_ORDER_ROWS, '*', REF_ORDER_LIST, parseListQuery(params, REF_ORDER_LIST), base)
  return { total: page.total, items: page.items.map(({ haystack: _, labels, preorder, ...row }) => ({ ...row, preorder: !!preorder, labels: (JSON.parse(labels) as (number | null)[]).filter((id): id is number => id !== null) })) }
}

function measureRows(sql: SqlStorage, fn: () => unknown): number {
  const orig = sql.exec.bind(sql)
  let read = 0
  ;(sql as unknown as { exec: typeof orig }).exec = ((query: string, ...bindings: unknown[]) => {
    const cursor = orig(query, ...(bindings as SqlStorageValue[]))
    const origToArray = cursor.toArray.bind(cursor)
    const origOne = cursor.one.bind(cursor)
    let counted = false
    const add = () => { if (!counted) { counted = true; read += cursor.rowsRead } }
    cursor.toArray = () => { const r = origToArray(); add(); return r }
    cursor.one = () => { const r = origOne(); add(); return r }
    return cursor
  }) as typeof orig
  try { fn() } finally { ;(sql as unknown as { exec: typeof orig }).exec = orig }
  return read
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x1_0000_0000 }
}

function seedOrders(storage: DurableObjectStorage, count: number, seed = 42, baseTime = Date.UTC(2026, 0, 1, 0, 0, 0)) {
  const { sql } = storage
  const rand = rng(seed)
  const chunk = 500
  for (let start = 1; start <= count; start += chunk) {
    const end = Math.min(count, start + chunk - 1)
    storage.transactionSync(() => {
      for (let i = start; i <= end; i++) {
        const pay = PAYMENT_VALUES[Math.floor(rand() * PAYMENT_VALUES.length)]!
        const ship = SHIPPING_VALUES[Math.floor(rand() * SHIPPING_VALUES.length)]!
        const method = METHODS[Math.floor(rand() * METHODS.length)]!
        const total = pay === 'awaiting_shipping_cost' && rand() < 0.5 ? null : 10_000 + Math.floor(rand() * 500_000)
        const created = baseTime + i * 3_600_000
        const phone = `0812 ${String(1000 + (i % 9000))} ${String(1000 + ((i * 7) % 9000))}`
        sql.exec(
          `INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
            pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
            payment_status, shipping_status, stock_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, '35.78.04', 'Wonokromo', 'Jl', '60243', 0, 'JNE', '', 10000, 200, ?, 0, 10000, 0, ?, ?, ?, 'not_reduced', ?, ?)`,
          `ORD-${String(i).padStart(6, '0')}`, `sec-${i}`, `buyer${i}@example.com`, `Buyer ${i}`, phone, method, total, pay, ship, created, created,
        )
        if (count <= 200) {
          const pre = rand() < 0.25 ? 7 : null
          sql.exec(
            `INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, image, price, compare_at, cost, grams, qty, preorder_days)
             VALUES (?, 0, NULL, 'P-00001', 'Item', '', '[]', '', NULL, 10000, NULL, NULL, 200, ?, ?)`,
            i, 1 + (i % 3), pre,
          )
          if (rand() < 0.3) {
            sql.exec(
              `INSERT INTO shopkit_shipments (order_id, courier, resi, created_at, updated_at) VALUES (?, 'JNE', ?, ?, ?)`,
              i, `RESI${i}`, created, created,
            )
          }
        }
      }
    })
  }
}

describe('admin order list optimization (0.3.1 Part 1)', () => {
  it('matches the pre-0.3.1 reference query across 150 random filter/sort/page combinations', async () => {
    await bootstrapAdmin()
    await inMain((sql, storage) => {
      seedOrders(storage, 120, 2026)
      // Two label sets: one with a default status, one without.
      const s1 = saveLabelSet(storage, { name: 'Produksi', statuses: [{ id: null, name: 'Antri', color: 'gray' }, { id: null, name: 'Selesai', color: 'green' }], defaultIndex: 0 })
      const s2 = saveLabelSet(storage, { name: 'Prioritas', statuses: [{ id: null, name: 'Urgent', color: 'red' }, { id: null, name: 'Normal', color: 'blue' }], defaultIndex: null })
      if (!s1 || 'errors' in s1 || !s2 || 'errors' in s2) throw new Error('label set failed')
      const statusIds = [...s1.statuses, ...s2.statuses].map((s) => s.id)
      setOrderLabel(sql, 1, 'ORD-000005', s1.statuses[1]!.id)
      setOrderLabel(sql, 1, 'ORD-000010', s2.statuses[0]!.id)
      setOrderLabel(sql, 1, 'ORD-000015', s2.statuses[0]!.id)

      const rand = rng(999)
      const sorts = ['', '-created_at', 'created_at', '-total', 'total']
      const queries = ['', 'Buyer 1', 'ORD-00005', 'RESI10', '081210', 'nonexistent']
      const days = ['', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05', '2026-01-06']

      for (let i = 0; i < 150; i++) {
        const p = new URLSearchParams()
        const tab = ALL_TABS[Math.floor(rand() * ALL_TABS.length)]!
        if (tab) p.set('tab', tab)
        if (rand() < 0.2) p.append('payment', PAYMENT_VALUES[Math.floor(rand() * PAYMENT_VALUES.length)]!)
        if (rand() < 0.2) p.append('method', METHODS[Math.floor(rand() * METHODS.length)]!)
        const from = days[Math.floor(rand() * days.length)]!
        const to = days[Math.floor(rand() * days.length)]!
        if (from && rand() < 0.3) p.set('from', from)
        if (to && rand() < 0.3) p.set('to', to)
        if (rand() < 0.25) p.set('label', String(statusIds[Math.floor(rand() * statusIds.length)]!))
        if (rand() < 0.2) p.set('preorder', '1')
        const sort = sorts[Math.floor(rand() * sorts.length)]!
        if (sort) p.set('sort', sort)
        if (rand() < 0.25) p.set('q', queries[Math.floor(rand() * queries.length)]!)
        p.set('size', String([5, 10, 20][Math.floor(rand() * 3)]!))
        p.set('page', String(1 + Math.floor(rand() * 4)))
        const search = `?${p.toString()}`
        const ref = referenceListOrders(sql, search)
        const got = listOrders(sql, search)
        expect(got, `mismatch for ${search}`).toEqual(ref)
      }
    })
  })

  it('invalidates cached counts across every write door and catches a missing clear', async () => {
    const admin = (await bootstrapAdmin()).cookie
    const { order } = await readyStore(admin)

    // 1. Checkout creates an order
    const placed = await order()
    const afterCreate = await (await call('/api/admin/shopkit/orders?tab=unpaid', { cookie: admin })).json<ListPage<OrderSummary>>()
    expect(afterCreate.total).toBe(1)

    // 2. Payment confirmation moves unpaid -> paid & unshipped
    const payRes = await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid', sendEmail: false } })
    expect(payRes.status).toBe(200)
    expect((await (await call('/api/admin/shopkit/orders?tab=unpaid', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(0)
    expect((await (await call('/api/admin/shopkit/orders?tab=unshipped', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(1)

    // 3. Shipping moves unshipped -> shipped
    const shipRes = await call(`/api/admin/shopkit/orders/${placed.number}/shipping`, { method: 'POST', cookie: admin, body: { action: 'pack' } })
    expect(shipRes.status).toBe(200)
    expect((await (await call('/api/admin/shopkit/orders?tab=unshipped', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(0)
    expect((await (await call('/api/admin/shopkit/orders?tab=packed', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(1)

    // 4. Alarm expiry moves unpaid -> expired
    const placed2 = await order()
    expect((await (await call('/api/admin/shopkit/orders?tab=unpaid', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(1)
    await inMain((sql, storage) => {
      sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - 1000, placed2.number)
      expireDue(storage, Date.now())
    })
    expect((await (await call('/api/admin/shopkit/orders?tab=unpaid', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(0)
    expect((await (await call('/api/admin/shopkit/orders?tab=failed', { cookie: admin })).json<ListPage<OrderSummary>>()).total).toBe(1)

    // 5. Explicit proof that a missing invalidation leaves a stale count, and calling invalidateOrderListCache fixes it.
    const stale = await inMain((sql) => {
      const before = listOrders(sql, '?tab=packed').total
      sql.exec("UPDATE shopkit_orders SET shipping_status = 'delivered' WHERE number = ?", placed.number)
      const withoutClear = listOrders(sql, '?tab=packed').total
      invalidateOrderListCache(sql)
      const afterClear = listOrders(sql, '?tab=packed').total
      return { before, withoutClear, afterClear }
    })
    expect(stale.before).toBe(1)
    expect(stale.withoutClear).toBe(1) // proves the test catches a missing clear!
    expect(stale.afterClear).toBe(0)

    // 6. Backup restore into fresh DO always matches reference
    const fromRestore = await restored((sql) => ({
      got: listOrders(sql, '?tab=done'),
      ref: referenceListOrders(sql, '?tab=done'),
    }))
    expect(fromRestore.got).toEqual(fromRestore.ref)
  })

  it('measures cold and warm rows read at 5,000 orders (warm <= 500 for every tab, page 1 and 5)', async () => {
    const out = await inMain((sql, storage) => {
      seedOrders(storage, 5_000, 1234)
      const rows: { tab: string; page: number; old: number; cold: number; warm: number }[] = []
      for (const tab of ALL_TABS) {
        for (const page of [1, 5]) {
          const qs = `?${tab ? `tab=${tab}&` : ''}page=${page}&size=20`
          const old = measureRows(sql, () => referenceListOrders(sql, qs))
          invalidateOrderListCache(sql)
          const cold = measureRows(sql, () => listOrders(sql, qs))
          const warm = measureRows(sql, () => listOrders(sql, qs))
          rows.push({ tab: tab || '(all)', page, old, cold, warm })
        }
      }
      const searchRows = measureRows(sql, () => listOrders(sql, '?q=Buyer%2049&page=1&size=20'))
      return { rows, searchRows }
    })
    console.log('5K ROWS:', JSON.stringify(out.rows), 'search:', out.searchRows)
    for (const r of out.rows) {
      expect(r.warm, `5k warm ${r.tab} p${r.page} read ${r.warm}`).toBeLessThanOrEqual(500)
    }
  }, 60_000)

  it('measures cold and warm rows read at 50,000 orders (warm <= 500 for every tab, page 1 and 5)', async () => {
    const out = await inMain((sql, storage) => {
      seedOrders(storage, 50_000, 5678)
      const rows: { tab: string; page: number; cold: number; warm: number }[] = []
      for (const tab of ALL_TABS) {
        for (const page of [1, 5]) {
          const qs = `?${tab ? `tab=${tab}&` : ''}page=${page}&size=20`
          invalidateOrderListCache(sql)
          const cold = measureRows(sql, () => listOrders(sql, qs))
          const warm = measureRows(sql, () => listOrders(sql, qs))
          rows.push({ tab: tab || '(all)', page, cold, warm })
        }
      }
      const searchRows = measureRows(sql, () => listOrders(sql, '?q=Buyer%20499&page=1&size=20'))
      return { rows, searchRows }
    })
    console.log('50K ROWS:', JSON.stringify(out.rows), 'search:', out.searchRows)
    for (const r of out.rows) {
      expect(r.warm, `50k warm ${r.tab} p${r.page} read ${r.warm}`).toBeLessThanOrEqual(500)
    }
  }, 120_000)
})

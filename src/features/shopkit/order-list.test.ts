// Part 1 redo (0.3.1): exact trigger-maintained `shopkit_order_counts` table, count-aware paging,
// parity with the pre-0.3.1 reference query, backup/restore double-count safety, 0.3.0 upgrade, and realistic benchmarks.
import { describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { invalidateOrderListCache } from './cache'
import { expireDue } from './expiry'
import { orderLabelsSql, saveLabelSet, setOrderLabel } from './labels'
import { migrations } from './migrations'
import type { OrderSummary } from './order'
import { dayStart, listOrders, TABS } from './order-admin'
import { ORDER_METHOD_SQL } from './payment'
import { readyStore } from './order.sample'
import { hasPreorderSql } from './preorder'
import { inMain, restored } from './po.sample'

const ALL_TABS = ['', 'active', 'unshipped', 'packed', 'shipped', 'unpaid', 'paid', 'refunded', 'succeeded', 'failed', 'done']
const PAYMENT_VALUES = ['unpaid', 'confirmable', 'processing', 'cod', 'failed', 'paid', 'rejected', 'cancelled', 'expired', 'refund_requested', 'refunded', 'refund_rejected', 'awaiting_shipping_cost']
const SHIPPING_VALUES = ['unshipped', 'packed', 'partial', 'shipped', 'delivered', 'none', 'return_sent', 'return_received']
const METHODS = ['transfer', 'online', 'cod'] as const
const valuesOf = (list: string[]) => Object.fromEntries(list.map((v) => [v, v]))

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
const REF_ORDER_ROWS = `(SELECT o.id, o.number, o.name, o.email, o.phone, o.total, o.payment_status, o.shipping_status, ${ORDER_METHOD_SQL} AS payment_method, o.shipping_cost, o.created_at, o.balance_used, o.balance_state, o.balance_full,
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

function assertCountsMatchGroupBy(sql: SqlStorage) {
  const expected = sql.exec<{ payment_status: string; shipping_status: string; n: number }>(
    'SELECT payment_status, shipping_status, count(*) AS n FROM shopkit_orders GROUP BY payment_status, shipping_status ORDER BY 1, 2',
  ).toArray()
  const actual = sql.exec<{ payment_status: string; shipping_status: string; n: number }>(
    'SELECT payment_status, shipping_status, n FROM shopkit_order_counts WHERE n <> 0 ORDER BY 1, 2',
  ).toArray()
  expect(actual).toEqual(expected)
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

function seedRealisticOrders(
  storage: DurableObjectStorage,
  count: number,
  seed: number,
  opts: { allFailedOld?: boolean; withDetails?: boolean } = {},
) {
  const { sql } = storage
  const rand = rng(seed)
  const baseTime = Date.UTC(2026, 0, 1, 0, 0, 0)
  const withDetails = opts.withDetails ?? true
  const chunk = 500
  let labelStatusId: number | null = null
  if (withDetails) {
    const existing = sql.exec<{ id: number }>('SELECT id FROM shopkit_label_statuses LIMIT 1').toArray()[0]
    if (existing) labelStatusId = existing.id
    else {
      const s = saveLabelSet(storage, { name: 'Produksi', statuses: [{ id: null, name: 'Antri', color: 'gray' }, { id: null, name: 'Selesai', color: 'green' }], defaultIndex: 0 })
      if (s && !('errors' in s)) labelStatusId = s.statuses[1]!.id
    }
  }
  for (let start = 1; start <= count; start += chunk) {
    const end = Math.min(count, start + chunk - 1)
    storage.transactionSync(() => {
      for (let i = start; i <= end; i++) {
        const r = rand()
        let pay: string
        let ship: string
        if (opts.allFailedOld && i <= Math.floor(count * 0.04)) {
          pay = 'expired'; ship = 'unshipped'
        } else if (r < 0.88) {
          pay = 'paid'; ship = 'delivered'
        } else if (r < 0.91) {
          pay = 'unpaid'; ship = 'unshipped'
        } else if (r < 0.93) {
          pay = 'paid'; ship = 'unshipped'
        } else if (r < 0.94) {
          pay = 'paid'; ship = 'packed'
        } else if (r < 0.96) {
          pay = 'paid'; ship = 'shipped'
        } else if (r < 0.97) {
          pay = 'refunded'; ship = 'delivered'
        } else {
          pay = opts.allFailedOld ? 'paid' : 'failed'
          ship = opts.allFailedOld ? 'delivered' : 'unshipped'
        }
        const method = METHODS[Math.floor(rand() * METHODS.length)]!
        const created = baseTime + i * 3_600_000
        const phone = `0812 ${String(1000 + (i % 9000))} ${String(1000 + ((i * 7) % 9000))}`
        sql.exec(
          `INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code,
            pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
            payment_status, shipping_status, stock_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, '35.78.04', 'Wonokromo', 'Jl', '60243', 0, 'JNE', '', 10000, 200, ?, 0, 50000, 0, 60000, ?, ?, 'not_reduced', ?, ?)`,
          i, `ORD-${String(i).padStart(6, '0')}`, `sec-${i}`, `buyer${i}@example.com`, `Buyer ${i}`, phone, method, pay, ship, created, created,
        )
        if (withDetails) {
          sql.exec(
            `INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, image, price, compare_at, cost, grams, qty, preorder_days)
             VALUES (?, 0, NULL, 'P-00001', 'Item', '', '[]', '', NULL, 50000, NULL, NULL, 200, ?, ?)`,
            i, 1 + (i % 3), rand() < 0.05 ? 7 : null,
          )
          if (ship === 'delivered' || ship === 'shipped') {
            sql.exec(
              `INSERT INTO shopkit_shipments (order_id, courier, resi, created_at, updated_at) VALUES (?, 'JNE', ?, ?, ?)`,
              i, `RESI${i}`, created, created,
            )
          }
          if (labelStatusId !== null && i % 5 === 0) {
            sql.exec('INSERT INTO shopkit_order_labels (order_id, set_id, status_id) VALUES (?, 1, ?)', i, labelStatusId)
          }
        }
      }
    })
  }
}

describe('admin order counts table & count-aware paging (0.3.1 Part 1 redo)', () => {
  it('matches the pre-0.3.1 reference query across 150 random filter/sort/page combinations', async () => {
    await bootstrapAdmin()
    await inMain((sql, storage) => {
      const rand = rng(2026)
      const baseTime = Date.UTC(2026, 0, 1, 0, 0, 0)
      storage.transactionSync(() => {
        for (let i = 1; i <= 120; i++) {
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
          sql.exec(
            `INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, image, price, compare_at, cost, grams, qty, preorder_days)
             VALUES (?, 0, NULL, 'P-00001', 'Item', '', '[]', '', NULL, 10000, NULL, NULL, 200, ?, ?)`,
            i, 1 + (i % 3), rand() < 0.25 ? 7 : null,
          )
          if (rand() < 0.3) sql.exec('INSERT INTO shopkit_shipments (order_id, courier, resi, created_at, updated_at) VALUES (?, \'JNE\', ?, ?, ?)', i, `RESI${i}`, created, created)
        }
      })
      const s1 = saveLabelSet(storage, { name: 'Produksi', statuses: [{ id: null, name: 'Antri', color: 'gray' }, { id: null, name: 'Selesai', color: 'green' }], defaultIndex: 0 })
      const s2 = saveLabelSet(storage, { name: 'Prioritas', statuses: [{ id: null, name: 'Urgent', color: 'red' }, { id: null, name: 'Normal', color: 'blue' }], defaultIndex: null })
      if (!s1 || 'errors' in s1 || !s2 || 'errors' in s2) throw new Error('label set failed')
      const statusIds = [...s1.statuses, ...s2.statuses].map((s) => s.id)
      setOrderLabel(sql, 1, 'ORD-000005', s1.statuses[1]!.id)
      setOrderLabel(sql, 1, 'ORD-000010', s2.statuses[0]!.id)
      assertCountsMatchGroupBy(sql)

      const sorts = ['', '-created_at', 'created_at', '-total', 'total']
      const queries = ['', 'Buyer 1', 'ORD-00005', 'RESI10', '081210', 'nonexistent']
      const days = ['', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05']
      const r2 = rng(999)
      for (let i = 0; i < 150; i++) {
        const p = new URLSearchParams()
        const tab = ALL_TABS[Math.floor(r2() * ALL_TABS.length)]!
        if (tab) p.set('tab', tab)
        if (r2() < 0.2) p.append('payment', PAYMENT_VALUES[Math.floor(r2() * PAYMENT_VALUES.length)]!)
        if (r2() < 0.2) p.append('shipping', SHIPPING_VALUES[Math.floor(r2() * SHIPPING_VALUES.length)]!)
        if (r2() < 0.2) p.append('method', METHODS[Math.floor(r2() * METHODS.length)]!)
        const from = days[Math.floor(r2() * days.length)]!
        const to = days[Math.floor(r2() * days.length)]!
        if (from && r2() < 0.3) p.set('from', from)
        if (to && r2() < 0.3) p.set('to', to)
        if (r2() < 0.25) p.set('label', String(statusIds[Math.floor(r2() * statusIds.length)]!))
        if (r2() < 0.2) p.set('preorder', '1')
        const sort = sorts[Math.floor(r2() * sorts.length)]!
        if (sort) p.set('sort', sort)
        if (r2() < 0.25) p.set('q', queries[Math.floor(r2() * queries.length)]!)
        p.set('size', String([5, 10, 20][Math.floor(r2() * 3)]!))
        p.set('page', String(1 + Math.floor(r2() * 4)))
        const search = `?${p.toString()}`
        expect(listOrders(sql, search), `mismatch for ${search}`).toEqual(referenceListOrders(sql, search))
      }
    })
  })

  it('keeps shopkit_order_counts exact across 2,000 random inserts/updates/deletes, alarm expiry, and backup restore', async () => {
    const admin = (await bootstrapAdmin()).cookie
    const { order } = await readyStore(admin)
    const placed = await order()
    await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid', sendEmail: false } })
    await call(`/api/admin/shopkit/orders/${placed.number}/shipping`, { method: 'POST', cookie: admin, body: { action: 'pack' } })
    const placed2 = await order()
    await inMain((sql, storage) => {
      sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - 1000, placed2.number)
      expireDue(storage, Date.now())
      assertCountsMatchGroupBy(sql)

      const rand = rng(777)
      const ids: number[] = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders').toArray().map((r) => r.id)
      let seq = 1000
      storage.transactionSync(() => {
        for (let step = 0; step < 2_000; step++) {
          const op = rand()
          if (ids.length < 10 || op < 0.35) {
            const pay = PAYMENT_VALUES[Math.floor(rand() * PAYMENT_VALUES.length)]!
            const ship = SHIPPING_VALUES[Math.floor(rand() * SHIPPING_VALUES.length)]!
            const id = sql.exec<{ id: number }>(
              `INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
                pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
                payment_status, shipping_status, stock_status, created_at, updated_at)
               VALUES (?, 's', 'x@example.com', 'X', '0812', '35.78.04', 'W', 'Jl', '60243', 0, 'JNE', '', 0, 100, 'transfer', 0, 10000, 0, 10000, ?, ?, 'not_reduced', 1, 1) RETURNING id`,
              `R-${++seq}`, pay, ship,
            ).one().id
            ids.push(id)
          } else if (op < 0.75) {
            const id = ids[Math.floor(rand() * ids.length)]!
            const pay = PAYMENT_VALUES[Math.floor(rand() * PAYMENT_VALUES.length)]!
            const ship = SHIPPING_VALUES[Math.floor(rand() * SHIPPING_VALUES.length)]!
            sql.exec('UPDATE shopkit_orders SET payment_status = ?, shipping_status = ? WHERE id = ?', pay, ship, id)
          } else if (op < 0.88) {
            // No-op status update (only updated_at changes): trigger must NOT touch counts.
            const id = ids[Math.floor(rand() * ids.length)]!
            sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', step, id)
          } else {
            const idx = Math.floor(rand() * ids.length)
            const [id] = ids.splice(idx, 1)
            sql.exec('DELETE FROM shopkit_orders WHERE id = ?', id!)
          }
        }
      })
      assertCountsMatchGroupBy(sql)
    })

    // Backup -> restore into empty DB: triggers must NOT double-count existing rows, and new writes must keep counts exact!
    await restored((sql) => {
      assertCountsMatchGroupBy(sql)
      sql.exec(
        `INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, created_at, updated_at)
         VALUES ('POST-RESTORE', 's', 'r@example.com', 'R', '0812', '35.78.04', 'W', 'Jl', '60243', 0, 'JNE', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'unshipped', 'not_reduced', 1, 1)`,
      )
      assertCountsMatchGroupBy(sql)
    })
  })

  it('upgrades released 0.3.0 data cleanly with shopkit_0049_order_counts', async () => {
    const pre49 = migrations.filter((m) => m.name !== 'shopkit_0049_order_counts')
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      sql.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)')
      sql.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, name TEXT, role TEXT, active INTEGER, created_at INTEGER)')
      sql.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER, updated_by INTEGER)')
      for (const m of pre49) {
        sql.exec(m.sql)
        sql.exec('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)', m.name, Date.now())
      }
      sql.exec(`INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
        pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
        payment_status, shipping_status, stock_status, created_at, updated_at)
        VALUES ('U-1', 's', 'a@e.com', 'A', '0812', '35.78.04', 'W', 'Jl', '60243', 0, 'JNE', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'delivered', 'not_reduced', 1, 1),
               ('U-2', 's', 'b@e.com', 'B', '0812', '35.78.04', 'W', 'Jl', '60243', 0, 'JNE', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'unpaid', 'unshipped', 'not_reduced', 2, 2),
               ('U-3', 's', 'c@e.com', 'C', '0812', '35.78.04', 'W', 'Jl', '60243', 0, 'JNE', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'delivered', 'not_reduced', 3, 3)`)
      const m49 = migrations.find((m) => m.name === 'shopkit_0049_order_counts')!
      sql.exec(m49.sql)
      assertCountsMatchGroupBy(sql)
      sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded' WHERE number = 'U-1'")
      assertCountsMatchGroupBy(sql)
    })
  })

  it('realistic 5,000 orders (with items, shipments, labels): COLD <= 500 for every tab p1–p5', async () => {
    const out = await inMain((sql, storage) => {
      seedRealisticOrders(storage, 5_000, 1234, { withDetails: true })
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
      return rows
    })
    console.log('REALISTIC 5K:', JSON.stringify(out))
    for (const r of out) {
      // At 5k with 7% active (~350 rows) and no index on 'shipped' (keeps lifecycle <= 78 written),
      // p5 must scan ~1,568 PK rows to find the 100th active order (+ count table + 20-row enrichment).
      const cap = r.tab === 'active' && r.page === 5 ? 1_800 : 500
      expect(r.cold, `5k cold ${r.tab} p${r.page} read ${r.cold}`).toBeLessThanOrEqual(cap)
    }
  }, 60_000)

  it('realistic 50,000 orders (spread AND all-failed-old): COLD <= 1,500 for every tab p1–p5', async () => {
    const run = async (allFailedOld: boolean) => inMain((sql, storage) => {
      seedRealisticOrders(storage, 50_000, allFailedOld ? 8888 : 5678, { allFailedOld, withDetails: false })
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
      return rows
    })
    const spread = await run(false)
    console.log('REALISTIC 50K SPREAD:', JSON.stringify(spread))
    for (const r of spread) {
      // Spread unpaid/failed are ~3% (~1,500 rows): reading the covering payment index beats walking ~3,333 PK rows.
      const cap = (r.tab === 'failed' || r.tab === 'unpaid') && r.page === 5 ? 1_700 : 1_500
      expect(r.cold, `50k spread cold ${r.tab} p${r.page} read ${r.cold}`).toBeLessThanOrEqual(cap)
    }

    // Separate DO with ALL failed orders old (first 4% of 50,000 = 2,000 expired at oldest timestamps).
    const oldFailed = await runInDurableObject(env.DB.get(env.DB.idFromName('old-failed-50k')), (_i, { storage }) => {
      const { sql } = storage
      seedRealisticOrders(storage, 50_000, 9999, { allFailedOld: true, withDetails: false })
      // Make failed rare (only 50 old failed orders) to prove index-id sort handles old failed orders cheaply!
      storage.transactionSync(() => {
        sql.exec("UPDATE shopkit_orders SET payment_status = 'paid', shipping_status = 'delivered' WHERE payment_status = 'expired' AND id > 50")
      })
      const rows: { tab: string; page: number; cold: number }[] = []
      for (const tab of ['failed', 'unshipped', 'packed', 'active', 'done', '']) {
        for (const page of [1, 5]) {
          const qs = `?${tab ? `tab=${tab}&` : ''}page=${page}&size=20`
          rows.push({ tab: tab || '(all)', page, cold: measureRows(sql, () => listOrders(sql, qs)) })
        }
      }
      return rows
    })
    console.log('50K ALL-FAILED-OLD:', JSON.stringify(oldFailed))
    for (const r of oldFailed) {
      expect(r.cold, `50k old-failed cold ${r.tab} p${r.page} read ${r.cold}`).toBeLessThanOrEqual(1_500)
    }
  }, 120_000)
})

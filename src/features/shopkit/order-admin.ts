// Orders for staff (Durable Object only): the list with Berdu's tabs, the detail page, and staff notes. Payment and
// shipping actions join here step by step (PLAN.md, Phase 5).
import { deliverDigital, markDigitalItems } from './digital'
import { getOrderAffiliateView } from './affiliates'
import { isAddress } from '@/features/mail/contract'
import { hasPreorderSql, markPreorderItems, orderPreorder } from './preorder'
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { FieldErrors } from './contract'
import { rupiah } from './format'
import { moveOrderStock, takeUniqueCode } from './orders'
import { onlineReady } from './duitku'
import { reclaimBalanceRefund, reclaimOrderBalance, returnBalanceRefund, returnOrderBalance } from './balance'
import { applyUniqueCode, dueOf, effectivePaymentMethod, ONLINE_MIN, ORDER_METHOD_SQL, PAYMENT_METHOD_LABELS, refundableTotalOf, splitRefund, type PaymentMethod, type UniqueCodeMode } from './payment'
import { canSendPayment, PAID_ACTIVE_SQL, SHIPPABLE_PAYMENT_SQL, STAFF_NOTE_MAX, type AdminOrder, type AdminOrderItem, type OrderEvent, type OrderSummary, type PaymentAction, type PaymentReportView, type PaymentStatus, type OrderEdit, type OrderEditItem, type PrintKind, type ReturnView, type ShipmentView, type ShippingAction } from './order'
import { general } from './general'
import { memberRules, validCombo } from './cart-pricing'
import { buyerPrice, comboLabel, matches, priceFor, weightFor } from './pricing'
import { getProduct, preorderOf } from './products'
import { withTracking } from './couriers'
import { lineGrams } from './shipping'
import { listBankAccounts } from './payments'
import { poHasRoom, poOfOrder } from './po-list'
import { refreshPoResults } from './po-results'
import { settleOrder } from './settle'
import { amountOf } from './ledger'
import { isPeriodUsable, periodOf } from './points'
import type { RefundPreview, RefundPreviewInput } from './points-contract'
import { dayIn } from './report'
import { netOf } from './turnover'
import { queueOrderMail, type Notify } from './notifications'
import { orderListCountCacheOf, setBounded } from './cache'
import { hasLabelSql, orderLabels, orderLabelsSql } from './labels'

const FAILED = `('failed', 'rejected', 'cancelled', 'expired')`
const DONE = `(shipping_status = 'delivered' OR (payment_status IN ${PAID_ACTIVE_SQL} AND shipping_status = 'none'))`

/**
 * Berdu's list tabs. Belum Dikirim is what can be shipped now: paid or Bayar di Tempat, not yet sent. Aktif is every
 * order still in play: not failed or refunded, and not finished.
 */
export const TABS: Record<string, string> = {
  active: `payment_status NOT IN ${FAILED} AND payment_status <> 'refunded' AND NOT ${DONE}`,
  unshipped: `shipping_status = 'unshipped' AND payment_status IN ${SHIPPABLE_PAYMENT_SQL}`,
  packed: `shipping_status = 'packed'`,
  shipped: `shipping_status IN ('partial', 'shipped', 'delivered')`,
  unpaid: `payment_status IN ('unpaid', 'confirmable', 'awaiting_shipping_cost')`,
  paid: `payment_status = 'paid'`,
  refunded: `payment_status = 'refunded'`,
  succeeded: `payment_status IN ${PAID_ACTIVE_SQL} AND shipping_status IN ('shipped', 'delivered', 'none')`,
  failed: `payment_status IN ${FAILED}`,
  done: DONE,
}

const PAYMENT_VALUES = ['unpaid', 'confirmable', 'processing', 'cod', 'failed', 'paid', 'rejected', 'cancelled', 'expired', 'refund_requested', 'refunded', 'refund_rejected', 'awaiting_shipping_cost']
const SHIPPING_VALUES = ['unshipped', 'packed', 'partial', 'shipped', 'delivered', 'none', 'return_sent', 'return_received']
const valuesOf = (list: string[]) => Object.fromEntries(list.map((v) => [v, v]))

const ORDER_LIST: ListSpec = {
  search: 'haystack',
  sort: { created_at: 'id', total: 'total' },
  defaultSort: '-created_at',
  facets: {
    payment: { column: 'payment_status', values: valuesOf(PAYMENT_VALUES) },
    shipping: { column: 'shipping_status', values: valuesOf(SHIPPING_VALUES) },
    method: { column: 'payment_method', values: { transfer: 'transfer', online: 'online', cod: 'cod', balance: 'balance' } },
  },
}

// The phone is searchable as written and as bare digits; resi numbers too.
const ORDER_ROWS = `(SELECT o.id, o.number, o.name, o.email, o.phone, o.total, o.payment_status, o.shipping_status, ${ORDER_METHOD_SQL} AS payment_method, o.shipping_cost, o.created_at, o.balance_used, o.balance_state, o.balance_full,
  (SELECT coalesce(sum(qty), 0) FROM shopkit_order_items i WHERE i.order_id = o.id) AS item_count, ${orderLabelsSql('o.id')} AS labels, ${hasPreorderSql('o.id')} AS preorder,
  o.number || ' ' || o.name || ' ' || o.email || ' ' || o.phone || ' ' || replace(replace(replace(o.phone, ' ', ''), '-', ''), '+', '')
    || ' ' || coalesce((SELECT group_concat(resi, ' ') FROM shopkit_shipments s WHERE s.order_id = o.id), '') AS haystack
  FROM shopkit_orders o)`

/** Midnight at the start of `date` (YYYY-MM-DD) in the store's time zone. Indonesian zones keep one offset all year. */
export function dayStart(date: string, timeZone: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const utc = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(utc)) return null
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(utc))
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const offset = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute')) - utc
  return utc - offset
}

type OrderBaseRow = Omit<OrderSummary, 'item_count' | 'labels' | 'preorder'> & { id: number }

const ORDER_BASE_COLS = `o.id, o.number, o.name, o.email, o.phone, o.total, o.payment_status, o.shipping_status, ${ORDER_METHOD_SQL} AS payment_method, o.shipping_cost, o.created_at, o.balance_used, o.balance_state, o.balance_full`

const FAILED_PAY = new Set(['failed', 'rejected', 'cancelled', 'expired'])
const PAID_ACTIVE_PAY = new Set(['paid', 'refund_rejected'])
const SHIPPABLE_PAY = new Set(['paid', 'cod', 'refund_rejected'])
const isDonePair = (p: string, s: string) => s === 'delivered' || (PAID_ACTIVE_PAY.has(p) && s === 'none')

function matchesOrderTab(tab: string, p: string, s: string): boolean {
  switch (tab) {
    case 'active': return !FAILED_PAY.has(p) && p !== 'refunded' && !isDonePair(p, s)
    case 'unshipped': return s === 'unshipped' && SHIPPABLE_PAY.has(p)
    case 'packed': return s === 'packed'
    case 'shipped': return s === 'partial' || s === 'shipped' || s === 'delivered'
    case 'unpaid': return p === 'unpaid' || p === 'confirmable' || p === 'awaiting_shipping_cost'
    case 'paid': return p === 'paid'
    case 'refunded': return p === 'refunded'
    case 'succeeded': return PAID_ACTIVE_PAY.has(p) && (s === 'shipped' || s === 'delivered' || s === 'none')
    case 'failed': return FAILED_PAY.has(p)
    case 'done': return isDonePair(p, s)
    default: return true
  }
}

const PURE_PAYMENT_TAB: Record<string, readonly string[]> = {
  unpaid: ['unpaid', 'confirmable', 'awaiting_shipping_cost'],
  paid: ['paid'],
  refunded: ['refunded'],
  failed: ['failed', 'rejected', 'cancelled', 'expired'],
}

/** Max matching rows for switching from PK walk to index-id sort (handles rare old rows like failed/refunded). */
const RARE_COUNT_LIMIT = 1_000

/** Daftar Order: `?tab=` (ORDER_TABS), `q`, facets, and `from`/`to` days (inclusive) in the store's time zone. */
export function listOrders(sql: SqlStorage, search: string): ListPage<OrderSummary> {
  const params = new URLSearchParams(search)
  const state = parseListQuery(params, ORDER_LIST)
  const tabKey = params.get('tab') ?? ''
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const tab = TABS[tabKey]
  if (tab) where.push(`(${tab})`)
  const zone = getSetting(sql, 'shopkit.timezone')
  const from = dayStart(params.get('from') ?? '', zone)
  if (from !== null) { where.push('(created_at >= ?)'); values.push(from) }
  const to = dayStart(params.get('to') ?? '', zone)
  if (to !== null) { where.push('(created_at < ?)'); values.push(to + 86_400_000) }
  const label = params.get('label') ?? ''
  const labelId = /^[1-9]\d{0,9}$/.test(label) ? Number(label) : null
  const onlyPreorder = params.get('preorder') === '1'

  // Search (`q`) uses haystack with resi; every other view pages directly on `shopkit_orders`.
  if (state.q) {
    const qWhere = [...where]
    const qValues = [...values]
    if (labelId !== null) { qWhere.push('(EXISTS (SELECT 1 FROM json_each(labels) WHERE value = ?))'); qValues.push(labelId) }
    if (onlyPreorder) qWhere.push('(preorder = 1)')
    const base = qWhere.length ? { where: qWhere.join(' AND '), params: qValues } : undefined
    const page = listPage<Omit<OrderSummary, 'labels' | 'preorder'> & { haystack?: string; labels: string; preorder: number }>(
      sql, ORDER_ROWS, '*', ORDER_LIST, state, base,
    )
    return {
      total: page.total,
      items: page.items.map(({ haystack: _, labels, preorder, ...row }) => ({
        ...row,
        preorder: !!preorder,
        labels: (JSON.parse(labels) as (number | null)[]).filter((id): id is number => id !== null),
      })),
    }
  }

  if (labelId !== null) { where.push(`(${hasLabelSql('o.id')})`); values.push(labelId) }
  if (onlyPreorder) where.push(`(${hasPreorderSql('o.id')})`)

  const chosenFacets: Record<string, (string | number)[]> = {}
  for (const [id, facet] of Object.entries(ORDER_LIST.facets)) {
    const chosen = (state.filters[id] ?? []).filter((value) => Object.hasOwn(facet.values, value)).map((value) => facet.values[value]!)
    chosenFacets[id] = chosen
    if (chosen.length) {
      const col = id === 'method' ? ORDER_METHOD_SQL : facet.column
      where.push(`(${col} IN (${chosen.map(() => '?').join(', ')}))`)
      values.push(...chosen)
    }
  }
  const chosenPayment = (chosenFacets.payment ?? []) as string[]
  const chosenShipping = (chosenFacets.shipping ?? []) as string[]
  const chosenMethod = (chosenFacets.method ?? []) as string[]
  const useCounts = from === null && to === null && labelId === null && !onlyPreorder && !chosenMethod.length

  const key = state.sort.replace(/^-/, '')
  const [sortKey, descending] = Object.hasOwn(ORDER_LIST.sort, key)
    ? [key, state.sort.startsWith('-')]
    : [ORDER_LIST.defaultSort.replace(/^-/, ''), ORDER_LIST.defaultSort.startsWith('-')]
  const direction = descending ? 'DESC' : 'ASC'
  const sortExpr = ORDER_LIST.sort[sortKey]!
  const offset = (state.page - 1) * state.size
  const filter = where.length ? ` WHERE ${where.join(' AND ')}` : ''

  let total = 0
  let totalAll = 0
  let countRows: { payment_status: string; shipping_status: string; n: number }[] = []
  if (useCounts) {
    countRows = sql.exec<{ payment_status: string; shipping_status: string; n: number }>(
      'SELECT payment_status, shipping_status, n FROM shopkit_order_counts',
    ).toArray()
    for (const r of countRows) {
      if (r.n <= 0) continue
      totalAll += r.n
      if (!matchesOrderTab(tabKey, r.payment_status, r.shipping_status)) continue
      if (chosenPayment.length && !chosenPayment.includes(r.payment_status)) continue
      if (chosenShipping.length && !chosenShipping.includes(r.shipping_status)) continue
      total += r.n
    }
  } else {
    const cacheKey = JSON.stringify([filter, values])
    const countCache = orderListCountCacheOf(sql)
    const cached = countCache.get(cacheKey)
    if (cached !== undefined) {
      total = cached
    } else {
      total = sql.exec<{ total: number }>(`SELECT count(*) AS total FROM shopkit_orders o${filter}`, ...values).one().total
      setBounded(countCache, cacheKey, total)
    }
  }

  if (total === 0) return { total: 0, items: [] }

  const fetchByIds = (pageIds: number[]) => {
    if (!pageIds.length) return [] as OrderBaseRow[]
    const ph = pageIds.map(() => '?').join(', ')
    return sql.exec<OrderBaseRow>(
      `SELECT ${ORDER_BASE_COLS} FROM shopkit_orders o WHERE o.id IN (${ph}) ORDER BY o.id ${direction}`,
      ...pageIds,
    ).toArray()
  }
  const sliceIds = (ids: number[]) => {
    ids.sort((a, b) => (descending ? b - a : a - b))
    return ids.slice(offset, offset + state.size)
  }

  // Cost estimate for walking `shopkit_orders` by PK (`id`) until `offset + size` matches are found.
  const estWalk = (offset + state.size) * (totalAll / Math.max(1, total))
  const useRareIndex = total <= RARE_COUNT_LIMIT && total < estWalk

  const payTotals = new Map<string, number>()
  for (const r of countRows) {
    if (r.n <= 0) continue
    payTotals.set(r.payment_status, (payTotals.get(r.payment_status) ?? 0) + r.n)
  }
  const rareShipSet = new Set(['packed', 'partial', 'return_sent', 'return_received'])
  const unshippedActiveCount = countRows
    .filter((r) => r.n > 0 && r.shipping_status === 'unshipped' && matchesOrderTab('active', r.payment_status, r.shipping_status))
    .reduce((sum, r) => sum + r.n, 0)
  const rareShipActiveCount = countRows
    .filter((r) => r.n > 0 && rareShipSet.has(r.shipping_status) && matchesOrderTab('active', r.payment_status, r.shipping_status))
    .reduce((sum, r) => sum + r.n, 0)
  const otherActivePays = [...new Set(
    countRows
      .filter((r) => r.n > 0 && r.shipping_status !== 'unshipped' && !rareShipSet.has(r.shipping_status) && matchesOrderTab('active', r.payment_status, r.shipping_status))
      .map((r) => r.payment_status),
  )]
  const otherActiveScanCount = otherActivePays.reduce((sum, p) => sum + (payTotals.get(p) ?? 0), 0)
  const activeIndexCost = unshippedActiveCount + rareShipActiveCount * 2 + otherActiveScanCount * 2
  const canUseActiveIndex = otherActiveScanCount <= RARE_COUNT_LIMIT && activeIndexCost < estWalk

  let rows: OrderBaseRow[]
  const noFacets = !chosenPayment.length && !chosenShipping.length
  const purePay = PURE_PAYMENT_TAB[tabKey]
  if (useCounts && sortKey === 'created_at' && tabKey === 'packed' && noFacets) {
    // Uses partial index `shopkit_orders_rare_ship` (0 writes on normal delivered orders).
    const rareIds = sql.exec<{ id: number }>(
      `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_rare_ship WHERE shipping_status = 'packed' AND shipping_status IN ('packed', 'partial', 'return_sent', 'return_received') ORDER BY id ${direction} LIMIT ? OFFSET ?`,
      state.size, offset,
    ).toArray().map((r) => r.id)
    rows = fetchByIds(rareIds)
  } else if (useCounts && sortKey === 'created_at' && tabKey === 'unshipped' && noFacets && total <= 2_500 && total < estWalk) {
    // Uses partial covering index `shopkit_orders_unshipped` (0048) even when unshipped orders are old.
    const ph = ['paid', 'cod', 'refund_rejected'].map(() => '?').join(', ')
    const ids = sql.exec<{ id: number }>(
      `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_unshipped WHERE shipping_status = 'unshipped' AND payment_status IN (${ph})`,
      'paid', 'cod', 'refund_rejected',
    ).toArray().map((r) => r.id)
    rows = fetchByIds(sliceIds(ids))
  } else if (useCounts && sortKey === 'created_at' && total <= 2_500 && total < estWalk && ((purePay && noFacets) || (!tab && chosenPayment.length > 0 && !chosenShipping.length))) {
    // Few matches on a payment_status filter (even if all are old): seek existing `shopkit_orders_payment` covering index.
    const list = purePay ?? chosenPayment
    const ph = list.map(() => '?').join(', ')
    const ids = sql.exec<{ id: number }>(
      `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_payment WHERE payment_status IN (${ph})`,
      ...list,
    ).toArray().map((r) => r.id)
    rows = fetchByIds(sliceIds(ids))
  } else if (useCounts && sortKey === 'created_at' && tabKey === 'active' && noFacets && useRareIndex && canUseActiveIndex) {
    // Rare active orders: read only the index segments `shopkit_order_counts` shows are non-empty and cheap.
    const hasUnshippedActive = unshippedActiveCount > 0
    const hasRareActive = rareShipActiveCount > 0
    const merged = new Set<number>()
    if (hasUnshippedActive) {
      for (const r of sql.exec<{ id: number }>(
        `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_unshipped WHERE shipping_status = 'unshipped' AND payment_status NOT IN ('failed', 'rejected', 'cancelled', 'expired', 'refunded')`,
      ).toArray()) merged.add(r.id)
    }
    if (hasRareActive) {
      for (const r of sql.exec<{ id: number }>(
        `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_rare_ship WHERE shipping_status IN ('packed', 'partial', 'return_sent', 'return_received') AND payment_status NOT IN ('failed', 'rejected', 'cancelled', 'expired', 'refunded')`,
      ).toArray()) merged.add(r.id)
    }
    if (otherActivePays.length) {
      const ph = otherActivePays.map(() => '?').join(', ')
      const restIds = sql.exec<{ id: number }>(
        `SELECT id FROM shopkit_orders INDEXED BY shopkit_orders_payment WHERE payment_status IN (${ph})`,
        ...otherActivePays,
      ).toArray().map((r) => r.id)
      for (let i = 0; i < restIds.length; i += 90) {
        const batch = restIds.slice(i, i + 90)
        const rph = batch.map(() => '?').join(', ')
        for (const r of sql.exec<{ id: number }>(
          `SELECT id FROM shopkit_orders WHERE id IN (${rph}) AND shipping_status <> 'delivered' AND NOT (payment_status IN ${PAID_ACTIVE_SQL} AND shipping_status = 'none')`,
          ...batch,
        ).toArray()) merged.add(r.id)
      }
    }
    rows = fetchByIds(sliceIds([...merged]))
  } else if (useCounts && sortKey === 'created_at') {
    // Walk `shopkit_orders` by PRIMARY KEY (`id`), stopping as soon as the page is full.
    // `NOT INDEXED` prevents SQLite from picking `shopkit_orders_payment` (unordered by `id`), which would temp-sort all rows.
    // Rewrite `tabKey === 'active'` with `<>` / `=` instead of `NOT IN` so Cloudflare SQLite charges 1 rowRead per scanned row instead of 2.
    if (tabKey === 'active' && noFacets) {
      const pageIds = sql.exec<{ id: number }>(
        `SELECT o.id FROM shopkit_orders o NOT INDEXED
         WHERE o.payment_status <> 'failed' AND o.payment_status <> 'rejected'
           AND o.payment_status <> 'cancelled' AND o.payment_status <> 'expired'
           AND o.payment_status <> 'refunded' AND o.shipping_status <> 'delivered'
           AND NOT ((o.payment_status = 'paid' OR o.payment_status = 'refund_rejected') AND o.shipping_status = 'none')
         ORDER BY o.id ${direction} LIMIT ? OFFSET ?`,
        state.size, offset,
      ).toArray().map((r) => r.id)
      rows = fetchByIds(pageIds)
    } else {
      rows = sql.exec<OrderBaseRow>(
        `SELECT ${ORDER_BASE_COLS} FROM shopkit_orders o NOT INDEXED${filter} ORDER BY o.id ${direction} LIMIT ? OFFSET ?`,
        ...values, state.size, offset,
      ).toArray()
    }
  } else {
    rows = sql.exec<OrderBaseRow>(
      `SELECT ${ORDER_BASE_COLS} FROM shopkit_orders o${filter} ORDER BY ${sortExpr} ${direction}, o.id ${direction} LIMIT ? OFFSET ?`,
      ...values, state.size, offset,
    ).toArray()
  }
  if (!rows.length) return { total, items: [] }

  // Enrich only the rows returned on this page without re-reading `shopkit_orders`.
  const ids = rows.map((r) => r.id)
  const placeholders = ids.map(() => '?').join(', ')
  const itemStats = new Map(
    sql.exec<{ order_id: number; item_count: number; preorder: number }>(
      `SELECT order_id, coalesce(sum(qty), 0) AS item_count,
         max(CASE WHEN preorder_days IS NOT NULL OR preorder_date IS NOT NULL THEN 1 ELSE 0 END) AS preorder
       FROM shopkit_order_items WHERE order_id IN (${placeholders}) GROUP BY order_id`,
      ...ids,
    ).toArray().map((e) => [e.order_id, e]),
  )
  const labelSets = sql.exec<{ id: number; default_id: number | null }>(
    `SELECT ls.id, d.id AS default_id FROM shopkit_label_sets ls
     LEFT JOIN shopkit_label_statuses d ON d.set_id = ls.id AND d.is_default = 1`,
  ).toArray()
  const labelChoices = new Map<number, Map<number, number>>()
  if (labelSets.length) {
    for (const link of sql.exec<{ order_id: number; set_id: number; status_id: number }>(
      `SELECT order_id, set_id, status_id FROM shopkit_order_labels WHERE order_id IN (${placeholders})`,
      ...ids,
    ).toArray()) {
      let map = labelChoices.get(link.order_id)
      if (!map) labelChoices.set(link.order_id, map = new Map())
      map.set(link.set_id, link.status_id)
    }
  }
  return {
    total,
    items: rows.map((row) => {
      const stat = itemStats.get(row.id)
      const chosen = labelChoices.get(row.id)
      const labels = labelSets
        .map((ls) => chosen?.get(ls.id) ?? ls.default_id)
        .filter((x): x is number => x !== null)
      return { ...row, item_count: stat?.item_count ?? 0, preorder: !!stat?.preorder, labels }
    }),
  }
}

export type AdminRow = {
  id: number; number: string; secret: string; email: string; name: string; phone: string; dropship_name: string | null; dropship_phone: string | null
  district: string; region_label: string; address: string; postal_code: string; note: string; newsletter: number; pickup: number; shipping_name: string; shipping_estimate: string
  shipping_cost: number | null; grams: number; payment_method: PaymentMethod; unique_code: number; subtotal: number; discount: number; total: number | null
  balance_used: number; balance_state: 'none' | 'held' | 'returned'; balance_full: number; customer_id: number | null
  payment_status: AdminOrder['paymentStatus']; shipping_status: AdminOrder['shippingStatus']; stock_status: AdminOrder['stockStatus']; staff_note: string
  refund_reason: string | null; refund_amount: number | null; refund_note: string | null; refund_balance: number; refund_money: number; expires_at: number | null; paid_at: number | null; created_at: number; digital_sent_at: number | null
  printed_invoice: number | null; printed_slip: number | null; printed_thermal: number | null
}

type Row = AdminRow

/** The detail page's order. Null for an unknown number. */
export function getAdminOrder(sql: SqlStorage, number: string): AdminOrder | null {
  const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  const shipments = listShipments(sql, row.id)
  const shippedQty = shippedByPosition(shipments)
  const items = sql.exec<{ position: number; product_code: string | null; name: string; variant: string; sku: string; image: string | null; qty: number; price: number; compare_at: number | null; cost: number | null; grams: number; bundle_name: string | null; preorder_days: number | null; preorder_date: string | null; po_entry_id: number | null; refund_amount: number | null; refund_note: string | null; refund_balance: number; refund_money: number }>(
    `SELECT i.position, p.code AS product_code, i.name, i.variant, i.sku, i.image, i.qty, i.price, i.compare_at, i.cost, i.grams, i.bundle_name, i.preorder_days, i.preorder_date, i.po_entry_id, i.refund_amount, i.refund_note, i.refund_balance, i.refund_money
     FROM shopkit_order_items i LEFT JOIN shopkit_products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.position`, row.id).toArray()
    .map((i): AdminOrderItem => ({ position: i.position, shipped: shippedQty.get(i.position) ?? 0, productCode: i.product_code, name: i.name, variant: i.variant, sku: i.sku, image: i.image, qty: i.qty, price: i.price, compareAt: i.compare_at, cost: i.cost, grams: i.grams, subtotal: i.price * i.qty, bundle: i.bundle_name, preorder: preorderOf(i),
      po: i.po_entry_id !== null, refund: i.refund_amount === null ? null : { amount: i.refund_amount, note: i.refund_note ?? '', balance: i.refund_balance, money: i.refund_balance > 0 || i.refund_money > 0 ? i.refund_money : i.refund_amount } }))
  // A product refunded on its own earned nothing, and its share of the discount went with it.
  const kept = items.filter((i) => !i.refund), costed = kept.filter((i) => i.cost !== null)
  const gone = items.reduce((sum, i) => sum + (i.refund ? i.subtotal : 0), 0)
  const shippingOff = gone ? sql.exec<{ off: number }>('SELECT coalesce(sum(amount), 0) AS off FROM shopkit_order_discounts WHERE order_id = ? AND shipping = 1', row.id).one().off : 0
  const discount = gone && row.subtotal ? row.discount - Math.round((row.discount - shippingOff) * gone / row.subtotal) : row.discount
  const payments = sql.exec<PaymentReportView & { at: number }>(`SELECT transfer_date AS transferDate, to_bank AS toBank, to_name AS toName, to_number AS toNumber,
    from_bank AS fromBank, from_name AS fromName, amount, proof, status, created_at AS at FROM shopkit_order_payments WHERE order_id = ? ORDER BY created_at DESC, id DESC`, row.id).toArray()
  const events = sql.exec<OrderEvent>(`SELECT e.type, e.detail, u.username AS actor, e.at FROM shopkit_order_events e LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.order_id = ? ORDER BY e.at, e.id`, row.id).toArray()
  const affiliate = getOrderAffiliateView(sql, row.id)
  return {
    po: poOfOrder(sql, row.id),
    number: row.number, invoiceUrl: `/invoice/${encodeURIComponent(row.number)}?s=${row.secret}`, createdAt: row.created_at, expiresAt: row.expires_at, paidAt: row.paid_at,
    paymentStatus: row.payment_status, shippingStatus: row.shipping_status, stockStatus: row.stock_status, paymentMethod: effectivePaymentMethod(row.payment_method, row.balance_full),
    balanceUsed: row.balance_used, balanceState: row.balance_state, balanceFull: !!row.balance_full, amountDue: dueOf(row.total, row.balance_used),
    buyer: { name: row.name, email: row.email, phone: row.phone, newsletter: !!row.newsletter },
    customer: sql.exec<{ code: string; name: string; type: 'login' | 'guest' | 'manual' }>(`SELECT c.code, trim(c.first_name || ' ' || c.last_name) AS name, c.type
      FROM shopkit_customers c JOIN shopkit_orders o ON o.customer_id = c.id WHERE o.id = ?`, row.id).toArray()[0] ?? null,
    dropshipper: row.dropship_name ? { name: row.dropship_name, phone: row.dropship_phone ?? '' } : null,
    // Null when nothing is delivered to the buyer: Ambil di Toko, or an all-digital order.
    address: row.pickup || !row.district ? null : { district: row.district, line: row.address, region: row.region_label, postalCode: row.postal_code },
    shipping: { name: row.shipping_name, estimate: row.shipping_estimate, cost: row.shipping_cost, grams: row.grams, pickup: !!row.pickup },
    note: row.note, staffNote: row.staff_note, refundReason: row.refund_reason,
    refund: row.refund_amount !== null || row.refund_note !== null
      ? { amount: row.refund_amount, note: row.refund_note ?? '', balance: row.refund_balance, money: row.refund_amount === null ? 0 : (row.refund_balance > 0 || row.refund_money > 0 ? row.refund_money : row.refund_amount) }
      : null,
    items, subtotal: row.subtotal, discount: row.discount, uniqueCode: row.unique_code, total: row.total,
    discounts: sql.exec<{ name: string; code: string; amount: number; shipping: number }>('SELECT name, code, amount, shipping FROM shopkit_order_discounts WHERE order_id = ? ORDER BY position', row.id).toArray().map((d) => ({ ...d, shipping: !!d.shipping })),
    profit: { total: costed.reduce((sum, i) => sum + (i.price - i.cost!) * i.qty, 0) - (costed.length ? discount : 0), missingCost: kept.length - costed.length },
    payments, shipments, return: getReturn(sql, row.id), events, labels: orderLabels(sql, row.id),
    digital: sql.exec('SELECT 1 FROM shopkit_order_items WHERE order_id = ? AND digital = 1 LIMIT 1', row.id).toArray().length ? { sentAt: row.digital_sent_at } : null,
    preorder: orderPreorder(sql, row.id, row.paid_at),
    ...(affiliate ? { affiliate } : {}),
    printed: { invoice: row.printed_invoice !== null, slip: row.printed_slip !== null, thermal: row.printed_thermal !== null },
  }
}

export function listShipments(sql: SqlStorage, orderId: number): ShipmentView[] {
  const rows = sql.exec<{ id: number; courier: string; resi: string; actor: string | null; at: number }>(`SELECT s.id, s.courier, s.resi, u.username AS actor, s.created_at AS at
    FROM shopkit_shipments s LEFT JOIN users u ON u.id = s.actor_id WHERE s.order_id = ? ORDER BY s.created_at, s.id`, orderId).toArray()
  const items = sql.exec<{ shipment_id: number; position: number; qty: number }>(`SELECT shipment_id, position, qty FROM shopkit_shipment_items
    WHERE shipment_id IN (SELECT id FROM shopkit_shipments WHERE order_id = ?) ORDER BY position`, orderId).toArray()
  return withTracking(sql, rows.map((r) => ({ ...r, items: items.filter((i) => i.shipment_id === r.id).map(({ position, qty }) => ({ position, qty })) })))
}

export function getReturn(sql: SqlStorage, orderId: number): ReturnView | null {
  const row = sql.exec<{ id: number; courier: string; resi: string; note: string; actor: string | null; at: number; received_at: number | null; restocked: number }>(
    `SELECT r.id, r.courier, r.resi, r.note, u.username AS actor, r.created_at AS at, r.received_at, r.restocked
     FROM shopkit_returns r LEFT JOIN users u ON u.id = r.actor_id WHERE r.order_id = ?`, orderId).toArray()[0]
  if (!row) return null
  const items = sql.exec<{ position: number; qty: number }>('SELECT position, qty FROM shopkit_return_items WHERE return_id = ? ORDER BY position', row.id).toArray()
  const { track } = withTracking(sql, [row])[0]!
  return { courier: row.courier, resi: row.resi, track, note: row.note, items, actor: row.actor, at: row.at, receivedAt: row.received_at, restocked: !!row.restocked }
}

/** Pieces whose stock a received return already gave back, by position: Kembalikan Stok leaves them out. */
const restockedByPosition = (sql: SqlStorage, orderId: number) => new Map(sql.exec<{ position: number; qty: number }>(
  `SELECT i.position, i.qty FROM shopkit_return_items i JOIN shopkit_returns r ON r.id = i.return_id WHERE r.order_id = ? AND r.restocked = 1`, orderId).toArray()
  .map((r) => [r.position, r.qty]))

const shippedByPosition = (shipments: ShipmentView[]) => {
  const map = new Map<number, number>()
  for (const s of shipments) for (const i of s.items) map.set(i.position, (map.get(i.position) ?? 0) + i.qty)
  return map
}

/** Catatan staf: replaces the note and records who wrote it. Null for an unknown number. */
export function saveStaffNote(sql: SqlStorage, actorId: number, number: string, note: string): { ok: true } | { errors: { note: string } } | null {
  const text = note.trim()
  if (text.length > STAFF_NOTE_MAX) return { errors: { note: `Catatan paling banyak ${STAFF_NOTE_MAX} karakter.` } }
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  const now = Date.now()
  sql.exec('UPDATE shopkit_orders SET staff_note = ?, updated_at = ? WHERE id = ?', text, now, row.id)
  sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, 'note', text, actorId, now)
  return { ok: true }
}

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const takeStock = (sql: SqlStorage, row: Pick<Row, 'id' | 'number'>, reason: string, actorId: number | null) => {
  sql.exec(`UPDATE shopkit_orders SET stock_status = 'reduced' WHERE id = ?`, row.id)
  moveOrderStock(sql, row.id, row.number, -1, reason, actorId)
}

/** An order becomes Terbayar, by staff or by an online payment (`actorId` null): stock, the buyer's email, digital products. */
export function markPaid(sql: SqlStorage, row: Row, detail: string, actorId: number | null, notify: Notify | null, now: number) {
  sql.exec(`UPDATE shopkit_orders SET payment_status = 'paid', paid_at = ?, updated_at = ? WHERE id = ?`, now, now, row.id)
  sql.exec(`UPDATE shopkit_order_payments SET status = 'accepted' WHERE order_id = ? AND status = 'pending'`, row.id)
  if (row.stock_status === 'not_reduced' && getSetting(sql, 'shopkit.reduceStockOn') !== 'shipment') takeStock(sql, row, 'paid', actorId)
  sql.exec(`INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'paid', ?, ?, ?)`, row.id, detail, actorId, now)
  queueOrderMail(sql, 'order_paid', row.number, notify)
  deliverDigital(sql, { ...row, payment_status: 'paid' }, notify, actorId)
  refreshPoResults(sql, row.id)
}

/** What single products of an order were refunded (total and balance portion). */
const itemRefunds = (sql: SqlStorage, orderId: number) => sql.exec<{ n: number }>('SELECT coalesce(sum(refund_amount), 0) AS n FROM shopkit_order_items WHERE order_id = ?', orderId).one().n
const itemRefundBalances = (sql: SqlStorage, orderId: number) => sql.exec<{ n: number }>('SELECT coalesce(sum(refund_balance), 0) AS n FROM shopkit_order_items WHERE order_id = ?', orderId).one().n
/** An order's items whose product, or whole PO List period, the store cancelled. */
const cancelledItems = (sql: SqlStorage, orderId: number) => sql.exec<{ position: number; refund_amount: number | null }>(`SELECT i.position, i.refund_amount FROM shopkit_order_items i
  JOIN shopkit_po_entries e ON e.id = i.po_entry_id JOIN shopkit_po_items t ON t.id = e.item_id JOIN shopkit_po_periods p ON p.id = t.period_id
  WHERE i.order_id = ? AND (t.cancelled_at IS NOT NULL OR p.status = 'cancelled')`, orderId).toArray()

export type StaffActionResult = { ok: true } | { status: 409; error: string } | { errors: Record<string, string> } | null

const WAITING: PaymentStatus[] = ['unpaid', 'confirmable', 'awaiting_shipping_cost']
const NOT_SENT = ['unshipped', 'packed']

/** Shared refund amount computation for both `paymentAction` ('refund') and `refundPreview`. */
function resolveOrderRefund(sql: SqlStorage, row: Pick<Row, 'id' | 'shipping_cost' | 'total' | 'balance_used' | 'balance_state'>, mode: 'total' | 'minus_shipping' | 'custom', requested?: number | null) {
  const shippingOff = sql.exec<{ off: number }>('SELECT coalesce(sum(amount), 0) AS off FROM shopkit_order_discounts WHERE order_id = ? AND shipping = 1', row.id).one().off
  const shippingPaid = Math.max(0, (row.shipping_cost ?? 0) - shippingOff)
  const itemsRefunded = itemRefunds(sql, row.id)
  const cap = refundableTotalOf(row.total, row.balance_used, row.balance_state) ?? 0
  const most = Math.max(0, cap - itemsRefunded)
  const amount = mode === 'total' ? most : mode === 'minus_shipping' ? Math.max(0, most - shippingPaid) : (requested ?? 0)
  return { amount, most, itemsRefunded }
}

/** Previews how a hypothetical refund affects the customer's points using the exact same `netOf` formula as `settleOrder`. */
export function refundPreview(sql: SqlStorage, number: string, input: RefundPreviewInput, now = Date.now()): RefundPreview | { status: 409; error: string } | { errors: Record<string, string> } | null {
  const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  if (!['paid', 'refund_requested', 'refund_rejected'].includes(row.payment_status) || row.total === null) {
    return { status: 409, error: 'Order ini tidak bisa direfund.' }
  }
  let extraRefund = 0
  if ('position' in input) {
    const item = sql.exec<{ qty: number; price: number; po_entry_id: number | null; refund_amount: number | null }>(
      'SELECT qty, price, po_entry_id, refund_amount FROM shopkit_order_items WHERE order_id = ? AND position = ?',
      row.id, input.position,
    ).toArray()[0]
    if (!item) return null
    if (item.po_entry_id === null) return { status: 409, error: 'Refund per produk hanya untuk order PO List.' }
    if (item.refund_amount !== null) return { status: 409, error: 'Produk ini sudah direfund.' }
    const cap = refundableTotalOf(row.total, row.balance_used, row.balance_state) ?? 0
    const most = Math.max(0, Math.min(item.price * item.qty, cap - itemRefunds(sql, row.id)))
    if (input.amount > most) return { errors: { amount: `Nilai refund maksimal ${rupiah(most)}.` } }
    extraRefund = input.amount
  } else {
    const { amount, most } = resolveOrderRefund(sql, row, input.mode, input.amount)
    if (amount > most) return { errors: { amount: `Nilai refund maksimal ${rupiah(most)}.` } }
    extraRefund = amount
  }

  const split = splitRefund(extraRefund, row.balance_used, row.balance_state, itemRefundBalances(sql, row.id), row.customer_id !== null)
  const balanceUntouched = getSetting(sql, 'shopkit.pointsUse') !== 'rewards'
  const splitFields = { toBalance: split.toBalance, toMoney: split.toMoney, customerDeleted: row.customer_id === null, balanceUntouched }

  const t = sql.exec<{ customer_id: number | null; net: number; earns: number; period_id: number | null; ready: number }>(
    'SELECT customer_id, net, earns, period_id, ready FROM shopkit_turnover WHERE order_id = ?',
    row.id,
  ).toArray()[0]
  if (!t || t.earns !== 1 || t.period_id === null || t.customer_id === null) {
    return { pointsLost: 0, pendingLost: 0, currentBalance: 0, nextBalance: 0, pointsMinus: 0, periodClosed: false, ready: false, ...splitFields }
  }
  const period = periodOf(sql, t.period_id)
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const currentBalance = amountOf(sql, 'shopkit_point_entries', t.customer_id, t.period_id)
  if (!period || !isPeriodUsable(period, today)) {
    return { pointsLost: 0, pendingLost: 0, currentBalance, nextBalance: currentBalance, pointsMinus: 0, periodClosed: true, ready: t.ready === 1, ...splitFields }
  }

  const discounts = sql.exec<{ product_discount: number; shipping_discount: number }>(
    `SELECT coalesce(sum(CASE WHEN shipping = 0 THEN amount ELSE 0 END), 0) AS product_discount,
            coalesce(sum(CASE WHEN shipping = 1 THEN amount ELSE 0 END), 0) AS shipping_discount
     FROM shopkit_order_discounts WHERE order_id = ?`,
    row.id,
  ).one()
  const nextNet = netOf({
    subtotal: row.subtotal,
    productDiscount: discounts.product_discount,
    shippingCost: row.shipping_cost ?? 0,
    shippingDiscount: discounts.shipping_discount,
    uniqueCode: row.unique_code,
    total: refundableTotalOf(row.total, row.balance_used, row.balance_state) ?? 0,
    refunds: (row.refund_amount ?? 0) + itemRefunds(sql, row.id) + extraRefund,
  })
  const sums = sql.exec<{ ready_net: number; all_net: number }>(
    `SELECT coalesce(sum(CASE WHEN ready = 1 THEN net ELSE 0 END), 0) AS ready_net,
            coalesce(sum(net), 0) AS all_net
     FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1`,
    t.customer_id, t.period_id,
  ).one()
  if (t.ready !== 1) {
    const curPending = Math.max(0, Math.floor(sums.all_net / period.rupiah_per_point) - Math.floor(sums.ready_net / period.rupiah_per_point))
    const nextPending = Math.max(0, Math.floor((sums.all_net - t.net + nextNet) / period.rupiah_per_point) - Math.floor(sums.ready_net / period.rupiah_per_point))
    return {
      pointsLost: 0,
      pendingLost: Math.max(0, curPending - nextPending),
      currentBalance,
      nextBalance: currentBalance,
      pointsMinus: 0,
      periodClosed: false,
      ready: false,
      ...splitFields,
    }
  }
  const currentTarget = Math.floor(sums.ready_net / period.rupiah_per_point)
  const nextTarget = Math.floor((sums.ready_net - t.net + nextNet) / period.rupiah_per_point)
  const pointsLost = Math.max(0, currentTarget - nextTarget)
  const nextBalance = currentBalance - pointsLost
  // Compute how much THIS refund pushes the usable total across ALL open/unclosed periods further below zero (N1).
  const openPeriods = sql.exec<{ id: number; usable_until: string | null; closed_at: number | null }>(
    'SELECT id, usable_until, closed_at FROM shopkit_point_periods WHERE closed_at IS NULL',
  ).toArray()
  let usableBefore = 0
  for (const op of openPeriods) {
    const bal = op.id === t.period_id ? currentBalance : amountOf(sql, 'shopkit_point_entries', t.customer_id, op.id)
    if (isPeriodUsable(op, today) || (op.usable_until !== null && today > op.usable_until && bal < 0)) {
      usableBefore += bal
    }
  }
  const usableAfter = usableBefore - pointsLost
  const pointsMinus = Math.max(0, Math.min(0, usableBefore) - usableAfter)
  return {
    pointsLost,
    pendingLost: 0,
    currentBalance,
    nextBalance,
    pointsMinus,
    periodClosed: false,
    ready: true,
    ...splitFields,
  }
}

/**
 * Berdu's payment actions on one order, in one transaction. Stock: an order that becomes paid takes its stock if it
 * has not yet (unless the store takes stock at shipment); refusing or expiring it gives taken stock back; rejecting a buyer's report gives back what the report
 * took ("Kurangi stok ketika" is Konfirmasi Pembayaran oleh Pembeli). Null for an unknown number.
 */
export function paymentAction(storage: Storage, actorId: number, number: string, input: PaymentAction, notify: Notify | null = null): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    const conflict = (error: string) => ({ status: 409 as const, error })
    const log = (type: string, detail = '') => sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, type, detail, actorId, now)
    const rejectReports = () => sql.exec(`UPDATE shopkit_order_payments SET status = 'rejected' WHERE order_id = ? AND status = 'pending'`, row.id)
    const giveBack = () => {
      if (row.stock_status !== 'reduced') return
      sql.exec(`UPDATE shopkit_orders SET stock_status = 'not_reduced' WHERE id = ?`, row.id)
      moveOrderStock(sql, row.id, row.number, 1, 'restore', actorId)
    }
    const setStatus = (status: PaymentStatus) => sql.exec('UPDATE shopkit_orders SET payment_status = ?, updated_at = ? WHERE id = ?', status, now, row.id)
    const base = (cost: number | null) => row.subtotal - row.discount + (cost ?? 0)

    const result = ((): StaffActionResult => {
    switch (input.action) {
      case 'paid': {
        if (row.payment_status === 'awaiting_shipping_cost') return conflict('Isi ongkos kirim dulu.')
        if (!['unpaid', 'confirmable', 'cod', 'expired'].includes(row.payment_status)) return conflict('Order ini tidak bisa ditandai terbayar.')
        if (row.payment_status === 'expired' && !poHasRoom(sql, row.id)) return conflict('Jumlah komitmen PO-nya sudah dipakai order lain, atau produknya dibatalkan toko.')
        if (row.balance_state === 'returned') {
          const reclaim = reclaimOrderBalance(sql, row.id, actorId, now)
          if (!reclaim.ok) return conflict(reclaim.error)
        }
        markPaid(sql, row, row.payment_status === 'confirmable' ? 'Konfirmasi pembayaran pembeli diterima' : 'Ditandai terbayar', actorId, notify, now)
        return { ok: true }
      }
      case 'reject_report': {
        if (row.payment_status !== 'confirmable') return conflict('Tidak ada konfirmasi pembayaran yang menunggu.')
        setStatus('unpaid')
        rejectReports()
        if (getSetting(sql, 'shopkit.reduceStockOn') === 'buyer_confirm') giveBack()
        log('report_rejected')
        return { ok: true }
      }
      case 'reject': {
        const open = WAITING.includes(row.payment_status) || row.payment_status === 'cod'
        if (!open || !NOT_SENT.includes(row.shipping_status)) return conflict('Order ini tidak bisa ditolak lagi.')
        setStatus('rejected')
        rejectReports()
        giveBack()
        log('rejected', input.reason)
        returnOrderBalance(sql, row.id, input.reason, actorId, now)
        queueOrderMail(sql, 'order_rejected', row.number, notify)
        return { ok: true }
      }
      case 'expire': {
        if (!WAITING.includes(row.payment_status)) return conflict('Hanya order yang belum dibayar yang bisa ditandai expired.')
        setStatus('expired')
        rejectReports()
        giveBack()
        log('expired')
        returnOrderBalance(sql, row.id, 'Ditandai expired oleh staf', actorId, now)
        return { ok: true }
      }
      case 'method': {
        if (!['unpaid', 'cod'].includes(row.payment_status) || !NOT_SENT.includes(row.shipping_status) || row.shipping_cost === null) return conflict('Metode pembayaran order ini tidak bisa diubah.')
        if (row.payment_method === input.method) return conflict('Order ini sudah memakai metode itu.')
        if (input.method === 'online' && !onlineReady(sql)) return conflict('Pembayaran Online belum aktif di Pengaturan > Pembayaran.')
        if (input.method === 'cod' && poOfOrder(sql, row.id)) return conflict('Order dari PO List tidak bisa Bayar di Tempat.')
        const baseVal = base(row.shipping_cost)
        if (row.balance_used > 0 && baseVal <= row.balance_used) return conflict(`Total harus lebih besar dari saldo yang dipakai (${rupiah(row.balance_used)}).`)
        const rest = Math.max(0, baseVal - row.balance_used)
        if (row.balance_used > 0 && input.method === 'online' && rest < ONLINE_MIN) return conflict(`Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}. Pilih metode lain, atau jangan pakai saldo.`)
        if (input.method === 'cod') {
          sql.exec(`UPDATE shopkit_orders SET payment_method = 'cod', payment_status = 'cod', unique_code = 0, total = ?, expires_at = NULL, updated_at = ? WHERE id = ?`, baseVal, now, row.id)
        } else {
          const applied = applyUniqueCode(rest, input.method === 'transfer' ? takeUniqueCode(sql) : null, getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode)
          const expireAfter = getSetting(sql, 'shopkit.expireAfter')
          sql.exec(`UPDATE shopkit_orders SET payment_method = ?, payment_status = 'unpaid', unique_code = ?, total = ?, expires_at = ?, updated_at = ? WHERE id = ?`,
            input.method, applied.uniqueCode, baseVal + applied.uniqueCode, expireAfter === 'never' ? null : now + Number(expireAfter) * 60_000, now, row.id)
        }
        log('method', `${PAYMENT_METHOD_LABELS[row.payment_method]} → ${PAYMENT_METHOD_LABELS[input.method]}`)
        return { ok: true }
      }
      case 'total': {
        if (!['unpaid', 'confirmable', 'cod'].includes(row.payment_status) || row.total === null) return conflict('Total order ini tidak bisa diubah.')
        if (row.balance_used > 0 && input.total <= row.balance_used) return conflict(`Total harus lebih besar dari saldo yang dipakai (${rupiah(row.balance_used)}).`)
        if (row.balance_used > 0 && row.payment_method === 'online' && dueOf(input.total, row.balance_used)! < ONLINE_MIN) return conflict(`Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}.`)
        sql.exec('UPDATE shopkit_orders SET total = ?, updated_at = ? WHERE id = ?', input.total, now, row.id)
        log('total', `${rupiah(row.total)} → ${rupiah(input.total)}`)
        return { ok: true }
      }
      case 'refund': {
        if (!['paid', 'refund_requested', 'refund_rejected'].includes(row.payment_status) || row.total === null) return conflict('Order ini tidak bisa direfund.')
        const { amount, most } = resolveOrderRefund(sql, row, input.mode, input.amount)
        if (amount > most) return { errors: { amount: `Nilai refund maksimal ${rupiah(most)}.` } }
        const split = splitRefund(amount, row.balance_used, row.balance_state, itemRefundBalances(sql, row.id), row.customer_id !== null)
        // Berdu's rule: a refund leaves stock as it is (a return gives it back).
        sql.exec(`UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = ?, refund_balance = ?, refund_money = ?, refund_note = ?, updated_at = ? WHERE id = ?`,
          amount, split.toBalance, split.toMoney, input.reason, now, row.id)
        returnBalanceRefund(sql, row.id, row.customer_id, split.toBalance, input.reason, actorId, now)
        refreshPoResults(sql, row.id)
        const detail = split.toBalance > 0
          ? `${rupiah(amount)} (saldo ${rupiah(split.toBalance)}, uang ${rupiah(split.toMoney)}): ${input.reason}`
          : `${rupiah(amount)}: ${input.reason}`
        log('refunded', detail)
        queueOrderMail(sql, 'order_refunded', row.number, notify)
        return { ok: true }
      }
      case 'reject_refund': {
        if (row.payment_status !== 'refund_requested') return conflict('Tidak ada permintaan refund yang menunggu.')
        if (row.balance_state === 'returned') {
          const reclaim = reclaimOrderBalance(sql, row.id, actorId, now)
          if (!reclaim.ok) return conflict('Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund uang yang diterima.')
        }
        sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_rejected', refund_note = ?, updated_at = ? WHERE id = ?`, input.reason, now, row.id)
        log('refund_rejected', input.reason)
        queueOrderMail(sql, 'order_refund_rejected', row.number, notify)
        return { ok: true }
      }
      case 'cancel_refund': {
        if (row.payment_status !== 'refunded') return conflict('Order ini belum direfund.')
        if (cancelledItems(sql, row.id).some((i) => i.refund_amount === null)) return conflict('Produk atau periode PO order ini sudah dibatalkan toko, jadi refundnya tidak bisa dibatalkan.')
        if (row.balance_state === 'returned') {
          const reclaim = reclaimOrderBalance(sql, row.id, actorId, now)
          if (!reclaim.ok) return conflict('Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund tidak bisa dibatalkan.')
        }
        if (row.refund_balance > 0) {
          const reclaim = reclaimBalanceRefund(sql, row.id, row.number, row.customer_id, row.refund_balance, actorId, now)
          if (!reclaim.ok) return conflict(reclaim.error)
        }
        const changed = sql.exec(`UPDATE shopkit_orders SET payment_status = 'paid', refund_amount = NULL, refund_balance = 0, refund_money = 0, refund_note = NULL, updated_at = ? WHERE id = ? AND payment_status = 'refunded' RETURNING id`, now, row.id).toArray()
        if (!changed.length) return conflict('Order ini belum direfund.')
        refreshPoResults(sql, row.id)
        log('refund_cancelled', row.refund_amount === null ? '' : row.refund_balance > 0 ? `${rupiah(row.refund_amount)} (saldo ${rupiah(row.refund_balance)}, uang ${rupiah(row.refund_money)})` : rupiah(row.refund_amount))
        return { ok: true }
      }
      case 'refund_item': {
        if (!['paid', 'refund_requested', 'refund_rejected'].includes(row.payment_status) || row.total === null) return conflict('Hanya produk di order terbayar yang bisa direfund.')
        const items = sql.exec<{ position: number; name: string; variant: string; qty: number; price: number; po_entry_id: number | null; refund_amount: number | null }>(
          'SELECT position, name, variant, qty, price, po_entry_id, refund_amount FROM shopkit_order_items WHERE order_id = ?', row.id).toArray()
        const item = items.find((i) => i.position === input.position)
        if (!item) return null
        if (item.po_entry_id === null) return conflict('Refund per produk hanya untuk order PO List.')
        if (item.refund_amount !== null) return conflict('Produk ini sudah direfund.')
        const shipped = shippedByPosition(listShipments(sql, row.id))
        if (shipped.get(item.position)) return conflict('Produk ini sudah dikirim. Pakai Retur Barang.')
        if (!items.some((i) => i !== item && i.po_entry_id !== null && i.refund_amount === null)) return conflict('Ini produk terakhir di order ini. Pakai Refund Order.')
        const cap = refundableTotalOf(row.total, row.balance_used, row.balance_state) ?? 0
        const most = Math.max(0, Math.min(item.price * item.qty, cap - itemRefunds(sql, row.id)))
        if (input.amount > most) return { errors: { amount: `Nilai refund maksimal ${rupiah(most)}.` } }
        const split = splitRefund(input.amount, row.balance_used, row.balance_state, itemRefundBalances(sql, row.id), row.customer_id !== null)
        sql.exec('UPDATE shopkit_order_items SET refund_amount = ?, refund_balance = ?, refund_money = ?, refund_note = ? WHERE order_id = ? AND position = ?',
          input.amount, split.toBalance, split.toMoney, input.reason, row.id, item.position)
        sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', now, row.id)
        returnBalanceRefund(sql, row.id, row.customer_id, split.toBalance, `${item.name}: ${input.reason}`, actorId, now)
        // Everything else may have been sent before.
        if (row.shipping_status === 'partial' && items.every((i) => i === item || i.refund_amount !== null || (shipped.get(i.position) ?? 0) >= i.qty)) sql.exec(`UPDATE shopkit_orders SET shipping_status = 'shipped' WHERE id = ?`, row.id)
        refreshPoResults(sql, row.id)
        const itemDetail = split.toBalance > 0
          ? `${item.qty} × ${item.name}${item.variant ? ` (${item.variant})` : ''}, ${rupiah(input.amount)} (saldo ${rupiah(split.toBalance)}, uang ${rupiah(split.toMoney)}): ${input.reason}`
          : `${item.qty} × ${item.name}${item.variant ? ` (${item.variant})` : ''}, ${rupiah(input.amount)}: ${input.reason}`
        log('item_refunded', itemDetail)
        return { ok: true }
      }
      case 'cancel_refund_item': {
        const item = sql.exec<{ name: string; refund_amount: number | null; refund_balance: number; refund_money: number }>('SELECT name, refund_amount, refund_balance, refund_money FROM shopkit_order_items WHERE order_id = ? AND position = ?', row.id, input.position).toArray()[0]
        if (!item || item.refund_amount === null) return conflict('Produk ini belum direfund.')
        if (row.payment_status === 'refunded') return conflict('Seluruh order ini sudah direfund.')
        if (cancelledItems(sql, row.id).some((i) => i.position === input.position)) return conflict('Produk ini sudah dibatalkan di periode PO-nya.')
        if (item.refund_balance > 0) {
          const reclaim = reclaimBalanceRefund(sql, row.id, row.number, row.customer_id, item.refund_balance, actorId, now)
          if (!reclaim.ok) return conflict(reclaim.error)
        }
        sql.exec('UPDATE shopkit_order_items SET refund_amount = NULL, refund_balance = 0, refund_money = 0, refund_note = NULL WHERE order_id = ? AND position = ?', row.id, input.position)
        sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', now, row.id)
        if (['shipped', 'delivered'].includes(row.shipping_status)) sql.exec(`UPDATE shopkit_orders SET shipping_status = 'partial' WHERE id = ?`, row.id)
        refreshPoResults(sql, row.id)
        log('item_refund_cancelled', item.refund_balance > 0 ? `${item.name}, ${rupiah(item.refund_amount)} (saldo ${rupiah(item.refund_balance)}, uang ${rupiah(item.refund_money)})` : `${item.name}, ${rupiah(item.refund_amount)}`)
        return { ok: true }
      }
      case 'shipping_cost': {
        if (row.shipping_cost !== null || !['awaiting_shipping_cost', 'cod'].includes(row.payment_status)) return conflict('Ongkos kirim order ini sudah diisi.')
        const baseVal = base(input.cost)
        if (row.balance_used > 0 && baseVal <= row.balance_used) return { errors: { cost: `Total harus lebih besar dari saldo yang dipakai (${rupiah(row.balance_used)}).` } }
        const rest = Math.max(0, baseVal - row.balance_used)
        if (row.balance_used > 0 && row.payment_method === 'online' && rest < ONLINE_MIN) return conflict(`Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}.`)
        const transfer = row.payment_method === 'transfer'
        const applied = transfer ? applyUniqueCode(rest, takeUniqueCode(sql), getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode) : { uniqueCode: 0, total: rest }
        sql.exec('UPDATE shopkit_orders SET shipping_cost = ?, unique_code = ?, total = ?, payment_status = ?, updated_at = ? WHERE id = ?',
          input.cost, applied.uniqueCode, baseVal + applied.uniqueCode, row.payment_method === 'cod' ? 'cod' : 'unpaid', now, row.id)
        log('shipping_cost', rupiah(input.cost))
        return { ok: true }
      }
    }
    })()
    if (result && 'ok' in result) settleOrder(sql, row.id, now)
    return result
  })
}

/**
 * Berdu's shipping actions, for paid and Bayar di Tempat orders. Kirim Barang sends all that is left or some items;
 * the order becomes Terkirim Sebagian until every item has gone. Stock is taken at the first shipment when the store
 * takes it then (or when nothing took it yet). Null for an unknown number or shipment.
 */
export function shippingAction(storage: Storage, actorId: number, number: string, input: ShippingAction, notify: Notify | null = null): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    const conflict = (error: string) => ({ status: 409 as const, error })
    const log = (type: string, detail = '') => sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, type, detail, actorId, now)
    const setStatus = (status: string) => sql.exec('UPDATE shopkit_orders SET shipping_status = ?, updated_at = ? WHERE id = ?', status, now, row.id)
    const payable = canSendPayment(row.payment_status)

    const result = ((): StaffActionResult => {
    switch (input.action) {
      case 'pack': {
        if (!payable || row.shipping_status !== 'unshipped') return conflict('Hanya order terbayar atau Bayar di Tempat yang belum dikirim yang bisa dipacking.')
        setStatus('packed')
        log('packed')
        return { ok: true }
      }
      case 'ship': {
        if (!payable || !['unshipped', 'packed', 'partial'].includes(row.shipping_status)) return conflict('Order ini belum bisa dikirim atau sudah terkirim semua.')
        const items = sql.exec<{ position: number; qty: number; name: string }>('SELECT position, qty, name FROM shopkit_order_items WHERE order_id = ? AND refund_amount IS NULL ORDER BY position', row.id).toArray()
        const shipped = shippedByPosition(listShipments(sql, row.id))
        const left = new Map(items.map((i) => [i.position, i.qty - (shipped.get(i.position) ?? 0)]))
        const sending = input.items ?? [...left].filter(([, qty]) => qty > 0).map(([position, qty]) => ({ position, qty }))
        if (input.items) {
          const seen = new Set<number>()
          for (const item of input.items) {
            if (seen.has(item.position) || item.qty > (left.get(item.position) ?? 0)) return { errors: { items: 'Jumlah yang dikirim melebihi sisa barang.' } }
            seen.add(item.position)
          }
        }
        if (!sending.length) return conflict('Semua barang sudah dikirim.')
        const { id } = sql.exec<{ id: number }>('INSERT INTO shopkit_shipments (order_id, courier, resi, actor_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
          row.id, input.courier, input.resi, actorId, now, now).one()
        for (const item of sending) {
          sql.exec('INSERT INTO shopkit_shipment_items (shipment_id, position, qty) VALUES (?, ?, ?)', id, item.position, item.qty)
          left.set(item.position, left.get(item.position)! - item.qty)
        }
        setStatus([...left.values()].every((qty) => qty <= 0) ? 'shipped' : 'partial')
        if (row.stock_status === 'not_reduced') takeStock(sql, row, 'shipment', actorId)
        const names = new Map(items.map((i) => [i.position, i.name]))
        log('shipped', `${input.courier}${input.resi ? ` ${input.resi}` : ''}: ${sending.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}`)
        queueOrderMail(sql, 'order_shipped', row.number, notify)
        return { ok: true }
      }
      case 'resi': {
        const shipment = sql.exec<{ resi: string }>('SELECT resi FROM shopkit_shipments WHERE id = ? AND order_id = ?', input.shipmentId, row.id).toArray()[0]
        if (!shipment) return null
        sql.exec('UPDATE shopkit_shipments SET courier = ?, resi = ?, updated_at = ? WHERE id = ?', input.courier, input.resi, now, input.shipmentId)
        log('resi', `${shipment.resi || '-'} → ${input.courier} ${input.resi || '-'}`)
        return { ok: true }
      }
      case 'cancel_shipment': {
        if (!['partial', 'shipped'].includes(row.shipping_status)) return conflict('Tidak ada pengiriman yang bisa dibatalkan.')
        const resi = listShipments(sql, row.id).map((s) => `${s.courier} ${s.resi}`.trim()).join(', ')
        sql.exec('DELETE FROM shopkit_shipments WHERE order_id = ?', row.id)
        setStatus('unshipped')
        log('shipment_cancelled', resi)
        return { ok: true }
      }
      case 'return': {
        if (!['partial', 'shipped', 'delivered'].includes(row.shipping_status)) return conflict('Hanya barang yang sudah dikirim yang bisa diretur.')
        const shipped = shippedByPosition(listShipments(sql, row.id))
        const sending = input.items ?? [...shipped].filter(([, qty]) => qty > 0).map(([position, qty]) => ({ position, qty }))
        const seen = new Set<number>()
        for (const item of sending) {
          if (seen.has(item.position) || item.qty > (shipped.get(item.position) ?? 0)) return { errors: { items: 'Jumlah retur melebihi barang yang dikirim.' } }
          seen.add(item.position)
        }
        if (!sending.length) return conflict('Tidak ada barang yang bisa diretur.')
        const { id } = sql.exec<{ id: number }>('INSERT INTO shopkit_returns (order_id, courier, resi, note, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
          row.id, input.courier, input.resi, input.note, actorId, now).one()
        for (const item of sending) sql.exec('INSERT INTO shopkit_return_items (return_id, position, qty) VALUES (?, ?, ?)', id, item.position, item.qty)
        setStatus('return_sent')
        const names = new Map(sql.exec<{ position: number; name: string }>('SELECT position, name FROM shopkit_order_items WHERE order_id = ?', row.id).toArray().map((i) => [i.position, i.name]))
        log('return_sent', `${input.courier}${input.resi ? ` ${input.resi}` : ''}: ${sending.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}${input.note ? ` (${input.note})` : ''}`)
        return { ok: true }
      }
      case 'return_received': {
        if (row.shipping_status !== 'return_sent') return conflict('Tidak ada retur yang sedang dikirim.')
        const back = getReturn(sql, row.id)!
        const restock = input.restock && row.stock_status === 'reduced'
        sql.exec('UPDATE shopkit_returns SET received_at = ?, restocked = ? WHERE order_id = ?', now, restock ? 1 : 0, row.id)
        setStatus('return_received')
        if (restock) {
          const qty = new Map(back.items.map((i) => [i.position, i.qty]))
          moveOrderStock(sql, row.id, row.number, 1, 'return', actorId, (position) => qty.get(position) ?? 0)
          // Every piece back on the shelf: the order holds no stock any more.
          const ordered = sql.exec<{ position: number; qty: number }>('SELECT position, qty FROM shopkit_order_items WHERE order_id = ?', row.id).toArray()
          if (ordered.every((i) => (qty.get(i.position) ?? 0) >= i.qty)) sql.exec(`UPDATE shopkit_orders SET stock_status = 'not_reduced' WHERE id = ?`, row.id)
        }
        log('return_received', restock ? 'Stok dikembalikan' : '')
        if (row.payment_status === 'cod') {
          returnOrderBalance(sql, row.id, 'Pesanan COD retur diterima', actorId, now)
        }
        return { ok: true }
      }
      case 'delivered': {
        if (row.shipping_status !== 'shipped') return conflict('Hanya order yang sudah terkirim semua yang bisa ditandai sampai.')
        setStatus('delivered')
        log('delivered')
        return { ok: true }
      }
    }
    })()
    if (result && 'ok' in result) settleOrder(sql, row.id, now)
    return result
  })
}

/** Kurangi Stok / Kembalikan Stok on an order. Null for an unknown number. */
export function stockAction(storage: Storage, actorId: number, number: string, action: 'reduce' | 'restore'): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    if (action === 'reduce') {
      if (row.stock_status === 'reduced') return { status: 409, error: 'Stok order ini sudah dikurangi.' }
      if (['failed', 'rejected', 'cancelled', 'expired', 'refunded'].includes(row.payment_status)) return { status: 409, error: 'Order ini sudah gagal atau direfund; stoknya tidak dikurangi.' }
      if (row.shipping_status === 'return_received') return { status: 409, error: 'Barang order ini sudah kembali (Retur Diterima); stoknya tidak dikurangi.' }
      takeStock(sql, row, 'order_reduce', actorId)
    } else {
      if (row.stock_status !== 'reduced') return { status: 409, error: 'Stok order ini belum dikurangi.' }
      sql.exec(`UPDATE shopkit_orders SET stock_status = 'not_reduced' WHERE id = ?`, row.id)
      const restocked = restockedByPosition(sql, row.id)
      moveOrderStock(sql, row.id, row.number, 1, 'restore', actorId, (position, qty) => qty - (restocked.get(position) ?? 0))
    }
    sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', now, row.id)
    sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, action === 'reduce' ? 'stock_reduced' : 'stock_restored', '', actorId, now)
    return { ok: true }
  })
}

const PRINT_COLUMNS: Record<PrintKind, string> = { invoice: 'printed_invoice', slip: 'printed_slip', thermal: 'printed_thermal' }

/** Tandai Sudah/Belum Print for some orders. */
export function markPrinted(sql: SqlStorage, numbers: string[], kind: PrintKind, printed: boolean) {
  const column = PRINT_COLUMNS[kind]
  sql.exec(`UPDATE shopkit_orders SET ${column} = ? WHERE number IN (SELECT value FROM json_each(?))`, printed ? Date.now() : null, JSON.stringify(numbers))
  return { ok: true as const }
}

export type PrintData = {
  store: { name: string; address: string; region: string; postalCode: string; phone: string; timezone: string }
  accounts: { bank: string; name: string; number: string }[]
  orders: AdminOrder[]
}

/** What the print pages show: the store and the orders found, in the order asked. */
export function printData(sql: SqlStorage, numbers: string[]): PrintData {
  const g = general(sql)
  const region = g.storeDistrict ? sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ?', g.storeDistrict).toArray()[0]?.label ?? '' : ''
  return {
    store: { name: g.storeName, address: g.storeAddress, region, postalCode: g.storePostalCode, phone: g.storePhone, timezone: g.timezone },
    accounts: listBankAccounts(sql).map(({ bank, name, number }) => ({ bank, name, number })),
    orders: [...new Set(numbers)].map((n) => getAdminOrder(sql, n)).filter((o): o is AdminOrder => o !== null),
  }
}

export type ItemRow = {
  position: number; product_id: number | null; product_code: string; name: string; variant: string; combo: string; sku: string; stock_rule_id: number | null
  image: string | null; price: number; compare_at: number | null; cost: number | null; grams: number; qty: number
  bundle_name: string | null; bundle_key: string | null
  /** Only on items paid from a PO List. */
  po_entry_id?: number | null
}

export type NewItem = Omit<ItemRow, 'position'>

/**
 * Order items from Edit Order's or a draft's lines: kept ones by `position` (from `old`), new ones by product, at the
 * price a member of `resellerGroup` pays (the cost stays the normal rule's, as at checkout).
 */
export function orderItems(sql: SqlStorage, lines: OrderEditItem[], old: ItemRow[] = [], resellerGroup: number | null = null): { items: NewItem[] } | FieldErrors {
  const items: NewItem[] = []
  for (const item of lines) {
    if ('position' in item) {
      const was = old.find((o) => o.position === item.position)
      if (!was) return { errors: { items: 'Barang order tidak ditemukan. Muat ulang halaman.' } }
      items.push({ ...was, qty: item.qty, price: item.price, grams: Math.round(was.grams / was.qty * item.qty) })
      continue
    }
    const product = /^P-[A-Za-z0-9]{5}$/.test(item.code) ? getProduct(sql, item.code) : null
    if (!product) return { errors: { items: 'Produk tidak ditemukan.' } }
    const rule = buyerPrice(product.priceRules, memberRules(product, resellerGroup), item.combo, item.qty)
    if (!validCombo(product, item.combo) || !rule) return { errors: { items: `Pilih variasi ${product.name} yang tersedia.` } }
    const stockRule = product.stockRules.find((r) => matches(r.opts, item.combo))
    items.push({
      product_id: product.id, product_code: product.code, name: product.name, variant: comboLabel(product.groups, item.combo), combo: JSON.stringify(item.combo),
      sku: stockRule?.sku ?? '', stock_rule_id: stockRule?.id ?? null, image: product.images[0] ?? null, price: item.price ?? rule.price, compare_at: rule.compareAt,
      cost: rule.cost ?? null, grams: lineGrams(weightFor(product.weightRules, item.combo) ?? 0, product, item.qty), qty: item.qty, bundle_name: null, bundle_key: null,
    })
  }
  return { items }
}

/** What each stock rule needs for `items`, against its stock plus what `held` (the order's items now) holds: the first shortage, or null. */
export function stockShortage(sql: SqlStorage, items: NewItem[], held: ItemRow[] = []): string | null {
  const need = new Map<number, { qty: number; name: string }>()
  for (const i of items) if (i.stock_rule_id !== null) need.set(i.stock_rule_id, { qty: (need.get(i.stock_rule_id)?.qty ?? 0) + i.qty, name: i.name })
  for (const [ruleId, { qty, name }] of need) {
    const rule = sql.exec<{ stock: number; track_stock: number; allow_backorder: number }>(`SELECT r.stock, p.track_stock, p.allow_backorder FROM shopkit_stock_rules r
      JOIN shopkit_products p ON p.id = r.product_id WHERE r.id = ?`, ruleId).toArray()[0]
    if (!rule || !rule.track_stock || rule.allow_backorder) continue
    const holding = held.filter((o) => o.stock_rule_id === ruleId).reduce((sum, o) => sum + o.qty, 0)
    if (qty > rule.stock + holding) return `Stok ${name} tidak cukup (tersedia ${rule.stock + holding}).`
  }
  return null
}

/**
 * Edit Order: items, buyer, address, and shipping of an order that is not paid and not sent. Items keep their
 * snapshot (name, variant, cost) and change quantity and price; new items are snapshotted from the product now.
 * Taken stock moves with the change and must be there (unless the product allows backorder). The kode unik stays.
 * Null for an unknown number.
 */
export function editOrder(storage: Storage, actorId: number, number: string, input: OrderEdit): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row & { courier_id: number | null; district: string; payment_method: PaymentMethod }>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    if (!['unpaid', 'awaiting_shipping_cost', 'cod'].includes(row.payment_status) || row.shipping_status !== 'unshipped')
      return { status: 409, error: 'Order hanya bisa diedit selama belum dibayar dan belum dikirim.' }
    if (input.email && input.email !== row.email && !isAddress(input.email)) return { errors: { email: 'Isi email yang benar.' } }
    const region = input.pickup ? null : sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ? AND level = 3', input.district).toArray()[0]
    if (!input.pickup && !region) return { errors: { district: 'Pilih kecamatan.' } }

    const old = sql.exec<ItemRow & { preorder_days: number | null; preorder_date: string | null }>('SELECT * FROM shopkit_order_items WHERE order_id = ? ORDER BY position', row.id).toArray()
    const built = orderItems(sql, input.items, old)
    if ('errors' in built) return built
    const items = built.items
    // Its quantities belong to the partner's commitment. Prices, address, and shipping may change.
    if (old.some((o) => o.po_entry_id != null) && (items.length !== old.length || input.items.some((i) => !('position' in i) || old.find((o) => o.position === i.position)?.qty !== i.qty))) {
      return { errors: { items: 'Barang dan jumlah order PO List tidak bisa diubah. Tolak order ini supaya reseller bisa checkout lagi.' } }
    }

    const reduced = row.stock_status === 'reduced'
    if (reduced) {
      const short = stockShortage(sql, items, old)
      if (short) return { errors: { items: short } }
      moveOrderStock(sql, row.id, row.number, 1, 'restore', actorId)
    }
    sql.exec('DELETE FROM shopkit_order_items WHERE order_id = ?', row.id)
    items.forEach((i, position) => sql.exec(`INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, stock_rule_id, image, price, compare_at, cost, grams, qty, bundle_name, bundle_key, po_entry_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.id, position, i.product_id, i.product_code, i.name, i.variant, i.combo, i.sku, i.stock_rule_id, i.image, i.price, i.compare_at, i.cost, i.grams, i.qty, i.bundle_name, i.bundle_key, i.po_entry_id ?? null))
    markDigitalItems(sql, row.id)
    markPreorderItems(sql, row.id, old)
    if (reduced) moveOrderStock(sql, row.id, row.number, -1, 'order_edit', actorId)

    const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0)
    const grams = items.reduce((sum, i) => sum + i.grams, 0)
    const cost = input.shippingCost
    const base = subtotal - row.discount + (cost ?? 0)
    if (row.balance_used > 0) {
      const checkVal = cost === null ? subtotal - row.discount : base
      if (checkVal <= row.balance_used) {
        return { errors: { items: `Total harus lebih besar dari saldo yang dipakai (${rupiah(row.balance_used)}).` } }
      }
      if (row.payment_method === 'online' && cost !== null && dueOf(base, row.balance_used)! < ONLINE_MIN) {
        return { errors: { items: `Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}.` } }
      }
    }
    const transfer = row.payment_method === 'transfer'
    const restBase = Math.max(0, base - row.balance_used)
    let code = transfer ? row.unique_code : 0
    if (transfer && cost !== null && code === 0 && row.payment_status === 'awaiting_shipping_cost') {
      code = applyUniqueCode(restBase, takeUniqueCode(sql), getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode).uniqueCode
    }
    if (restBase + code < 1) code = 0
    const total = cost === null ? null : base + code
    const status = row.payment_method === 'cod' ? 'cod' : cost === null ? 'awaiting_shipping_cost' : 'unpaid'
    const now = Date.now()
    sql.exec(`UPDATE shopkit_orders SET name = ?, phone = ?, email = ?, district = ?, region_label = ?, address = ?, postal_code = ?, pickup = ?,
      dropship_name = ?, dropship_phone = ?, shipping_name = ?, shipping_estimate = ?, shipping_cost = ?, courier_id = ?, grams = ?, subtotal = ?,
      unique_code = ?, total = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
      input.name, input.phone, input.email, input.pickup ? row.district : input.district, input.pickup ? row.region_label : region!.label,
      input.pickup ? row.address : input.address, input.pickup ? row.postal_code : input.postalCode, input.pickup ? 1 : 0,
      input.dropshipper?.name ?? null, input.dropshipper?.phone ?? null, input.shippingName, input.shippingEstimate, cost,
      input.pickup || input.shippingName !== row.shipping_name ? null : row.courier_id, grams, subtotal, code, total, status, now, row.id)
    const fmt = (v: number | null) => v === null ? 'menunggu ongkir' : rupiah(v)
    sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, 'edited',
      `${items.map((i) => `${i.qty} × ${i.name}${i.variant ? ` (${i.variant})` : ''}`).join(', ')}. Total ${fmt(row.total)} → ${fmt(total)}`, actorId, now)
    settleOrder(sql, row.id, now)
    return { ok: true }
  })
}

// Paket B Stage 3 (16m Part 1): Affiliate commissions, append-only ledger (single writer `postCommission`),
// settleOrder integration, staff refusal, Ubah Komisi, alarm pacing, customer deletion guard, and Komisi tab queries.
import { getSetting } from '@/features/settings/server'
import {
  AFFILIATE_REASON_MAX,
  AFFILIATE_REASON_MIN,
  commissionAmountOf,
  commissionStateOf,
  type AffiliateNoCommissionReason,
  type CommissionAdjustInput,
  type CommissionBalanceView,
  type CommissionEntryKind,
  type CommissionEntryView,
  type CommissionItemView,
  type CommissionState,
} from './affiliate-contract'
import type { FieldErrors } from './contract'
import { invalidatePayoutReminder } from './cache'
import { rupiah } from './format'
import type { PaymentStatus, ShippingStatus } from './order'
import { refundableTotalOf } from './payment'
import { addDays, dayIn, dayStart } from './report'
import { arrivedDay, netOf, readyAt } from './turnover'

const PAGE_SIZE = 20
const ALARM_BATCH = 200
const ALARM_DAILY_LIMIT = 3_000
const ALARM_STEP_GAP_MS = 60_000

type CommissionOrderRow = {
  id: number
  paid_at: number | null
  payment_status: PaymentStatus
  shipping_status: ShippingStatus
  subtotal: number
  shipping_cost: number | null
  unique_code: number
  total: number | null
  balance_used: number
  balance_state: 'none' | 'held' | 'returned'
  refund_amount: number | null
}

type OrderAffRow = {
  order_id: number
  affiliate_id: number
  rate: number
  source: 'link' | 'coupon'
  coupon_code: string | null
  no_commission_reason: AffiliateNoCommissionReason | null
}

type ExistingCommissionRow = {
  order_id: number
  affiliate_id: number
  rate: number
  source: 'link' | 'coupon'
  coupon_code: string | null
  net: number
  amount: number
  state: CommissionState
  staff_cancelled: number
  cancel_reason: string | null
  ready_at: number | null
  ready_day: string | null
  paid_payout_id: number | null
}

export type CommissionPost = {
  affiliateId: number
  delta: number
  kind: CommissionEntryKind
  orderId?: number | null
  effectiveDay: string
  /** Payout cutoff day: order's own `ready_day` for `'order'`/`'order_adjust'`, `'0000-01-01'` for staff minus, `effectiveDay` for staff plus. */
  baseDay: string | null
  reason?: string
  actorId?: number | null
  idempotencyKey?: string | null
  at: number
}

/** Reads one affiliate's summary balance (1 PK read). */
export function commissionBalanceOf(sql: SqlStorage, affiliateId: number): CommissionBalanceView {
  const row = sql.exec<{ total_balance: number; pending_amount: number; paid_total: number }>(
    'SELECT total_balance, pending_amount, paid_total FROM shopkit_affiliate_balances WHERE affiliate_id = ?',
    affiliateId,
  ).toArray()[0]
  return {
    total: row?.total_balance ?? 0,
    pending: row?.pending_amount ?? 0,
    paid: row?.paid_total ?? 0,
  }
}

function addPendingDelta(sql: SqlStorage, affiliateId: number, delta: number, at: number): void {
  if (delta === 0) return
  sql.exec(
    `INSERT INTO shopkit_affiliate_balances (affiliate_id, total_balance, ready_unpaid, pending_amount, paid_total, updated_at)
     VALUES (?, 0, 0, ?, 0, ?)
     ON CONFLICT (affiliate_id) DO UPDATE SET
       pending_amount = pending_amount + excluded.pending_amount,
       updated_at = excluded.updated_at`,
    affiliateId, delta, at,
  )
}

/**
 * Sole writer for `shopkit_commission_entries`. Strictly append-only; updates `shopkit_affiliate_balances`
 * synchronously inside the caller's transaction.
 */
export function postCommission(
  sql: SqlStorage,
  entry: CommissionPost,
): { id: number; before: number; after: number } {
  if (!Number.isInteger(entry.delta) || entry.delta === 0) {
    throw new Error('Commission delta must be a non-zero integer')
  }
  const last = sql.exec<{ after: number }>(
    'SELECT after FROM shopkit_commission_entries WHERE affiliate_id = ? ORDER BY id DESC LIMIT 1',
    entry.affiliateId,
  ).toArray()[0]
  const before = last?.after ?? 0
  const after = before + entry.delta
  const id = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_commission_entries (affiliate_id, order_id, delta, after, kind, effective_day, base_day, reason, actor_id, idempotency_key, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.affiliateId,
    entry.orderId ?? null,
    entry.delta,
    after,
    entry.kind,
    entry.effectiveDay,
    entry.baseDay,
    entry.reason ?? '',
    entry.actorId ?? null,
    entry.idempotencyKey ?? null,
    entry.at,
  ).one().id

  const paidDelta = entry.kind === 'payout' ? -entry.delta : entry.kind === 'payout_cancel' ? -entry.delta : 0
  sql.exec(
    `INSERT INTO shopkit_affiliate_balances (affiliate_id, total_balance, ready_unpaid, pending_amount, paid_total, updated_at)
     VALUES (?, ?, ?, 0, ?, ?)
     ON CONFLICT (affiliate_id) DO UPDATE SET
       total_balance = excluded.total_balance,
       ready_unpaid = excluded.ready_unpaid,
       paid_total = paid_total + excluded.paid_total,
       updated_at = excluded.updated_at`,
    entry.affiliateId, after, after, paidDelta, entry.at,
  )
  invalidatePayoutReminder(sql)
  return { id, before, after }
}

function orderNetForCommission(sql: SqlStorage, order: CommissionOrderRow): number {
  const discounts = sql.exec<{ product_discount: number; shipping_discount: number }>(
    `SELECT coalesce(sum(CASE WHEN shipping = 0 THEN amount ELSE 0 END), 0) AS product_discount,
            coalesce(sum(CASE WHEN shipping = 1 THEN amount ELSE 0 END), 0) AS shipping_discount
     FROM shopkit_order_discounts WHERE order_id = ?`,
    order.id,
  ).one()
  const itemRefunds = sql.exec<{ n: number }>(
    'SELECT coalesce(sum(refund_amount), 0) AS n FROM shopkit_order_items WHERE order_id = ?',
    order.id,
  ).one().n
  return netOf({
    subtotal: order.subtotal,
    productDiscount: discounts.product_discount,
    shippingCost: order.shipping_cost ?? 0,
    shippingDiscount: discounts.shipping_discount,
    uniqueCode: order.unique_code,
    total: refundableTotalOf(order.total, order.balance_used, order.balance_state) ?? 0,
    refunds: (order.refund_amount ?? 0) + itemRefunds,
  })
}

function orderReadyAtForCommission(sql: SqlStorage, order: CommissionOrderRow, timeZone: string): number | null {
  if (order.paid_at === null) return null
  const arrivalDays = getSetting(sql, 'shopkit.arrivalDays')
  const waitDays = getSetting(sql, 'shopkit.waitDays')
  const deliveredAt = order.shipping_status === 'delivered'
    ? sql.exec<{ at: number | null }>(`SELECT max(at) AS at FROM shopkit_order_events WHERE order_id = ? AND type = 'delivered'`, order.id).one().at
    : null
  const lastShippedAt = order.shipping_status === 'shipped'
    ? sql.exec<{ at: number | null }>('SELECT max(created_at) AS at FROM shopkit_shipments WHERE order_id = ?', order.id).one().at
    : null
  const returnReceivedAt = order.shipping_status === 'return_received'
    ? sql.exec<{ at: number | null }>('SELECT received_at AS at FROM shopkit_returns WHERE order_id = ?', order.id).toArray()[0]?.at ?? null
    : null
  const refundedAt = order.payment_status === 'refunded' && (order.shipping_status === 'unshipped' || order.shipping_status === 'packed' || order.shipping_status === 'partial')
    ? sql.exec<{ at: number | null }>(`SELECT max(at) AS at FROM shopkit_order_events WHERE order_id = ? AND type = 'refunded'`, order.id).one().at
    : null
  const arrived = arrivedDay({
    paymentStatus: order.payment_status,
    shippingStatus: order.shipping_status,
    paidAt: order.paid_at,
    deliveredAt,
    lastShippedAt,
    returnReceivedAt,
    refundedAt,
  }, timeZone, arrivalDays)
  return readyAt(arrived, timeZone, waitDays)
}

/** Per-DO flag so stores with zero affiliate orders pay 0 extra reads per order change. */
const hasAffOrderCache = new WeakMap<SqlStorage, boolean>()
export function markOrderAffiliatePresent(sql: SqlStorage): void {
  hasAffOrderCache.set(sql, true)
}
export function hasAnyOrderAffiliate(sql: SqlStorage): boolean {
  const cached = hasAffOrderCache.get(sql)
  if (cached !== undefined) return cached
  const found = sql.exec('SELECT 1 FROM shopkit_order_affiliates LIMIT 1').toArray().length > 0
  hasAffOrderCache.set(sql, found)
  return found
}

/**
 * Reconciles one order's affiliate commission row and ledger. Returns `false` immediately with 0 rows read when
 * `shopkit_order_affiliates` has no row for the order (so stores without affiliates keep the exact 112/67 baseline).
 */
export function settleCommission(
  sql: SqlStorage,
  orderId: number,
  now = Date.now(),
  opts: { precomputedNet?: number } = {},
): boolean {
  const aff = sql.exec<OrderAffRow>(
    `SELECT order_id, affiliate_id, rate, source, coupon_code, no_commission_reason
     FROM shopkit_order_affiliates WHERE order_id = ?`,
    orderId,
  ).toArray()[0]
  if (!aff) return false

  const order = sql.exec<CommissionOrderRow>(
    `SELECT id, paid_at, payment_status, shipping_status, subtotal, shipping_cost, unique_code, total, balance_used, balance_state, refund_amount
     FROM shopkit_orders WHERE id = ?`,
    orderId,
  ).toArray()[0]
  if (!order) return false

  const existing = sql.exec<ExistingCommissionRow>(
    `SELECT order_id, affiliate_id, rate, source, coupon_code, net, amount, state, staff_cancelled, cancel_reason, ready_at, ready_day, paid_payout_id
     FROM shopkit_commissions WHERE order_id = ?`,
    orderId,
  ).toArray()[0]

  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const net = opts.precomputedNet ?? orderNetForCommission(sql, order)
  const eligible = aff.no_commission_reason === null && !(existing?.staff_cancelled === 1)
  const rawAmount = eligible ? commissionAmountOf(net, aff.rate) : 0
  const everReady = existing !== undefined && existing.ready_day !== null

  let nextReadyAt: number | null = existing?.ready_at ?? null
  let nextReadyDay: string | null = existing?.ready_day ?? null
  let isReadyNow = everReady

  if (eligible && order.paid_at !== null && !everReady) {
    if (existing && existing.ready_at !== null && existing.ready_at <= now) {
      nextReadyAt = existing.ready_at
      isReadyNow = true
    } else {
      // Commission ALWAYS waits for arrival + Masa tunggu (ignores pointsWhen='paid').
      nextReadyAt = orderReadyAtForCommission(sql, order, timeZone)
      isReadyNow = nextReadyAt !== null && nextReadyAt <= now
    }
    if (isReadyNow && nextReadyAt !== null) {
      nextReadyDay = dayIn(nextReadyAt, timeZone)
    }
  } else if (!eligible) {
    nextReadyAt = null
  }

  const { state, cancelReason } = commissionStateOf({
    noCommissionReason: aff.no_commission_reason,
    staffCancelled: existing?.staff_cancelled === 1,
    staffCancelReason: existing?.cancel_reason ?? null,
    paidAt: order.paid_at,
    paymentStatus: order.payment_status,
    paidPayoutId: existing?.paid_payout_id ?? null,
    ready: isReadyNow,
    everReady,
    net,
  })
  const finalAmount = state === 'cancelled' ? 0 : rawAmount

  // Update pending_amount summary delta synchronously
  const oldPending = existing?.state === 'pending' ? existing.amount : 0
  const newPending = state === 'pending' ? finalAmount : 0
  addPendingDelta(sql, aff.affiliate_id, newPending - oldPending, now)

  let wrote = false
  if (!existing) {
    sql.exec(
      `INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, coupon_code, net, amount, state, staff_cancelled, cancel_reason, ready_at, ready_day, paid_payout_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL, ?)`,
      orderId, aff.affiliate_id, aff.rate, aff.source, aff.coupon_code, net, finalAmount, state, cancelReason, nextReadyAt, nextReadyDay, now,
    )
    wrote = true
  } else if (
    existing.net !== net ||
    existing.amount !== finalAmount ||
    existing.state !== state ||
    existing.cancel_reason !== cancelReason ||
    existing.ready_at !== nextReadyAt ||
    existing.ready_day !== nextReadyDay
  ) {
    sql.exec(
      `UPDATE shopkit_commissions
       SET net = ?, amount = ?, state = ?, cancel_reason = ?, ready_at = ?, ready_day = ?, updated_at = ?
       WHERE order_id = ?`,
      net, finalAmount, state, cancelReason, nextReadyAt, nextReadyDay, now, orderId,
    )
    wrote = true
  }

  // Reconcile ledger once the commission has reached ready_day (never before ready, never for own_purchase/reseller/staff_cancelled).
  if (nextReadyDay !== null && aff.no_commission_reason === null && !(existing?.staff_cancelled === 1)) {
    const ledgerSum = sql.exec<{ s: number }>(
      "SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries WHERE order_id = ? AND kind IN ('order', 'order_adjust')",
      orderId,
    ).one().s
    const delta = finalAmount - ledgerSum
    if (delta !== 0) {
      const hasFirst = sql.exec(
        "SELECT 1 FROM shopkit_commission_entries WHERE order_id = ? AND kind = 'order' LIMIT 1",
        orderId,
      ).toArray().length > 0
      postCommission(sql, {
        affiliateId: aff.affiliate_id,
        delta,
        kind: hasFirst ? 'order_adjust' : 'order',
        orderId,
        effectiveDay: hasFirst ? today : nextReadyDay,
        // Adjustments always carry the order's own ready_day so a post-cutoff refund of a new-month order never lowers last month's payout.
        baseDay: nextReadyDay,
        reason: hasFirst ? (finalAmount === 0 ? 'Pesanan direfund penuh' : 'Perubahan nilai pesanan') : 'Komisi order siap dicairkan',
        at: now,
      })
      wrote = true
    }
  }

  return wrote
}

type Failure = { status: 404 | 409 | 422; error: string }

/** Refuses a waiting/pending commission permanently with a reason (5–200 chars). Works even if affiliate is stopped or program is off. */
export function refuseCommission(
  sql: SqlStorage,
  orderId: number,
  actorId: number,
  rawReason: unknown,
  now = Date.now(),
): { ok: true } | FieldErrors | Failure {
  const reason = typeof rawReason === 'string' ? rawReason.trim() : ''
  if (reason.length < AFFILIATE_REASON_MIN || reason.length > AFFILIATE_REASON_MAX) {
    return { errors: { reason: `Isi alasan (${AFFILIATE_REASON_MIN}–${AFFILIATE_REASON_MAX} karakter).` } }
  }
  const exists = sql.exec<{ order_id: number }>('SELECT order_id FROM shopkit_commissions WHERE order_id = ?', orderId).toArray()[0]
  if (!exists) return { status: 404, error: 'Komisi tidak ditemukan.' }

  // First reconcile against `now` so a commission whose ready_at already passed becomes 'ready' instead of being refused late.
  settleCommission(sql, orderId, now)
  const cur = sql.exec<{ affiliate_id: number; state: CommissionState; amount: number; staff_cancelled: number }>(
    'SELECT affiliate_id, state, amount, staff_cancelled FROM shopkit_commissions WHERE order_id = ?',
    orderId,
  ).one()
  if (cur.state === 'cancelled') return { status: 409, error: 'Komisi ini sudah dibatalkan.' }
  if (cur.state === 'ready') return { status: 409, error: 'Komisi ini sudah siap dicairkan dan tidak bisa ditolak.' }
  if (cur.state === 'paid') return { status: 409, error: 'Komisi ini sudah dicairkan.' }

  if (cur.state === 'pending' && cur.amount > 0) addPendingDelta(sql, cur.affiliate_id, -cur.amount, now)
  sql.exec(
    `UPDATE shopkit_commissions
     SET state = 'cancelled', staff_cancelled = 1, amount = 0, cancel_reason = ?, ready_at = NULL, updated_at = ?
     WHERE order_id = ?`,
    reason, now, orderId,
  )
  return { ok: true }
}

/**
 * Staff manual adjustment (`Ubah Komisi`): plus or minus up to Rp10.000.000, reason 5–200 chars, idempotent,
 * optimistic concurrency via `seenBalance`, never below zero. Works for stopped members and while program is off.
 */
export function adjustCommission(
  sql: SqlStorage,
  affiliateId: number,
  actorId: number,
  input: CommissionAdjustInput,
  now = Date.now(),
): { ok: true; balance: CommissionBalanceView; entryId: number } | Failure {
  const aff = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE id = ?', affiliateId).toArray()[0]
  if (!aff) return { status: 404, error: 'Anggota afiliasi tidak ditemukan.' }

  if (input.idempotencyKey) {
    const dup = sql.exec<{ id: number }>(
      'SELECT id FROM shopkit_commission_entries WHERE idempotency_key = ? AND affiliate_id = ?',
      input.idempotencyKey, affiliateId,
    ).toArray()[0]
    if (dup) return { ok: true, balance: commissionBalanceOf(sql, affiliateId), entryId: dup.id }
  }

  const cur = commissionBalanceOf(sql, affiliateId)
  if (input.seenBalance !== cur.total) {
    return { status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
  }
  if (cur.total + input.delta < 0) {
    return { status: 422, error: 'Komisi yang belum dicairkan tidak cukup.' }
  }

  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const posted = postCommission(sql, {
    affiliateId,
    delta: input.delta,
    kind: 'staff',
    effectiveDay: today,
    // Minus lowers the next payout immediately; plus counts for the month after.
    baseDay: input.delta < 0 ? '0000-01-01' : today,
    reason: input.reason,
    actorId,
    idempotencyKey: input.idempotencyKey ?? null,
    at: now,
  })
  return { ok: true, balance: commissionBalanceOf(sql, affiliateId), entryId: posted.id }
}

/** O(1) due timestamp check for the Durable Object alarm. Returns null when nothing is waiting. */
export function commissionDue(sql: SqlStorage, now = Date.now()): number | null {
  const job = sql.exec<{ next_at: number | null }>(
    "SELECT next_at FROM shopkit_commission_jobs WHERE kind = 'ready'",
  ).toArray()[0]
  // O1: while a paced job waits for its next slot, that timestamp alone counts (ignore past ready_at values).
  if (job) return job.next_at !== null && job.next_at > now ? job.next_at : job.next_at ?? now
  return sql.exec<{ at: number | null }>(
    "SELECT min(ready_at) AS at FROM shopkit_commissions WHERE state = 'pending' AND ready_at IS NOT NULL",
  ).one().at
}

/** Promotes pending commissions whose `ready_at <= now` in paced batches (200/step, 1 min apart, max 3,000/day). */
export function runCommissionAlarm(sql: SqlStorage, now = Date.now()): number {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const job = sql.exec<{ day: string | null; done_today: number; next_at: number | null }>(
    "SELECT day, done_today, next_at FROM shopkit_commission_jobs WHERE kind = 'ready'",
  ).toArray()[0]
  if (job?.next_at != null && job.next_at > now) return 0

  const doneToday = job?.day === today ? job.done_today : 0
  const remaining = Math.max(0, ALARM_DAILY_LIMIT - doneToday)
  if (remaining <= 0) {
    const tomorrow = dayStart(addDays(today, 1), timeZone)
    sql.exec(
      `INSERT INTO shopkit_commission_jobs (kind, day, done_today, next_at) VALUES ('ready', ?, ?, ?)
       ON CONFLICT (kind) DO UPDATE SET day = excluded.day, done_today = excluded.done_today, next_at = excluded.next_at`,
      today, doneToday, tomorrow,
    )
    return 0
  }

  const limit = Math.min(ALARM_BATCH, remaining)
  const rows = sql.exec<{ order_id: number }>(
    "SELECT order_id FROM shopkit_commissions WHERE state = 'pending' AND ready_at IS NOT NULL AND ready_at <= ? ORDER BY ready_at ASC, order_id ASC LIMIT ?",
    now, limit,
  ).toArray()
  if (!rows.length) {
    if (job) sql.exec("DELETE FROM shopkit_commission_jobs WHERE kind = 'ready'")
    return 0
  }

  for (const r of rows) settleCommission(sql, r.order_id, now)
  const nextDone = doneToday + rows.length
  if (rows.length < limit) {
    sql.exec("DELETE FROM shopkit_commission_jobs WHERE kind = 'ready'")
  } else {
    const nextAt = nextDone >= ALARM_DAILY_LIMIT ? dayStart(addDays(today, 1), timeZone) : now + ALARM_STEP_GAP_MS
    sql.exec(
      `INSERT INTO shopkit_commission_jobs (kind, day, done_today, next_at) VALUES ('ready', ?, ?, ?)
       ON CONFLICT (kind) DO UPDATE SET day = excluded.day, done_today = excluded.done_today, next_at = excluded.next_at`,
      today, nextDone, nextAt,
    )
  }
  return rows.length
}

/** Blocks customer deletion while their affiliate account has waiting/pending commissions or a non-zero ledger balance (TC-63, O2). */
export function affiliateDeleteBlockReason(sql: SqlStorage, customerId: number): string | null {
  const aff = sql.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE customer_id = ?', customerId).toArray()[0]
  if (!aff) return null
  const waiting = sql.exec(
    "SELECT 1 FROM shopkit_commissions WHERE affiliate_id = ? AND state IN ('waiting_payment', 'pending') LIMIT 1",
    aff.id,
  ).toArray().length > 0
  if (waiting) {
    return 'Pelanggan ini masih punya komisi afiliasi yang menunggu. Tunggu sampai selesai atau tolak dulu di tab Komisi.'
  }
  const bal = commissionBalanceOf(sql, aff.id)
  if (bal.total !== 0) {
    return `Pelanggan ini masih punya saldo komisi afiliasi ${rupiah(bal.total)}. Cairkan dulu atau Ubah Komisi ke Rp0 dengan alasan.`
  }
  return null
}

/** Lists commissions for Pelanggan > Afiliasi > Komisi using trigger-maintained counts (zero full-table scan). */
export function listCommissions(
  sql: SqlStorage,
  opts: { state?: string; affiliateCode?: string; page?: number; includeBuyer: boolean },
): { items: CommissionItemView[]; total: number; counts: Record<CommissionState, number>; page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const offset = (page - 1) * PAGE_SIZE
  const validStates = new Set<CommissionState>(['waiting_payment', 'pending', 'ready', 'paid', 'cancelled'])
  const state = opts.state && validStates.has(opts.state as CommissionState) ? (opts.state as CommissionState) : 'all'

  const counts: Record<CommissionState, number> = { waiting_payment: 0, pending: 0, ready: 0, paid: 0, cancelled: 0 }
  for (const r of sql.exec<{ state: CommissionState; n: number }>('SELECT state, n FROM shopkit_commission_counts').toArray()) {
    counts[r.state] = r.n
  }

  let affId: number | null = null
  if (opts.affiliateCode?.trim()) {
    const found = sql.exec<{ id: number }>(
      'SELECT id FROM shopkit_affiliates WHERE code = ?',
      opts.affiliateCode.trim().toUpperCase(),
    ).toArray()[0]
    if (!found) return { items: [], total: 0, counts, page, pageSize: PAGE_SIZE }
    affId = found.id
  }

  let total = 0
  let rows: {
    order_id: number; order_number: string; affiliate_id: number; affiliate_code: string; affiliate_name: string | null
    rate: number; source: 'link' | 'coupon'; coupon_code: string | null; net: number; amount: number
    state: CommissionState; cancel_reason: string | null; ready_day: string | null; paid_payout_id: number | null; updated_at: number
    buyer_name: string; buyer_region: string
  }[] = []

  const selectCols = `mc.order_id, o.number AS order_number, mc.affiliate_id, a.code AS affiliate_code,
    CASE WHEN c.id IS NULL THEN NULL ELSE trim(c.first_name || ' ' || c.last_name) END AS affiliate_name,
    mc.rate, mc.source, mc.coupon_code, mc.net, mc.amount, mc.state, mc.cancel_reason, mc.ready_day, mc.paid_payout_id, mc.updated_at,
    o.name AS buyer_name, o.region_label AS buyer_region`

  if (affId === null) {
    total = state === 'all' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[state]
    rows = state === 'all'
      ? sql.exec<typeof rows[number]>(
        `SELECT ${selectCols} FROM shopkit_commissions mc
         JOIN shopkit_orders o ON o.id = mc.order_id
         JOIN shopkit_affiliates a ON a.id = mc.affiliate_id
         LEFT JOIN shopkit_customers c ON c.id = a.customer_id
         ORDER BY mc.order_id DESC LIMIT ? OFFSET ?`,
        PAGE_SIZE, offset,
      ).toArray()
      : sql.exec<typeof rows[number]>(
        `SELECT ${selectCols} FROM shopkit_commissions mc INDEXED BY shopkit_commissions_state_order
         JOIN shopkit_orders o ON o.id = mc.order_id
         JOIN shopkit_affiliates a ON a.id = mc.affiliate_id
         LEFT JOIN shopkit_customers c ON c.id = a.customer_id
         WHERE mc.state = ? ORDER BY mc.order_id DESC LIMIT ? OFFSET ?`,
        state, PAGE_SIZE, offset,
      ).toArray()
  } else {
    total = state === 'all'
      ? sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_commissions WHERE affiliate_id = ?', affId).one().n
      : sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_commissions WHERE affiliate_id = ? AND state = ?', affId, state).one().n
    rows = state === 'all'
      ? sql.exec<typeof rows[number]>(
        `SELECT ${selectCols} FROM shopkit_commissions mc INDEXED BY shopkit_commissions_aff_order
         JOIN shopkit_orders o ON o.id = mc.order_id
         JOIN shopkit_affiliates a ON a.id = mc.affiliate_id
         LEFT JOIN shopkit_customers c ON c.id = a.customer_id
         WHERE mc.affiliate_id = ? ORDER BY mc.order_id DESC LIMIT ? OFFSET ?`,
        affId, PAGE_SIZE, offset,
      ).toArray()
      : sql.exec<typeof rows[number]>(
        `SELECT ${selectCols} FROM shopkit_commissions mc INDEXED BY shopkit_commissions_aff_state
         JOIN shopkit_orders o ON o.id = mc.order_id
         JOIN shopkit_affiliates a ON a.id = mc.affiliate_id
         LEFT JOIN shopkit_customers c ON c.id = a.customer_id
         WHERE mc.affiliate_id = ? AND mc.state = ? ORDER BY mc.order_id DESC LIMIT ? OFFSET ?`,
        affId, state, PAGE_SIZE, offset,
      ).toArray()
  }

  return {
    items: rows.map((r) => ({
      orderId: r.order_id,
      orderNumber: r.order_number,
      affiliateId: r.affiliate_id,
      affiliateCode: r.affiliate_code,
      affiliateName: r.affiliate_name,
      rate: r.rate,
      source: r.source,
      couponCode: r.coupon_code,
      net: r.net,
      amount: r.amount,
      state: r.state,
      cancelReason: r.cancel_reason,
      readyDay: r.ready_day,
      updatedAt: r.updated_at,
      ...(opts.includeBuyer ? { buyerName: r.buyer_name, buyerRegion: r.buyer_region } : {}),
      ...(r.state === 'paid' && r.paid_payout_id !== null
        ? {
          adjustedAfterPayout: sql.exec(
            `SELECT 1 FROM shopkit_commission_entries e
             JOIN shopkit_affiliate_payouts p ON p.id = ?
             WHERE e.order_id = ? AND e.kind = 'order_adjust' AND e.delta < 0 AND e.at >= p.created_at LIMIT 1`,
            r.paid_payout_id, r.order_id,
          ).toArray().length > 0,
        }
        : {}),
    })),
    total,
    counts,
    page,
    pageSize: PAGE_SIZE,
  }
}

/** Reads one affiliate's commission balance and paged ledger entries (including Ubah Komisi 'Penyesuaian' rows). */
export function affiliateCommissionEntries(
  sql: SqlStorage,
  affiliateId: number,
  page = 1,
): { balance: CommissionBalanceView; items: CommissionEntryView[]; total: number; page: number; pageSize: number } | null {
  if (!sql.exec('SELECT 1 FROM shopkit_affiliates WHERE id = ?', affiliateId).toArray().length) return null
  const p = Math.max(1, Math.floor(page))
  const offset = (p - 1) * PAGE_SIZE
  const total = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_commission_entries WHERE affiliate_id = ?', affiliateId).one().n
  const rows = sql.exec<{
    id: number; order_id: number | null; order_number: string | null; delta: number; after: number
    kind: CommissionEntryKind; effective_day: string; base_day: string | null; reason: string; actor: string | null; at: number
  }>(
    `SELECT e.id, e.order_id, o.number AS order_number, e.delta, e.after, e.kind, e.effective_day, e.base_day, e.reason, u.username AS actor, e.at
     FROM shopkit_commission_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.affiliate_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    affiliateId, PAGE_SIZE, offset,
  ).toArray()
  return {
    balance: commissionBalanceOf(sql, affiliateId),
    items: rows.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      orderNumber: r.order_number,
      delta: r.delta,
      after: r.after,
      kind: r.kind,
      effectiveDay: r.effective_day,
      baseDay: r.base_day,
      reason: r.reason,
      actor: r.actor,
      at: r.at,
    })),
    total,
    page: p,
    pageSize: PAGE_SIZE,
  }
}

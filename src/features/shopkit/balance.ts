// Paket B Stage 2: Saldo Pelanggan (Durable Object only).
// All ledger writes go strictly through `ledger.ts` (`postBalance`).
// Balance expires per PADG 32/2025 art. 47 (2) d: one `valid_until` per customer in the store's time zone,
// extended by every credit, never shortened, paused while Saldo Pelanggan is off.
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting, putSetting } from '@/features/settings/server'
import {
  BALANCE_ADJUST_MAX,
  BALANCE_EXPIRING_DAYS,
  BALANCE_MONTHS_DEFAULT,
  BALANCE_MONTHS_MAX,
  BALANCE_MONTHS_MIN,
  BALANCE_REENABLE_MIN_DAYS,
  effectiveBalanceAmount,
  formatBalanceDate,
  isBalanceExpired,
  type AdjustBalanceInput,
  type BalanceCustomerRow,
  type BalanceEntryKind,
  type BalanceMonthlyRow,
  type BalanceOverview,
  type BalanceReconcileResult,
  type BalanceSettingsView,
  type CustomerBalanceEntry,
  type CustomerBalanceView,
  type StoreBalanceEntry,
  type StoreBalanceView,
} from './balance-contract'
import { validEmail } from './customer'
import { rupiah } from './format'
import { postBalance } from './ledger'
import { queueBalanceMail, sendsEmail } from './notifications'
import { addDays, dayIn, dayStart } from './report'
import { customerSessionOf } from './rewards'

const PAGE_SIZE = 20
const ADJUST_LIMIT_PER_15M = 10
const EXPIRE_BATCH = 200
const EXPIRE_WARN_BATCH = 50
const EXPIRE_WARN_SCAN = 200

export const balanceEnabled = (sql: SqlStorage): boolean => !!getSetting(sql, 'shopkit.balance')
export const balanceAllowPartial = (sql: SqlStorage): boolean => getSetting(sql, 'shopkit.balancePartial') !== false

export const ORDER_BALANCE_BLOCK_MSG = 'Order yang memakai saldo belum bisa diubah atau direfund di versi ini.'
export const ORDER_BALANCE_RECLAIM_ERROR = 'Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi.'

export function balanceMonths(sql: SqlStorage): number {
  const raw = Number(getSetting(sql, 'shopkit.balanceMonths'))
  if (!Number.isInteger(raw)) return BALANCE_MONTHS_DEFAULT
  return Math.min(BALANCE_MONTHS_MAX, Math.max(BALANCE_MONTHS_MIN, raw))
}

export function balanceOrigin(sql: SqlStorage): string | null {
  const own = (getSetting(sql, 'shopkit.balanceOrigin') ?? '').trim()
  if (own) return own
  const pts = (getSetting(sql, 'shopkit.pointsOrigin') ?? '').trim()
  if (pts) return pts
  const fromOrder = sql.exec<{ origin: string | null }>(
    "SELECT origin FROM shopkit_orders WHERE origin IS NOT NULL AND origin <> '' ORDER BY id DESC LIMIT 1",
  ).toArray()[0]?.origin
  return fromOrder ? fromOrder.trim() : null
}

/** Single shared read helper: effective usable balance right now (0 once past `valid_until` while enabled). */
export function effectiveBalanceOf(sql: SqlStorage, customerId: number, today: string): number {
  const row = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    customerId,
  ).toArray()[0]
  if (!row) return 0
  return effectiveBalanceAmount(row.amount, row.valid_until, today, balanceEnabled(sql))
}

/** Books Hangus for a customer's expired unswept balance (used before customer deletion so totals stay exact). */
export function expireCustomerBalanceIfNeeded(sql: SqlStorage, customerId: number, now = Date.now()): number {
  const enabled = balanceEnabled(sql)
  if (!enabled) return 0
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const row = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    customerId,
  ).toArray()[0]
  if (!row || row.amount <= 0 || !isBalanceExpired(row.valid_until, today, true)) return 0
  postBalance(sql, {
    customerId,
    delta: -row.amount,
    kind: 'expire',
    reason: 'Saldo kedaluwarsa',
    actorId: null,
    at: now,
  })
  return row.amount
}

function expiring30Summary(sql: SqlStorage, today: string, enabled: boolean): { count: number; amount: number } {
  if (!enabled) return { count: 0, amount: 0 }
  const until = addDays(today, BALANCE_EXPIRING_DAYS)
  const row = sql.exec<{ count: number; amount: number }>(
    `SELECT count(*) AS count, coalesce(sum(amount), 0) AS amount
     FROM shopkit_customer_balances
     WHERE amount > 0 AND valid_until IS NOT NULL AND valid_until >= ? AND valid_until <= ?`,
    today, until,
  ).one()
  return { count: row.count, amount: row.amount }
}

export function balanceSettings(sql: SqlStorage, now = Date.now()): BalanceSettingsView {
  const enabled = balanceEnabled(sql)
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const row = sql.exec<{ total_held: number; customer_count: number }>(
    'SELECT total_held, customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  return {
    enabled,
    allowPartial: balanceAllowPartial(sql),
    months: balanceMonths(sql),
    today,
    totalHeld: row?.total_held ?? 0,
    customerCount: row?.customer_count ?? 0,
    expiring30: expiring30Summary(sql, today, enabled),
  }
}

export function saveBalanceSettings(
  sql: SqlStorage,
  actorId: number,
  enabled: boolean,
  months?: number,
  origin = '',
  now = Date.now(),
  allowPartial?: boolean,
): BalanceSettingsView {
  const prevEnabled = balanceEnabled(sql)
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  putSetting(sql, 'shopkit.balance', enabled, actorId)
  if (typeof allowPartial === 'boolean') putSetting(sql, 'shopkit.balancePartial', allowPartial, actorId)
  if (typeof months === 'number' && Number.isInteger(months) && months >= BALANCE_MONTHS_MIN && months <= BALANCE_MONTHS_MAX) {
    putSetting(sql, 'shopkit.balanceMonths', months, actorId)
  }
  const cleanOrigin = origin.trim()
  if (cleanOrigin) putSetting(sql, 'shopkit.balanceOrigin', cleanOrigin, actorId)

  // Re-enabling gives every positive balance at least 30 more days (and avoids same-day spam email).
  if (!prevEnabled && enabled) {
    const floorDay = addDays(today, BALANCE_REENABLE_MIN_DAYS)
    sql.exec(
      `UPDATE shopkit_customer_balances
       SET valid_until = ?, last_credit_day = ?, updated_at = ?
       WHERE amount > 0 AND (valid_until IS NULL OR valid_until < ?)`,
      floorDay, today, now, floorDay,
    )
    sql.exec('UPDATE shopkit_balance_alarm SET warn_pass_day = NULL, warn_after_day = NULL, warn_after_id = 0, warn_done_day = NULL WHERE id = 1')
  }
  return balanceSettings(sql, now)
}

/** Whether any customer still holds a positive balance (O(1) summary read). */
export function hasPositiveBalance(sql: SqlStorage): boolean {
  const row = sql.exec<{ customer_count: number }>(
    'SELECT customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  return (row?.customer_count ?? 0) > 0
}

/** O(1) check whether any order ever used customer balance (for showing `Saldo` in list/report method filters). */
export function hasBalanceEverUsed(sql: SqlStorage): boolean {
  return sql.exec("SELECT 1 FROM shopkit_balance_monthly WHERE kind = 'order_pay' LIMIT 1").toArray().length > 0
}

/** Exact deletion refusal reason when a customer holds an active positive balance or an open order holding a balance, else null. */
export function balanceDeleteBlockReason(sql: SqlStorage, customerId: number, now = Date.now()): string | null {
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const amount = effectiveBalanceOf(sql, customerId, today)
  if (amount > 0) return `Pelanggan ini masih punya saldo ${rupiah(amount)}. Selesaikan dulu.`
  const held = sql.exec<{ number: string }>(
    `SELECT number FROM shopkit_orders
     WHERE customer_id = ? AND balance_state = 'held'
       AND payment_status IN ('unpaid', 'confirmable', 'awaiting_shipping_cost', 'processing', 'cod', 'refund_requested')
     LIMIT 1`,
    customerId,
  ).toArray()[0]
  if (held) return `Pelanggan ini masih punya pesanan (#${held.number}) yang memakai saldo. Selesaikan dulu.`
  return null
}

export const ORDER_CANCEL_REFUND_SPENT_ERROR = 'Saldo pelanggan sudah dipakai, jadi refund tidak bisa dibatalkan.'
export const ORDER_CANCEL_REFUND_DELETED_ERROR = 'Akun pelanggan sudah dihapus, jadi refund saldo tidak bisa dibatalkan.'

/** Credits the balance portion of a mixed-order refund (or PO product refund). Runs even while Saldo Pelanggan is off. */
export function returnBalanceRefund(
  sql: SqlStorage,
  orderId: number,
  customerId: number | null,
  amount: number,
  reason: string,
  actorId: number | null,
  now: number,
): void {
  if (amount <= 0 || customerId === null) return
  postBalance(sql, { customerId, delta: amount, kind: 'refund', orderId, reason, actorId, at: now })
}

/** Re-debits the balance portion when staff presses Batalkan Refund (order or PO product). */
export function reclaimBalanceRefund(
  sql: SqlStorage,
  orderId: number,
  orderNumber: string,
  customerId: number | null,
  amount: number,
  actorId: number | null,
  now: number,
): { ok: true } | { ok: false; error: string } {
  if (amount <= 0) return { ok: true }
  if (customerId === null) return { ok: false, error: ORDER_CANCEL_REFUND_DELETED_ERROR }
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  if (effectiveBalanceOf(sql, customerId, today) < amount) {
    return { ok: false, error: ORDER_CANCEL_REFUND_SPENT_ERROR }
  }
  postBalance(sql, { customerId, delta: -amount, kind: 'order_pay', orderId, reason: `Pembatalan refund pesanan #${orderNumber}`, actorId, at: now })
  return { ok: true }
}

/**
 * Single door to take balance when creating an order (inside checkout's transaction).
 * Enforces `balance_used` & `balance_state = 'held'` synchronously.
 */
export function holdOrderBalance(
  sql: SqlStorage,
  orderId: number,
  orderNumber: string,
  customerId: number,
  amount: number,
  full: boolean,
  now: number,
): void {
  if (amount <= 0) return
  postBalance(sql, {
    customerId,
    delta: -amount,
    kind: 'order_pay',
    orderId,
    reason: `Pembayaran pesanan #${orderNumber}`,
    actorId: null,
    at: now,
  })
  sql.exec(
    "UPDATE shopkit_orders SET balance_used = ?, balance_state = 'held', balance_full = ? WHERE id = ?",
    amount, full ? 1 : 0, orderId,
  )
}

/**
 * Single idempotent door to return a held order balance (cancel, reject, expire, COD return).
 * Keyed strictly by `shopkit_orders.balance_state = 'held'`, never by scanning ledger rows.
 * Still runs while Saldo Pelanggan is off (SPEC: "returns to it go on").
 */
export function returnOrderBalance(
  sql: SqlStorage,
  orderId: number,
  reason: string,
  actorId: number | null,
  now: number,
): number {
  const order = sql.exec<{ id: number; number: string; customer_id: number | null; balance_used: number; balance_state: string }>(
    'SELECT id, number, customer_id, balance_used, balance_state FROM shopkit_orders WHERE id = ?',
    orderId,
  ).toArray()[0]
  if (!order || order.balance_used <= 0 || order.balance_state !== 'held' || order.customer_id === null) return 0
  const changed = sql.exec(
    "UPDATE shopkit_orders SET balance_state = 'returned' WHERE id = ? AND balance_state = 'held' RETURNING id",
    order.id,
  ).toArray()
  if (!changed.length) return 0
  postBalance(sql, {
    customerId: order.customer_id,
    delta: order.balance_used,
    kind: 'order_return',
    orderId: order.id,
    reason,
    actorId,
    at: now,
  })
  sql.exec(
    'INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)',
    order.id, 'balance_returned', `${rupiah(order.balance_used)}: ${reason}`, actorId, now,
  )
  return order.balance_used
}

/**
 * Single idempotent door to re-take a returned order balance on a late payment (Duitku callback or staff Tandai Terbayar).
 * Returns `{ ok: false, error }` when the balance was spent or expired since it went back.
 */
export function reclaimOrderBalance(
  sql: SqlStorage,
  orderId: number,
  actorId: number | null,
  now: number,
): { ok: true; reclaimed: number } | { ok: false; error: string } {
  const order = sql.exec<{ id: number; number: string; customer_id: number | null; balance_used: number; balance_state: string }>(
    'SELECT id, number, customer_id, balance_used, balance_state FROM shopkit_orders WHERE id = ?',
    orderId,
  ).toArray()[0]
  if (!order || order.balance_used <= 0 || order.balance_state !== 'returned') return { ok: true, reclaimed: 0 }
  if (order.customer_id === null) return { ok: false, error: ORDER_BALANCE_RECLAIM_ERROR }
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  if (effectiveBalanceOf(sql, order.customer_id, today) < order.balance_used) {
    return { ok: false, error: ORDER_BALANCE_RECLAIM_ERROR }
  }
  const changed = sql.exec(
    "UPDATE shopkit_orders SET balance_state = 'held' WHERE id = ? AND balance_state = 'returned' RETURNING id",
    order.id,
  ).toArray()
  if (!changed.length) return { ok: true, reclaimed: 0 }
  postBalance(sql, {
    customerId: order.customer_id,
    delta: -order.balance_used,
    kind: 'order_pay',
    orderId: order.id,
    reason: `Pembayaran ulang pesanan #${order.number}`,
    actorId,
    at: now,
  })
  sql.exec(
    'INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)',
    order.id, 'balance_reclaimed', rupiah(order.balance_used), actorId, now,
  )
  return { ok: true, reclaimed: order.balance_used }
}

/**
 * Apps > Saldo Pelanggan overview: O(1) totals + paged customers with balance > 0 (partial index)
 * + expiring in 30 days (partial index) + recent monthly in/out by kind. Zero full ledger scans.
 */
export function balanceOverview(sql: SqlStorage, opts: { page?: number; size?: number } = {}, now = Date.now()): BalanceOverview {
  const base = balanceSettings(sql, now)
  const page = Math.max(1, Math.floor(opts.page ?? 1))
  const size = Math.min(50, Math.max(1, Math.floor(opts.size ?? PAGE_SIZE)))
  const offset = (page - 1) * size
  const items = sql.exec<{ code: string; first_name: string; last_name: string; email: string; amount: number; valid_until: string | null; updated_at: number }>(
    `SELECT c.code, c.first_name, c.last_name, c.email, b.amount, b.valid_until, b.updated_at
     FROM shopkit_customer_balances b
     JOIN shopkit_customers c ON c.id = b.customer_id
     WHERE b.amount > 0
     ORDER BY b.amount DESC, b.customer_id ASC
     LIMIT ? OFFSET ?`,
    size, offset,
  ).toArray().map<BalanceCustomerRow>((r) => ({
    code: r.code,
    name: `${r.first_name} ${r.last_name}`.trim() || r.email || r.code,
    email: r.email,
    amount: r.amount,
    validUntil: r.valid_until,
    updatedAt: r.updated_at,
  }))
  const monthly = sql.exec<{ month: string; kind: BalanceEntryKind; in_amount: number; out_amount: number }>(
    `SELECT month, kind, in_amount, out_amount
     FROM shopkit_balance_monthly
     ORDER BY month DESC, kind ASC
     LIMIT 120`,
  ).toArray().map<BalanceMonthlyRow>((r) => ({
    month: r.month,
    kind: r.kind,
    inAmount: r.in_amount,
    outAmount: r.out_amount,
  }))
  return {
    ...base,
    customers: { items, total: base.customerCount, page, pageSize: size },
    monthly,
  }
}

/**
 * Cocokkan: read-only full verification of `shopkit_balance_entries` against `shopkit_customer_balances`,
 * `shopkit_balance_totals`, and `shopkit_balance_monthly`. Changes nothing and names every difference found.
 */
export function reconcileBalances(sql: SqlStorage): BalanceReconcileResult {
  const differences: string[] = []
  const running = new Map<number, number>()
  const monthlyCalc = new Map<string, { inAmount: number; outAmount: number }>()
  let checkedEntries = 0
  let allDeltaSum = 0

  const entries = sql.exec<{ id: number; customer_id: number | null; delta: number; after: number; kind: BalanceEntryKind; month: string; at: number }>(
    'SELECT id, customer_id, delta, after, kind, month, at FROM shopkit_balance_entries ORDER BY id ASC',
  ).toArray()

  for (const e of entries) {
    checkedEntries++
    allDeltaSum += e.delta
    if (e.customer_id !== null) {
      const next = (running.get(e.customer_id) ?? 0) + e.delta
      if (next !== e.after) {
        differences.push(`Catatan #${e.id} (pelanggan #${e.customer_id}): saldo tertulis ${rupiah(e.after)}, hitungan ${rupiah(next)}.`)
      }
      running.set(e.customer_id, e.after)
    }
    const key = `${e.month}|${e.kind}`
    const bucket = monthlyCalc.get(key) ?? { inAmount: 0, outAmount: 0 }
    if (e.delta > 0) bucket.inAmount += e.delta
    else bucket.outAmount += -e.delta
    monthlyCalc.set(key, bucket)
  }

  // Compare every customer summary row against the ledger.
  const summaryRows = sql.exec<{ customer_id: number; code: string | null; amount: number }>(
    `SELECT b.customer_id, c.code, b.amount
     FROM shopkit_customer_balances b
     LEFT JOIN shopkit_customers c ON c.id = b.customer_id`,
  ).toArray()
  const summaryMap = new Map<number, number>()
  let summarySum = 0
  let positiveCount = 0
  for (const row of summaryRows) {
    summaryMap.set(row.customer_id, row.amount)
    summarySum += row.amount
    if (row.amount > 0) positiveCount++
    const ledgerAmt = running.get(row.customer_id) ?? 0
    if (row.amount !== ledgerAmt) {
      const label = row.code ?? `#${row.customer_id}`
      differences.push(`Pelanggan ${label}: ringkasan ${rupiah(row.amount)}, buku besar ${rupiah(ledgerAmt)}.`)
    }
  }
  for (const [custId, ledgerAmt] of running) {
    if (!summaryMap.has(custId) && ledgerAmt !== 0) {
      differences.push(`Pelanggan #${custId}: buku besar ${rupiah(ledgerAmt)}, baris ringkasan tidak ada.`)
    }
  }

  // Compare global totals row.
  const totals = sql.exec<{ total_held: number; customer_count: number }>(
    'SELECT total_held, customer_count FROM shopkit_balance_totals WHERE id = 1',
  ).toArray()[0]
  if (!totals) {
    differences.push('Baris total saldo tidak ditemukan.')
  } else {
    if (totals.total_held !== summarySum) {
      differences.push(`Total saldo tertulis ${rupiah(totals.total_held)}, jumlah ringkasan ${rupiah(summarySum)}.`)
    }
    if (totals.total_held !== allDeltaSum) {
      differences.push(`Total saldo tertulis ${rupiah(totals.total_held)}, jumlah seluruh catatan ${rupiah(allDeltaSum)}.`)
    }
    if (totals.customer_count !== positiveCount) {
      differences.push(`Jumlah pelanggan bersaldo tertulis ${totals.customer_count}, hitungan ${positiveCount}.`)
    }
  }

  // Compare monthly summary table.
  const monthlyRows = sql.exec<{ month: string; kind: BalanceEntryKind; in_amount: number; out_amount: number }>(
    'SELECT month, kind, in_amount, out_amount FROM shopkit_balance_monthly',
  ).toArray()
  const monthlyMap = new Map<string, { inAmount: number; outAmount: number }>()
  for (const m of monthlyRows) {
    const key = `${m.month}|${m.kind}`
    monthlyMap.set(key, { inAmount: m.in_amount, outAmount: m.out_amount })
    const expected = monthlyCalc.get(key) ?? { inAmount: 0, outAmount: 0 }
    if (m.in_amount !== expected.inAmount || m.out_amount !== expected.outAmount) {
      differences.push(`Bulan ${m.month} (${m.kind}): ringkasan +${rupiah(m.in_amount)}/−${rupiah(m.out_amount)}, hitungan +${rupiah(expected.inAmount)}/−${rupiah(expected.outAmount)}.`)
    }
  }
  for (const [key, expected] of monthlyCalc) {
    if (!monthlyMap.has(key) && (expected.inAmount > 0 || expected.outAmount > 0)) {
      const [month, kind] = key.split('|')
      differences.push(`Bulan ${month} (${kind}): catatan ada (+${rupiah(expected.inAmount)}/−${rupiah(expected.outAmount)}), ringkasan tidak ada.`)
    }
  }

  const checkedCustomers = new Set([...running.keys(), ...summaryMap.keys()]).size
  return { ok: differences.length === 0, checkedCustomers, checkedEntries, differences }
}

/** Admin Customer Detail Saldo card data (effective balance, validUntil, paginated history 20/page). */
export function customerBalance(sql: SqlStorage, code: string, page = 1, now = Date.now()): CustomerBalanceView | null {
  const c = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE code = ?', code).toArray()[0]
  if (!c) return null
  const enabled = balanceEnabled(sql)
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const bal = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    c.id,
  ).toArray()[0]
  const amount = bal ? effectiveBalanceAmount(bal.amount, bal.valid_until, today, enabled) : 0
  const validUntil = amount > 0 ? (bal?.valid_until ?? null) : null
  const safePage = Math.max(1, Math.floor(page))
  const total = sql.exec<{ n: number }>(
    'SELECT count(*) AS n FROM shopkit_balance_entries WHERE customer_id = ?',
    c.id,
  ).one().n
  const items = sql.exec<{
    id: number; delta: number; after: number; kind: BalanceEntryKind; order_number: string | null; reason: string; actor: string | null; at: number
  }>(
    `SELECT e.id, e.delta, e.after, e.kind, o.number AS order_number, e.reason,
            CASE WHEN u.display_name <> '' THEN u.display_name ELSE u.username END AS actor, e.at
     FROM shopkit_balance_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    c.id, PAGE_SIZE, (safePage - 1) * PAGE_SIZE,
  ).toArray().map<CustomerBalanceEntry>((r) => ({
    id: r.id,
    delta: r.delta,
    after: r.after,
    kind: r.kind,
    orderNumber: r.order_number,
    reason: r.reason,
    actor: r.actor,
    at: r.at,
  }))
  return {
    enabled,
    months: balanceMonths(sql),
    today,
    canHoldBalance: c.type === 'login',
    amount,
    validUntil,
    history: { items, total, page: safePage, pageSize: PAGE_SIZE },
  }
}

/**
 * Staff Ubah Saldo: atomic check-and-write inside a single Durable Object transaction.
 * Refuses when balance feature is off, customer cannot sign in, seen balance changed, or result < 0.
 * If the customer's stored balance already expired before the alarm swept it, a credit books Hangus first.
 * Rate-limited to 10 changes per customer in 15 minutes.
 */
export function adjustBalance(
  storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>,
  actorId: number,
  code: string,
  input: AdjustBalanceInput,
  origin: string,
  now = Date.now(),
): { ok: true; amount: number; validUntil: string | null; expiredAmount: number; entryId: number; mailQueued: boolean } | { status: 409 | 429; error: string } | { errors: Record<string, string> } | null {
  return storage.transactionSync(() => {
    const { sql } = storage
    if (!balanceEnabled(sql)) {
      return { status: 409, error: 'Saldo Pelanggan sedang dimatikan.' }
    }
    const c = sql.exec<{ id: number; type: string }>('SELECT id, type FROM shopkit_customers WHERE code = ?', code).toArray()[0]
    if (!c) return null
    if (c.type !== 'login') {
      return { status: 409, error: 'Saldo hanya untuk pelanggan yang bisa login.' }
    }
    const delta = input.direction === 'add' ? input.amount : -input.amount
    if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > BALANCE_ADJUST_MAX) {
      return { errors: { amount: 'Isi jumlah antara Rp1 sampai Rp10.000.000.' } }
    }
    const timeZone = getSetting(sql, 'shopkit.timezone')
    const today = dayIn(now, timeZone)
    const current = effectiveBalanceOf(sql, c.id, today)
    if (current !== input.seen) {
      return { status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' }
    }
    if (current + delta < 0) {
      return { status: 409, error: 'Saldo tidak cukup.' }
    }
    const limited = reserveAttemptKeys(sql, [[`shopkit:balance:${c.id}`, ADJUST_LIMIT_PER_15M]])
    if (limited) return { status: 429, error: limited.error }

    const cleanOrigin = origin.trim()
    if (cleanOrigin) putSetting(sql, 'shopkit.balanceOrigin', cleanOrigin, actorId)

    const entry = postBalance(sql, {
      customerId: c.id,
      delta,
      kind: 'staff',
      reason: input.reason,
      actorId,
      at: now,
    })
    let mailQueued = false
    if (delta > 0) {
      const mailOrigin = cleanOrigin || balanceOrigin(sql) || ''
      if (mailOrigin) {
        mailQueued = queueBalanceMail(sql, 'balance_added', c.id, mailOrigin, {
          balance_amount: rupiah(delta),
          balance_after: rupiah(entry.after),
          balance_valid_until: entry.validUntil ? formatBalanceDate(entry.validUntil) : '',
          balance_reason: input.reason,
          balance_link: `${mailOrigin}/akun/saldo`,
        })
      }
    }
    return { ok: true, amount: entry.after, validUntil: entry.validUntil, expiredAmount: entry.expiredAmount, entryId: entry.id, mailQueued }
  })
}

/** Cheap summary for `/akun`: returns `{ amount }` when feature is on OR customer holds an active positive balance, else null. */
export function balanceSummary(sql: SqlStorage, sessionHash: string | null, now = Date.now()): { amount: number } | null {
  const on = balanceEnabled(sql)
  if (!on && !sessionHash) return null
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const amount = effectiveBalanceOf(sql, session.customerId, today)
  if (!on && amount <= 0) return null
  return { amount }
}

/** Customer's own `/akun/saldo` view (strict TC-52: session only, no staff names, no internal ids). */
export function storeBalance(sql: SqlStorage, sessionHash: string | null, page = 1, now = Date.now()): StoreBalanceView | null {
  const session = customerSessionOf(sql, sessionHash, now)
  if (!session) return null
  const enabled = balanceEnabled(sql)
  const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
  const bal = sql.exec<{ amount: number; valid_until: string | null }>(
    'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?',
    session.customerId,
  ).toArray()[0]
  const amount = bal ? effectiveBalanceAmount(bal.amount, bal.valid_until, today, enabled) : 0
  if (!enabled && amount <= 0) return null
  const validUntil = amount > 0 ? (bal?.valid_until ?? null) : null
  const safePage = Math.max(1, Math.floor(page))
  const rows = sql.exec<{ id: number; delta: number; after: number; kind: BalanceEntryKind; order_number: string | null; order_secret: string | null; reason: string; at: number }>(
    `SELECT e.id, e.delta, e.after, e.kind, o.number AS order_number, o.secret AS order_secret, e.reason, e.at
     FROM shopkit_balance_entries e
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     WHERE e.customer_id = ?
     ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    session.customerId, PAGE_SIZE + 1, (safePage - 1) * PAGE_SIZE,
  ).toArray()
  const hasMore = rows.length > PAGE_SIZE
  return {
    asStaff: session.isStaff,
    enabled,
    today,
    amount,
    validUntil,
    history: {
      items: rows.slice(0, PAGE_SIZE).map<StoreBalanceEntry>((r) => ({
        id: r.id,
        delta: r.delta,
        after: r.after,
        kind: r.kind,
        orderNumber: r.order_number,
        orderUrl: r.order_number && r.order_secret ? `/invoice/${encodeURIComponent(r.order_number)}?s=${r.order_secret}` : null,
        reason: r.reason,
        at: r.at,
      })),
      page: safePage,
      pageSize: PAGE_SIZE,
      hasMore,
    },
  }
}

/**
 * O(1) next alarm timestamp (ms) for balance expiry (`Hangus`) and `"Saldo Akan Hangus"` notices.
 * Reads at most 1 row from each partial index plus the 1-row `shopkit_balance_alarm` state.
 * Returns null while Saldo Pelanggan is off (nothing expires while off).
 */
export function balanceDue(sql: SqlStorage, now = Date.now()): number | null {
  if (!balanceEnabled(sql)) return null
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)
  const candidates: number[] = []

  // 1. Earliest balance needing Hangus.
  const first = sql.exec<{ valid_until: string }>(
    `SELECT valid_until FROM shopkit_customer_balances INDEXED BY shopkit_customer_balances_expiry
     WHERE amount > 0 AND valid_until IS NOT NULL ORDER BY valid_until ASC LIMIT 1`,
  ).toArray()[0]
  if (first) {
    if (today > first.valid_until) return now
    candidates.push(dayStart(addDays(first.valid_until, 1), timeZone))
  }

  // 2. Earliest unwarned balance eligible for Saldo Akan Hangus.
  if (sendsEmail(sql, 'balance_expiring') && balanceOrigin(sql)) {
    const warn = sql.exec<{ valid_until: string }>(
      `SELECT valid_until FROM shopkit_customer_balances INDEXED BY shopkit_customer_balances_warn
       WHERE amount > 0 AND valid_until IS NOT NULL AND (warn_until IS NULL OR warn_until <> valid_until)
         AND valid_until >= ?
       ORDER BY valid_until ASC LIMIT 1`,
      today,
    ).toArray()[0]
    if (warn) {
      const warnDay = addDays(warn.valid_until, -BALANCE_EXPIRING_DAYS)
      if (today < warnDay) {
        candidates.push(dayStart(warnDay, timeZone))
      } else {
        const state = sql.exec<{ warn_done_day: string | null }>(
          'SELECT warn_done_day FROM shopkit_balance_alarm WHERE id = 1',
        ).toArray()[0]
        if (state?.warn_done_day !== today) return now
        candidates.push(dayStart(addDays(today, 1), timeZone))
      }
    }
  }

  return candidates.length ? Math.min(...candidates) : null
}

/**
 * Runs one alarm step for balance expiry (up to 200 Hangus rows) and Saldo Akan Hangus notices (up to 50 emails).
 * Resumes an unfinished warning pass via `(warn_after_day, warn_after_id)` and marks `warn_done_day = today`
 * when finished so it never loops.
 */
export function runBalanceAlarm(sql: SqlStorage, now = Date.now()): { expired: number; warned: number } {
  if (!balanceEnabled(sql)) return { expired: 0, warned: 0 }
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)

  // 1. Batched Hangus for balances past valid_until.
  const due = sql.exec<{ customer_id: number; amount: number }>(
    `SELECT customer_id, amount FROM shopkit_customer_balances
     WHERE amount > 0 AND valid_until IS NOT NULL AND valid_until < ?
     ORDER BY valid_until ASC, customer_id ASC
     LIMIT ?`,
    today, EXPIRE_BATCH,
  ).toArray()
  for (const row of due) {
    postBalance(sql, {
      customerId: row.customer_id,
      delta: -row.amount,
      kind: 'expire',
      reason: 'Saldo kedaluwarsa',
      actorId: null,
      at: now,
    })
  }

  // 2. Batched Saldo Akan Hangus emails (~30 days before valid_until, never on last_credit_day, once per valid_until).
  let warned = 0
  if (sendsEmail(sql, 'balance_expiring')) {
    const origin = balanceOrigin(sql)
    if (origin) {
      const state = sql.exec<{ warn_pass_day: string | null; warn_after_day: string | null; warn_after_id: number; warn_done_day: string | null }>(
        'SELECT warn_pass_day, warn_after_day, warn_after_id, warn_done_day FROM shopkit_balance_alarm WHERE id = 1',
      ).toArray()[0]
      if (state?.warn_done_day !== today) {
        const horizon = addDays(today, BALANCE_EXPIRING_DAYS)
        let afterDay = state?.warn_pass_day === today && state.warn_after_day ? state.warn_after_day : ''
        let afterId = state?.warn_pass_day === today ? state.warn_after_id : 0
        for (;;) {
          const rows = sql.exec<{
            customer_id: number; amount: number; valid_until: string; last_credit_day: string | null; email: string
          }>(
            `SELECT b.customer_id, b.amount, b.valid_until, b.last_credit_day, c.email
             FROM shopkit_customer_balances b INDEXED BY shopkit_customer_balances_warn
             JOIN shopkit_customers c ON c.id = b.customer_id
             WHERE b.amount > 0 AND b.valid_until IS NOT NULL
               AND (b.warn_until IS NULL OR b.warn_until <> b.valid_until)
               AND b.valid_until >= ?1 AND b.valid_until <= ?2
               AND (b.valid_until > ?3 OR (b.valid_until = ?3 AND b.customer_id > ?4))
             ORDER BY b.valid_until ASC, b.customer_id ASC
             LIMIT ?5`,
            today, horizon, afterDay, afterId, EXPIRE_WARN_SCAN,
          ).toArray()
          if (!rows.length) {
            sql.exec('UPDATE shopkit_balance_alarm SET warn_done_day = ?, warn_pass_day = NULL, warn_after_day = NULL, warn_after_id = 0 WHERE id = 1', today)
            break
          }
          let finished = false
          for (let i = 0; i < rows.length; i++) {
            const r = rows[i]!
            afterDay = r.valid_until
            afterId = r.customer_id
            // Skip same-day credits (wait until next day's pass) and malformed addresses (never crash the batch).
            if (r.last_credit_day !== today && validEmail(r.email)) {
              const ok = queueBalanceMail(sql, 'balance_expiring', r.customer_id, origin, {
                balance_amount: rupiah(r.amount),
                balance_after: rupiah(r.amount),
                balance_valid_until: formatBalanceDate(r.valid_until),
                balance_reason: '',
                balance_link: `${origin}/akun/saldo`,
              })
              if (ok) {
                sql.exec('UPDATE shopkit_customer_balances SET warn_until = ? WHERE customer_id = ?', r.valid_until, r.customer_id)
                warned++
              }
            }
            if (warned >= EXPIRE_WARN_BATCH) {
              finished = i === rows.length - 1 && rows.length < EXPIRE_WARN_SCAN
              break
            }
          }
          if (warned >= EXPIRE_WARN_BATCH) {
            if (finished) {
              sql.exec('UPDATE shopkit_balance_alarm SET warn_done_day = ?, warn_pass_day = NULL, warn_after_day = NULL, warn_after_id = 0 WHERE id = 1', today)
            } else {
              sql.exec('UPDATE shopkit_balance_alarm SET warn_pass_day = ?, warn_after_day = ?, warn_after_id = ? WHERE id = 1', today, afterDay, afterId)
            }
            break
          }
          if (rows.length < EXPIRE_WARN_SCAN) {
            sql.exec('UPDATE shopkit_balance_alarm SET warn_done_day = ?, warn_pass_day = NULL, warn_after_day = NULL, warn_after_id = 0 WHERE id = 1', today)
            break
          }
        }
      }
    }
  }

  return { expired: due.length, warned }
}

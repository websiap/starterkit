// The sole writer for Paket B append-only ledger tables (rules from usecase/bimbel balance.ts and SPEC Paket B).
// Rows are never updated or deleted by ledger code (only customer deletion clears customer_id).
import { getSetting } from '@/features/settings/server'
import {
  BALANCE_MONTHS_DEFAULT,
  BALANCE_MONTHS_MAX,
  BALANCE_MONTHS_MIN,
  isBalanceExpired,
  nextBalanceValidUntil,
} from './balance-contract'
import { formatNumber } from './format'
import { dayIn } from './report'

export type LedgerTable = 'shopkit_point_entries'
const LEDGER_TABLES = new Set<LedgerTable>(['shopkit_point_entries'])

function assertTable(table: LedgerTable): void {
  if (!LEDGER_TABLES.has(table)) throw new Error(`Unknown ledger table: ${String(table)}`)
}

export type PointEntryKind = 'order' | 'staff' | 'expire' | 'carry' | 'redeem' | 'redeem_return'
export type BalanceEntryKind = 'staff' | 'point_convert' | 'commission' | 'order_pay' | 'order_return' | 'refund' | 'expire'

export type LedgerPost = {
  customerId: number
  periodId: number
  delta: number
  kind: PointEntryKind
  orderId?: number | null
  reason?: string
  actorId?: number | null
  at: number
  /** Optional link to the balance ledger entry when points were converted to balance (kind stays 'redeem'). */
  balanceEntryId?: number | null
  /** Optional floor check enforced synchronously before inserting. */
  minAfter?: number
}

export type BalanceLedgerPost = {
  customerId: number
  delta: number
  kind: BalanceEntryKind
  orderId?: number | null
  reason?: string
  actorId?: number | null
  at: number
}

/** Current balance in rupiah for one customer from the summary row (1 PK read), or 0 when absent. */
export function balanceOf(sql: SqlStorage, customerId: number): number {
  const row = sql.exec<{ amount: number }>(
    'SELECT amount FROM shopkit_customer_balances WHERE customer_id = ?',
    customerId,
  ).toArray()[0]
  return row?.amount ?? 0
}

function balanceMonthsSetting(sql: SqlStorage): number {
  const raw = Number(getSetting(sql, 'shopkit.balanceMonths'))
  if (!Number.isInteger(raw)) return BALANCE_MONTHS_DEFAULT
  return Math.min(BALANCE_MONTHS_MAX, Math.max(BALANCE_MONTHS_MIN, raw))
}

/**
 * Appends one row to `shopkit_balance_entries` and updates the per-customer summary, global total, and monthly
 * summary synchronously. Enforces `after >= 0` both in code and via SQLite CHECK constraint.
 * On every credit (`delta > 0`), first books an `'expire'` row if the existing balance is past `valid_until` while
 * Saldo Pelanggan is on, then extends `valid_until` to `max(existingIfActive, addMonthsClamped(today, months))`.
 * Spending and staff minus never move `valid_until`. Must run inside the caller's transaction.
 */
export function postBalance(
  sql: SqlStorage,
  entry: BalanceLedgerPost,
): { id: number; before: number; after: number; validUntil: string | null; expiredAmount: number } {
  if (!Number.isInteger(entry.delta) || entry.delta === 0) {
    throw new Error('Balance delta must be a non-zero integer')
  }
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(entry.at, timeZone)
  const month = today.slice(0, 7)
  const enabled = !!getSetting(sql, 'shopkit.balance')
  const prevRow = sql.exec<{
    amount: number; valid_until: string | null; warn_until: string | null; last_credit_day: string | null
  }>(
    'SELECT amount, valid_until, warn_until, last_credit_day FROM shopkit_customer_balances WHERE customer_id = ?',
    entry.customerId,
  ).toArray()[0]
  const last = sql.exec<{ after: number }>(
    'SELECT after FROM shopkit_balance_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 1',
    entry.customerId,
  ).toArray()[0]
  let before = last?.after ?? 0
  let prevValidUntil = prevRow?.valid_until ?? null
  let prevWarnUntil = prevRow?.warn_until ?? null
  let prevLastCreditDay = prevRow?.last_credit_day ?? null
  let expiredAmount = 0

  // Credit arriving after expiry (before the alarm swept it): book Hangus first so the new balance starts clean.
  if (entry.delta > 0 && entry.kind !== 'expire' && before > 0 && isBalanceExpired(prevValidUntil, today, enabled)) {
    expiredAmount = before
    sql.exec(
      `INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, month, order_id, reason, actor_id, at)
       VALUES (?, ?, 0, 'expire', ?, NULL, 'Saldo kedaluwarsa', NULL, ?)`,
      entry.customerId, -expiredAmount, month, entry.at,
    )
    sql.exec(
      'UPDATE shopkit_balance_totals SET total_held = total_held - ?, customer_count = customer_count - 1 WHERE id = 1',
      expiredAmount,
    )
    sql.exec(
      `INSERT INTO shopkit_balance_monthly (month, kind, in_amount, out_amount)
       VALUES (?, 'expire', 0, ?)
       ON CONFLICT (month, kind) DO UPDATE SET out_amount = out_amount + excluded.out_amount`,
      month, expiredAmount,
    )
    before = 0
    prevValidUntil = null
    prevWarnUntil = null
    prevLastCreditDay = null
  }

  // F1: never allow spending or subtracting from an expired balance, even if the alarm has not run yet.
  if (entry.delta < 0 && entry.kind !== 'expire' && before > 0 && isBalanceExpired(prevValidUntil, today, enabled)) {
    throw new Error('Balance has expired')
  }

  const after = before + entry.delta
  if (after < 0) {
    throw new Error('Balance cannot go below 0')
  }
  const id = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, month, order_id, reason, actor_id, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.customerId,
    entry.delta,
    after,
    entry.kind,
    month,
    entry.orderId ?? null,
    entry.reason ?? '',
    entry.actorId ?? null,
    entry.at,
  ).one().id

  let validUntil: string | null = null
  let warnUntil: string | null = null
  let lastCreditDay: string | null = null
  if (entry.kind === 'expire' || after === 0) {
    validUntil = null
    warnUntil = null
    lastCreditDay = null
  } else if (entry.delta > 0) {
    validUntil = nextBalanceValidUntil(before, prevValidUntil, today, balanceMonthsSetting(sql), enabled)
    warnUntil = prevValidUntil === validUntil ? prevWarnUntil : null
    lastCreditDay = today
  } else {
    // Spending or staff minus does not move valid_until.
    validUntil = prevValidUntil
    warnUntil = prevWarnUntil
    lastCreditDay = prevLastCreditDay
  }

  sql.exec(
    `INSERT INTO shopkit_customer_balances (customer_id, amount, valid_until, warn_until, last_credit_day, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (customer_id) DO UPDATE SET
       amount = excluded.amount,
       valid_until = excluded.valid_until,
       warn_until = excluded.warn_until,
       last_credit_day = excluded.last_credit_day,
       updated_at = excluded.updated_at`,
    entry.customerId, after, validUntil, warnUntil, lastCreditDay, entry.at,
  )

  const countDelta = (before === 0 && after > 0) ? 1 : (before > 0 && after === 0) ? -1 : 0
  sql.exec(
    `UPDATE shopkit_balance_totals
     SET total_held = total_held + ?, customer_count = customer_count + ?
     WHERE id = 1`,
    entry.delta, countDelta,
  )

  const inDelta = entry.delta > 0 ? entry.delta : 0
  const outDelta = entry.delta < 0 ? -entry.delta : 0
  sql.exec(
    `INSERT INTO shopkit_balance_monthly (month, kind, in_amount, out_amount)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (month, kind) DO UPDATE SET in_amount = in_amount + excluded.in_amount, out_amount = out_amount + excluded.out_amount`,
    month, entry.kind, inDelta, outDelta,
  )

  return { id, before, after, validUntil, expiredAmount }
}

/** Current ledger amount for one customer and period: the latest row's `after`, or 0 when no row exists. */
export function amountOf(sql: SqlStorage, table: LedgerTable, customerId: number, periodId: number): number {
  assertTable(table)
  const row = sql.exec<{ after: number }>(
    `SELECT after FROM ${table} WHERE customer_id = ? AND period_id = ? ORDER BY id DESC LIMIT 1`,
    customerId, periodId,
  ).toArray()[0]
  return row?.after ?? 0
}

/** Appends one row to an allowlisted ledger table and returns its id. Must run inside the caller's transaction. */
export function post(sql: SqlStorage, table: LedgerTable, entry: LedgerPost): number {
  assertTable(table)
  if (!Number.isInteger(entry.delta) || entry.delta === 0) {
    throw new Error('Ledger delta must be a non-zero integer')
  }
  const current = amountOf(sql, table, entry.customerId, entry.periodId)
  const after = current + entry.delta
  if (entry.minAfter !== undefined && after < entry.minAfter) {
    throw new Error(`Ledger balance cannot go below ${entry.minAfter}`)
  }
  const id = sql.exec<{ id: number }>(
    `INSERT INTO ${table} (customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at, balance_entry_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.customerId,
    entry.periodId,
    entry.delta,
    after,
    entry.kind,
    entry.orderId ?? null,
    entry.reason ?? '',
    entry.actorId ?? null,
    entry.at,
    entry.balanceEntryId ?? null,
  ).one().id

  // 16j ("Langsung jadi saldo"): single door for automatic point-to-balance conversion.
  // Only positive usable additions ('order', 'staff', 'redeem_return') convert; 'carry', negative entries,
  // closed periods, off settings, and deleted/non-login customers are skipped.
  if (
    entry.delta > 0 &&
    after > 0 &&
    (entry.kind === 'order' || entry.kind === 'staff' || entry.kind === 'redeem_return')
  ) {
    maybeAutoConvertPoints(sql, entry.customerId, entry.periodId, entry.delta, after, entry.orderId ?? null, entry.actorId ?? null, entry.at)
  }

  return id
}

function maybeAutoConvertPoints(
  sql: SqlStorage,
  customerId: number,
  periodId: number,
  added: number,
  periodAfter: number,
  orderId: number | null,
  actorId: number | null,
  at: number,
): void {
  if (!getSetting(sql, 'shopkit.points')) return
  if (getSetting(sql, 'shopkit.pointsUse') !== 'balance') return
  if (!getSetting(sql, 'shopkit.pointsAutoBalance')) return
  if (!getSetting(sql, 'shopkit.balance')) return
  const pointValue = Number(getSetting(sql, 'shopkit.pointsValue'))
  if (!Number.isInteger(pointValue) || pointValue < 1) return

  const customer = sql.exec<{ type: string }>('SELECT type FROM shopkit_customers WHERE id = ?', customerId).toArray()[0]
  if (!customer || customer.type !== 'login') return

  const today = dayIn(at, getSetting(sql, 'shopkit.timezone'))
  const openPeriods = sql.exec<{ id: number; usable_until: string | null; closed_at: number | null }>(
    'SELECT id, usable_until, closed_at FROM shopkit_point_periods WHERE closed_at IS NULL',
  ).toArray()
  const target = openPeriods.find((p) => p.id === periodId)
  if (!target || (target.usable_until !== null && today > target.usable_until)) return

  let sum = 0
  for (const p of openPeriods) {
    const bal = p.id === periodId ? periodAfter : amountOf(sql, 'shopkit_point_entries', customerId, p.id)
    if (p.usable_until === null || today <= p.usable_until) sum += bal
    else if (bal < 0) sum += bal // unclosed past-closing minus covers first before converting (P6)
  }
  const usableTotal = Math.max(0, sum)
  const convertQty = Math.min(added, usableTotal, periodAfter)
  if (convertQty <= 0) return

  const balEntry = postBalance(sql, {
    customerId,
    delta: convertQty * pointValue,
    kind: 'point_convert',
    orderId,
    reason: `Otomatis dari ${formatNumber(convertQty)} poin`,
    actorId,
    at,
  })
  sql.exec(
    `INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at, balance_entry_id)
     VALUES (?, ?, ?, ?, 'redeem', ?, 'Diubah jadi saldo', ?, ?, ?)`,
    customerId, periodId, -convertQty, periodAfter - convertQty, orderId, actorId, at, balEntry.id,
  )
}

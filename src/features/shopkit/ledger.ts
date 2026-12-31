// The sole writer for Paket B append-only ledger tables (rules from usecase/bimbel balance.ts and SPEC Paket B).
// Rows are never updated or deleted by ledger code (only customer deletion clears customer_id).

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
  /** Optional floor check enforced synchronously before inserting. */
  minAfter?: number
}

export type BalanceLedgerPost = {
  customerId: number
  delta: number
  kind: BalanceEntryKind
  /** YYYY-MM in the store's time zone for the monthly in/out summary. */
  month: string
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

/**
 * Appends one row to `shopkit_balance_entries` and updates the per-customer summary, global total, and monthly
 * summary synchronously. Enforces `after >= 0` both in code and via SQLite CHECK constraint.
 * Must run inside the caller's transaction.
 */
export function postBalance(sql: SqlStorage, entry: BalanceLedgerPost): { id: number; before: number; after: number } {
  if (!Number.isInteger(entry.delta) || entry.delta === 0) {
    throw new Error('Balance delta must be a non-zero integer')
  }
  const last = sql.exec<{ after: number }>(
    'SELECT after FROM shopkit_balance_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 1',
    entry.customerId,
  ).toArray()[0]
  const before = last?.after ?? 0
  const after = before + entry.delta
  if (after < 0) {
    throw new Error('Balance cannot go below 0')
  }
  const id = sql.exec<{ id: number }>(
    `INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, order_id, reason, actor_id, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.customerId,
    entry.delta,
    after,
    entry.kind,
    entry.orderId ?? null,
    entry.reason ?? '',
    entry.actorId ?? null,
    entry.at,
  ).one().id

  sql.exec(
    `INSERT INTO shopkit_customer_balances (customer_id, amount, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (customer_id) DO UPDATE SET amount = excluded.amount, updated_at = excluded.updated_at`,
    entry.customerId, after, entry.at,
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
    entry.month, entry.kind, inDelta, outDelta,
  )

  return { id, before, after }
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
  return sql.exec<{ id: number }>(
    `INSERT INTO ${table} (customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.customerId,
    entry.periodId,
    entry.delta,
    after,
    entry.kind,
    entry.orderId ?? null,
    entry.reason ?? '',
    entry.actorId ?? null,
    entry.at,
  ).one().id
}

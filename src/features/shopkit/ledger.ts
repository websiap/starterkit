// The sole writer for Paket B append-only ledger tables (rules from usecase/bimbel balance.ts and SPEC Paket B).
// Rows are never updated or deleted by ledger code (only customer deletion clears customer_id).

export type LedgerTable = 'shopkit_point_entries'
const LEDGER_TABLES = new Set<LedgerTable>(['shopkit_point_entries'])

function assertTable(table: LedgerTable): void {
  if (!LEDGER_TABLES.has(table)) throw new Error(`Unknown ledger table: ${String(table)}`)
}

export type PointEntryKind = 'order' | 'staff' | 'expire' | 'carry' | 'redeem' | 'redeem_return'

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

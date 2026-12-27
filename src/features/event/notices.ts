// What a buyer is told about their date (SPEC: "Moving or cancelling a date"), worked out from the date's recorded changes
// when a page or an email needs it: moving a date never writes to its orders. Reads only.
import type { ClosedBy, ScheduleNotice } from './contract'

export type ChangeRow = {
  id: number; event_id: number; date_id: number; kind: 'moved' | 'cancelled'; old_starts_at: string; old_ends_at: string; new_starts_at: string; new_ends_at: string
  reason: string; notify: number; by_mail: number; refund_until: string | null; last_order_id: number; mail_cursor: number; mail_done: number; actor: string; created_at: string
}
type Times = { starts_at: string; ends_at: string }
/** `refund_until`: the last moment to ask for a refund (null: not offered). `change_id`: the last move they were told of. */
export type OrderNotice = ScheduleNotice & { refund_until: string | null; change_id: number }

/** A date's changes, oldest first. */
export const changesOf = (sql: SqlStorage, dateId: number) => sql.exec<ChangeRow>('SELECT * FROM event_date_changes WHERE date_id = ? ORDER BY id', dateId).toArray()

/**
 * The notice an order shows, or null. An order placed after a move saw the new date already. The old schedule is the one
 * the buyer ordered; when the date is back there, the one before the last move they were told of. An offer made once stays:
 * the latest deadline counts, never past the start.
 */
export function noticeFor(changes: ChangeRow[], orderId: number, date: Times): OrderNotice | null {
  const moves = changes.filter((change) => change.kind === 'moved' && change.last_order_id >= orderId)
  const told = moves.filter((move) => move.notify === 1)
  const last = told.at(-1)
  const from = last && [moves[0]!, last].find((move) => move.old_starts_at !== date.starts_at || move.old_ends_at !== date.ends_at)
  if (!last || !from) return null
  const until = told.flatMap((move) => move.refund_until ?? []).sort().at(-1) ?? null
  return { starts_at: from.old_starts_at, ends_at: from.old_ends_at, reason: last.reason, refund_until: until && (until < date.starts_at ? until : date.starts_at), change_id: last.id }
}

/**
 * What ended the order (`event_orders.date_change_id`), and the organizer's reason when they cancelled the date. `times`:
 * when the cancelled date was; it may get another time later, for a new sale.
 */
export function closedBy(sql: SqlStorage, changeId: number | null): { by: ClosedBy; reason: string; times: Times | null } | null {
  const change = changeId === null ? undefined : sql.exec<Pick<ChangeRow, 'kind' | 'reason' | 'old_starts_at' | 'old_ends_at'>>('SELECT kind, reason, old_starts_at, old_ends_at FROM event_date_changes WHERE id = ?', changeId).toArray()[0]
  if (!change) return null
  return change.kind === 'cancelled' ? { by: 'date', reason: change.reason, times: { starts_at: change.old_starts_at, ends_at: change.old_ends_at } } : { by: 'buyer', reason: '', times: null }
}

/** What a paid order may still get back: its total minus earlier refunds. */
export const refundable = (order: { paid_at: string | null; total: number; refunded: number }) => order.paid_at ? Math.max(0, order.total - order.refunded) : 0

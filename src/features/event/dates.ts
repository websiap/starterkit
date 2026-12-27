// The dates of an event: the recurring schedule, dates added by hand, edits, and bulk changes. Runs inside the
// Durable Object, synchronously. Dates that have orders move and are cancelled through date-changes.ts.
import { parseLocal, type BulkDateAction, type DateInput, type DateTicketRow, type DateTicketSetting, type EventDate } from './contract'
import { cancelDates, moveDates, type By } from './date-changes'
import { HOLDS } from './holds'
import { generateDates, planRegeneration, toUtc, type RecurrenceRule, type Timezone } from './recurrence'

export type DateRow = Omit<EventDate, 'generated' | 'customized'> & { generated: number; customized: number }
export const dateRow = (row: DateRow): EventDate => ({
  id: row.id, event_id: row.event_id, starts_at: row.starts_at, ends_at: row.ends_at, label: row.label,
  capacity: row.capacity, status: row.status, generated: row.generated === 1, customized: row.customized === 1,
})

/** A date in the schedule list, with what it has sold (orders arrive in phase 2). */
export type ScheduleDate = EventDate & { sold: number; orders: number }

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
const COLUMNS = 'id, event_id, starts_at, ends_at, label, capacity, status, generated, customized'

function eventOf(sql: SqlStorage, eventId: number) {
  return sql.exec<{ id: number; kind: string; timezone: Timezone; recurrence: string | null }>('SELECT id, kind, timezone, recurrence FROM events WHERE id = ?', eventId).toArray()[0] ?? null
}

/**
 * Per date: every order ever placed on it (a date with orders cannot be deleted: they point to it) and the units held
 * right now by orders that keep them (sold).
 */
function ordersByDate(sql: SqlStorage, eventId: number): Map<number, { orders: number; sold: number }> {
  const now = new Date().toISOString()
  return new Map(sql.exec<{ date_id: number; orders: number; sold: number }>(`SELECT o.date_id, count(DISTINCT o.id) AS orders,
      COALESCE(SUM(CASE WHEN ${HOLDS} AND i.kind = 'ticket' THEN i.quantity - i.cancelled ELSE 0 END), 0) AS sold
    FROM event_orders o LEFT JOIN event_order_items i ON i.order_id = o.id WHERE o.event_id = ? GROUP BY o.date_id`, now, eventId).toArray()
    .map((row) => [row.date_id, { orders: row.orders, sold: row.sold }]))
}

export function listDates(sql: SqlStorage, eventId: number): ScheduleDate[] | null {
  if (!eventOf(sql, eventId)) return null
  const orders = ordersByDate(sql, eventId)
  return sql.exec<DateRow>(`SELECT ${COLUMNS} FROM event_dates WHERE event_id = ? ORDER BY starts_at, id`, eventId).toArray()
    .map((row) => ({ ...dateRow(row), sold: orders.get(row.id)?.sold ?? 0, orders: orders.get(row.id)?.orders ?? 0 }))
}

export function getDate(sql: SqlStorage, eventId: number, dateId: number): ScheduleDate | null {
  return listDates(sql, eventId)?.find((date) => date.id === dateId) ?? null
}

const utc = (local: string, timezone: Timezone) => { const { day, time } = parseLocal(local)!; return toUtc(day, time, timezone) }

/** Saves a recurring event's rule and regenerates its dates. Returns what changed, or null for a missing event. */
export function saveSchedule(sql: SqlStorage, eventId: number, rule: RecurrenceRule) {
  const event = eventOf(sql, eventId)
  if (!event) return null
  if (event.kind !== 'recurring') return 'Jadwal berulang hanya untuk acara berulang.'
  const { dates, truncated } = generateDates(rule, event.timezone)
  const orders = ordersByDate(sql, eventId)
  const existing = sql.exec<DateRow & { rule_starts_at: string | null }>(`SELECT ${COLUMNS}, rule_starts_at FROM event_dates WHERE event_id = ?`, eventId).toArray()
    .map((row) => ({ ...dateRow(row), rule_starts_at: row.rule_starts_at, orders: orders.get(row.id)?.orders ?? 0 }))
  const plan = planRegeneration(existing, dates)
  for (const date of plan.insert) {
    sql.exec('INSERT INTO event_dates (event_id, starts_at, ends_at, label, capacity, generated) VALUES (?, ?, ?, ?, ?, 1)', eventId, date.starts_at, date.ends_at, date.label, rule.default_capacity)
  }
  for (const date of plan.update) {
    sql.exec(`UPDATE event_dates SET ends_at = ?, label = ?, capacity = ?, generated = 1, updated_at = ${NOW} WHERE id = ?`, date.ends_at, date.label, rule.default_capacity, date.id)
  }
  for (const id of plan.remove) sql.exec('DELETE FROM event_dates WHERE id = ?', id)
  sql.exec(`UPDATE events SET recurrence = ?, updated_at = ${NOW} WHERE id = ?`, JSON.stringify(rule), eventId)
  return { added: plan.insert.length, updated: plan.update.length, removed: plan.remove.length, kept: existing.length - plan.remove.length - plan.update.length, truncated }
}

/** Adds one date by hand (it counts as customized: regeneration never removes it). */
export function addDate(sql: SqlStorage, eventId: number, input: DateInput): ScheduleDate | null | string {
  const event = eventOf(sql, eventId)
  if (!event) return null
  if (event.kind !== 'recurring') return 'Acara sekali hanya punya satu jadwal. Ubah waktunya di Pengaturan acara.'
  const start = utc(input.starts_at, event.timezone)
  const end = input.ends_at ? utc(input.ends_at, event.timezone) : new Date(Date.parse(start) + 2 * 3_600_000).toISOString()
  const { id } = sql.exec<{ id: number }>('INSERT INTO event_dates (event_id, starts_at, ends_at, label, capacity, customized) VALUES (?, ?, ?, ?, ?, 1) RETURNING id', eventId, start, end, input.label, input.capacity).one()
  return getDate(sql, eventId, id)
}

/** Edits a date by hand, which marks it customized. A new time for a date with orders needs `input.move`. */
export function updateDate(sql: SqlStorage, eventId: number, dateId: number, input: DateInput, by: By): ScheduleDate | null | string {
  const event = eventOf(sql, eventId)
  if (!event) return null
  const start = utc(input.starts_at, event.timezone)
  const end = input.ends_at ? utc(input.ends_at, event.timezone) : new Date(Date.parse(start) + 2 * 3_600_000).toISOString()
  const date = sql.exec<{ id: number; starts_at: string; ends_at: string }>('SELECT id, starts_at, ends_at FROM event_dates WHERE id = ? AND event_id = ?', dateId, eventId).toArray()[0]
  if (!date) return null
  const problem = moveDates(sql, event, [{ ...date, new_starts_at: start, new_ends_at: end }], input.move ?? null, by)
  if (problem) return problem
  sql.exec(`UPDATE event_dates SET label = ?, capacity = ?, customized = 1, updated_at = ${NOW} WHERE id = ?`, input.label, input.capacity, dateId)
  return getDate(sql, eventId, dateId)
}

/** Deletes a date without orders. A one-off event keeps its only date. */
export function deleteDate(sql: SqlStorage, eventId: number, dateId: number): boolean | string {
  const date = getDate(sql, eventId, dateId)
  if (!date) return false
  if (date.orders > 0) return 'Tanggal ini sudah punya pesanan. Batalkan saja tanggalnya.'
  if (eventOf(sql, eventId)?.kind === 'single') return 'Acara sekali harus punya satu jadwal.'
  sql.exec('DELETE FROM event_dates WHERE id = ?', dateId)
  return true
}

/**
 * Applies one change to several dates of the event. Cancel and reopen change the status; the others mark the dates
 * customized so regeneration keeps them. Returns how many dates changed, or why none did.
 */
export function bulkUpdateDates(sql: SqlStorage, eventId: number, ids: number[], change: BulkDateAction, by: By): number | null | string {
  const event = eventOf(sql, eventId)
  if (!event) return null
  if (change.action === 'cancel') return cancelDates(sql, eventId, ids, change, by)
  // The ids as JSON: a query takes at most 100 parameters, and 500 dates may be selected.
  const where = 'WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))'
  const params = [eventId, JSON.stringify(ids)]
  const touched = `customized = 1, updated_at = ${NOW}`
  if (change.action === 'capacity') return sql.exec(`UPDATE event_dates SET capacity = ?, ${touched} ${where} RETURNING id`, change.capacity, ...params).toArray().length
  if (change.action === 'reopen') return sql.exec(`UPDATE event_dates SET status = 'active', updated_at = ${NOW} ${where} AND status = 'cancelled' RETURNING id`, ...params).toArray().length
  const later = (instant: string) => new Date(Date.parse(instant) + change.minutes * 60_000).toISOString()
  const dates = sql.exec<{ id: number; starts_at: string; ends_at: string }>(`SELECT id, starts_at, ends_at FROM event_dates ${where}`, ...params).toArray()
  const problem = moveDates(sql, event, dates.map((date) => ({ ...date, new_starts_at: change.action === 'shift' ? later(date.starts_at) : date.starts_at, new_ends_at: later(change.action === 'shift' ? date.ends_at : date.starts_at) })), change.move ?? null, by)
  if (problem) return problem
  return sql.exec(`UPDATE event_dates SET ${touched} ${where} RETURNING id`, ...params).toArray().length
}

/** Every ticket of the event with its settings on this date (defaults where none were saved). */
export function dateTickets(sql: SqlStorage, eventId: number, dateId: number): DateTicketRow[] | null {
  if (!sql.exec('SELECT 1 FROM event_dates WHERE id = ? AND event_id = ?', dateId, eventId).toArray().length) return null
  return sql.exec<Omit<DateTicketRow, 'hidden' | 'sold'> & { hidden: number }>(`SELECT t.id AS ticket_type_id, t.name, t.price_type, t.price AS base_price, t.quantity AS base_quantity,
      COALESCE(s.hidden, 0) AS hidden, s.price, s.quantity
    FROM event_ticket_types t
    JOIN event_ticket_categories c ON c.id = t.category_id
    LEFT JOIN event_date_tickets s ON s.ticket_type_id = t.id AND s.date_id = ?
    WHERE t.event_id = ? ORDER BY c.sort, c.id, t.sort, t.id`, dateId, eventId).toArray()
    .map((row) => ({ ...row, hidden: row.hidden === 1, sold: 0 }))
}

/**
 * Replaces this date's ticket settings. A setting equal to the defaults is not stored. At least one ticket must stay
 * available: to close a date entirely, cancel it.
 */
export function saveDateTickets(sql: SqlStorage, eventId: number, dateId: number, settings: DateTicketSetting[]): DateTicketRow[] | null | string {
  const current = dateTickets(sql, eventId, dateId)
  if (!current) return null
  const known = new Set(current.map((row) => row.ticket_type_id))
  if (settings.some((s) => !known.has(s.ticket_type_id))) return 'Ada tiket yang bukan milik acara ini.'
  const hidden = new Set(settings.filter((s) => s.hidden).map((s) => s.ticket_type_id))
  if (current.length > 0 && current.every((row) => hidden.has(row.ticket_type_id))) return 'Setidaknya satu tiket harus tersedia di tanggal ini. Untuk menutup tanggal, batalkan dari jadwal.'
  sql.exec('DELETE FROM event_date_tickets WHERE date_id = ?', dateId)
  for (const s of settings) {
    if (!s.hidden && s.price === null && s.quantity === null) continue
    sql.exec('INSERT INTO event_date_tickets (date_id, ticket_type_id, hidden, price, quantity) VALUES (?, ?, ?, ?, ?)', dateId, s.ticket_type_id, s.hidden ? 1 : 0, s.price, s.quantity)
  }
  sql.exec(`UPDATE event_dates SET updated_at = ${NOW} WHERE id = ?`, dateId)
  return dateTickets(sql, eventId, dateId)
}

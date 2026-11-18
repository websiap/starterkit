// The organizer's attendees (SPEC: "Peserta"): the list and its CSV, one attendee, and what the organizer changes on
// one (details, notes, ticket type, cancel). Runs inside the Durable Object; each change is one synchronous write.
import { answerColumns, answersOf } from './questions'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { ATTENDEE_STATUS_LABELS, type AttendeeDetail, type AttendeeSummary, type ContactInput } from './contract'
import { capacityProblem, openTickets } from './capacity'
import { checkinsOf } from './checkin'
import { log } from './checkout'
import { localTime, toCsv } from './csv'
import { STATUS_NOW } from './holds'
import type { Timezone } from './recurrence'

const ROWS = `SELECT a.id, a.event_id, a.code, a.name, a.email, a.phone, a.notes, a.created_at, a.order_id, o.code AS order_code, o.name AS order_name, o.token AS order_token,
    ${STATUS_NOW} AS order_status, a.ticket_type_id, i.name AS ticket, a.date_id, d.starts_at AS date_starts_at, d.ends_at AS date_ends_at, d.label AS date_label,
    CASE WHEN a.status = 'cancelled' OR ${STATUS_NOW} IN ('cancelled', 'expired', 'needs_refund') THEN 'cancelled'
      WHEN ${STATUS_NOW} IN ('reserved', 'awaiting_payment', 'awaiting_transfer') THEN 'unpaid' ELSE 'active' END AS status,
    a.code || ' ' || a.name || ' ' || a.email || ' ' || a.phone || ' ' || o.code AS search,
    (SELECT CASE c.action WHEN 'in' THEN c.created_at END FROM event_checkins c WHERE c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1) AS checked_in_at
  FROM event_attendees a JOIN event_orders o ON o.id = a.order_id JOIN event_order_items i ON i.id = a.order_item_id JOIN event_dates d ON d.id = a.date_id`
/** Attendees of checkouts still in progress, or left before choosing how to pay, are nobody's guests yet. */
const ATTENDEES = `(${ROWS} WHERE NOT (o.payment_method IS NULL AND o.status IN ('reserved', 'cancelled', 'expired'))) AS a`
const COLUMNS = 'id, code, name, email, phone, status, ticket, ticket_type_id, order_id, order_code, date_id, date_starts_at, created_at, checked_in_at'

const ATTENDEE_LIST: Omit<ListSpec, 'facets'> = {
  search: 'search',
  sort: { created_at: 'created_at', name: 'name COLLATE NOCASE', ticket: 'ticket COLLATE NOCASE', date: 'date_starts_at', checked_in_at: 'checked_in_at' },
  defaultSort: '-created_at',
}

const timezoneOf = (sql: SqlStorage, eventId: number) => sql.exec<{ timezone: Timezone }>('SELECT timezone FROM events WHERE id = ?', eventId).toArray()[0]?.timezone ?? null

/** Facets: status, and the event's ticket types (`tiket`). The date is `tanggal=12`. */
function spec(sql: SqlStorage, eventId: number): ListSpec {
  const tickets = sql.exec<{ id: number }>('SELECT id FROM event_ticket_types WHERE event_id = ?', eventId).toArray()
  return { ...ATTENDEE_LIST, facets: {
    status: { column: 'status', values: { active: 'active', unpaid: 'unpaid', cancelled: 'cancelled' } },
    checkin: { column: "CASE WHEN checked_in_at IS NULL THEN 'none' ELSE 'in' END", values: { in: 'in', none: 'none' } },
    tiket: { column: 'ticket_type_id', values: Object.fromEntries(tickets.map((t) => [String(t.id), t.id])) },
  } }
}

function scope(eventId: number, params: URLSearchParams) {
  const date = params.get('tanggal') ?? ''
  return /^[1-9]\d{0,9}$/.test(date) ? { where: 'event_id = ? AND date_id = ?', params: [eventId, Number(date)] } : { where: 'event_id = ?', params: [eventId] }
}

export function listAttendees(sql: SqlStorage, eventId: number, search: string): ListPage<AttendeeSummary> | null {
  if (!timezoneOf(sql, eventId)) return null
  const params = new URLSearchParams(search)
  const listSpec = spec(sql, eventId)
  return listPage<AttendeeSummary>(sql, ATTENDEES, COLUMNS, listSpec, parseListQuery(params, listSpec), scope(eventId, params))
}

/** The filtered attendees as CSV. */
export function attendeesCsv(sql: SqlStorage, eventId: number, search: string): string | null {
  const timezone = timezoneOf(sql, eventId)
  if (!timezone) return null
  const params = new URLSearchParams(search)
  const listSpec = spec(sql, eventId)
  const { items } = listPage<AttendeeSummary>(sql, ATTENDEES, COLUMNS, listSpec, { ...parseListQuery(params, listSpec), page: 1, size: 10_000 }, scope(eventId, params))
  const extra = answerColumns(sql, eventId, 'attendee')
  return toCsv([
    ['Kode tiket', 'Nama', 'Email', 'WhatsApp', 'Tiket', 'Jadwal', 'Status', 'Pesanan', 'Check-in', ...extra.headers],
    ...items.map((a) => [a.code, a.name, a.email, a.phone ? `+${a.phone}` : '', a.ticket, localTime(a.date_starts_at, timezone), ATTENDEE_STATUS_LABELS[a.status], a.order_code, localTime(a.checked_in_at, timezone), ...extra.cells(a.id)]),
  ])
}

/** The attendees of one order, for the order sheet (also cancelled ones). */
export const attendeesOf = (sql: SqlStorage, orderId: number) =>
  sql.exec<AttendeeSummary>(`SELECT ${COLUMNS} FROM (${ROWS} WHERE a.order_id = ?) ORDER BY id`, orderId).toArray()

export function getAttendee(sql: SqlStorage, eventId: number, attendeeId: number): AttendeeDetail | null {
  const row = sql.exec<Omit<AttendeeDetail, 'checkins' | 'answers'>>(`SELECT ${COLUMNS}, notes, order_status, order_name, order_token, date_ends_at, date_label FROM ${ATTENDEES} WHERE id = ? AND event_id = ?`, attendeeId, eventId).toArray()[0]
  return row ? { ...row, answers: answersOf(sql, row.order_id).get(attendeeId) ?? [], checkins: checkinsOf(sql, eventId, attendeeId) } : null
}

type AttendeeRecord = { id: number; order_id: number; order_item_id: number; event_id: number; date_id: number; ticket_type_id: number; name: string; email: string; phone: string; status: string; notes: string }
function attendeeOf(sql: SqlStorage, eventId: number, attendeeId: number): AttendeeRecord | null {
  const attendee = sql.exec<AttendeeRecord>('SELECT * FROM event_attendees WHERE id = ?', attendeeId).toArray()[0]
  return attendee && attendee.event_id === eventId ? attendee : null
}

/** The attendee's details and the organizer's notes. Changed details are logged on the order. */
export function updateAttendee(sql: SqlStorage, eventId: number, attendeeId: number, actor: string, input: ContactInput & { notes: string }): true | null {
  const attendee = attendeeOf(sql, eventId, attendeeId)
  if (!attendee) return null
  const labels = { name: 'nama', email: 'email', phone: 'WhatsApp' } as const
  const changed = (Object.keys(labels) as (keyof typeof labels)[]).filter((key) => attendee[key] !== input[key])
  sql.exec('UPDATE event_attendees SET name = ?, email = ?, phone = ?, notes = ? WHERE id = ?', input.name, input.email, input.phone, input.notes, attendee.id)
  if (changed.length) log(sql, attendee.order_id, 'attendee_edited', actor, `${attendee.name}: ${changed.map((key) => labels[key]).join(', ')} diubah`)
  return true
}

/**
 * Moves an attendee to another ticket type of the event (same date, same seat, same price paid). The new ticket must
 * have a unit left unless `override`. A tiered ticket needs a tier, so it is not offered here.
 */
export function changeAttendeeTicket(sql: SqlStorage, eventId: number, attendeeId: number, actor: string, ticketTypeId: number, override: boolean, now = new Date().toISOString()): true | { full: string } | string | null {
  const attendee = attendeeOf(sql, eventId, attendeeId)
  if (!attendee) return null
  if (attendee.status === 'cancelled') return 'Peserta ini sudah dibatalkan.'
  if (attendee.ticket_type_id === ticketTypeId) return true
  const ticket = openTickets(sql, eventId).get(ticketTypeId)
  if (!ticket || ticket.kind !== 'ticket') return 'Pilih tiket lain dari acara ini.'
  if (ticket.price_type === 'tiered') return 'Tiket bertingkat tidak bisa dipilih di sini.'
  const problem = capacityProblem(sql, eventId, attendee.date_id, [{ ticket_type_id: ticket.id, tier_id: null, kind: 'ticket', quantity: 1 }], now, { seats: false })
  if (problem && !override) return { full: problem }

  const item = sql.exec<{ id: number; name: string; unit_price: number; quantity: number }>('SELECT id, name, unit_price, quantity FROM event_order_items WHERE id = ?', attendee.order_item_id).one()
  let itemId = item.id
  if (item.quantity === 1) sql.exec('UPDATE event_order_items SET ticket_type_id = ?, tier_id = NULL, name = ? WHERE id = ?', ticket.id, ticket.name, item.id)
  else {
    sql.exec('UPDATE event_order_items SET quantity = quantity - 1 WHERE id = ?', item.id)
    itemId = sql.exec<{ id: number }>(`INSERT INTO event_order_items (order_id, ticket_type_id, kind, name, unit_price, quantity) VALUES (?, ?, 'ticket', ?, ?, 1) RETURNING id`,
      attendee.order_id, ticket.id, ticket.name, item.unit_price).one().id
  }
  sql.exec('UPDATE event_attendees SET ticket_type_id = ?, order_item_id = ? WHERE id = ?', ticket.id, itemId, attendee.id)
  log(sql, attendee.order_id, 'ticket_changed', actor, `${attendee.name}: ${item.name} → ${ticket.name}`)
  if (problem) log(sql, attendee.order_id, 'override', actor, problem)
  return true
}

/** Cancels one attendee: its unit goes back (the item counts it as cancelled); the order's amounts stay as paid. */
export function cancelAttendee(sql: SqlStorage, eventId: number, attendeeId: number, actor: string): true | string | null {
  const attendee = attendeeOf(sql, eventId, attendeeId)
  if (!attendee) return null
  if (attendee.status === 'cancelled') return 'Peserta ini sudah dibatalkan.'
  sql.exec(`UPDATE event_attendees SET status = 'cancelled' WHERE id = ?`, attendee.id)
  sql.exec('UPDATE event_order_items SET cancelled = cancelled + 1 WHERE id = ?', attendee.order_item_id)
  log(sql, attendee.order_id, 'attendee_cancelled', actor, attendee.name)
  return true
}

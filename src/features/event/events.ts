// Events and saved locations. Runs inside the Durable Object; every function is synchronous, so a check and the write
// that depends on it never interleave with another request.
import { copyLists, createDefaultList } from './checkin'
import { copyGroups } from './groups'
import { mailEnabled } from '@/features/mail/server'
import { copyMailTemplates } from './mails'
import { designOf, ticketDesignOf } from './design'
import { copyQuestions } from './questions'
import { orderCounts } from './orders'
import { EVENT_CATEGORIES, eventSettings, parseLocal, slugify, type CreateEventInput, type EventDetail, type EventPatch, type EventStatus, type EventSummary, type EventTab, type Location, type LocationInput } from './contract'
import { toUtc, type RecurrenceRule, type Timezone } from './recurrence'
import { moveDates, type By } from './date-changes'
import { dateRow, type DateRow } from './dates'

export type EventRow = {
  id: number; slug: string; title: string; description: string; category: string; kind: 'single' | 'recurring'
  status: EventStatus; timezone: Timezone; location_type: 'venue' | 'online'; venue_name: string; venue_address: string
  maps_url: string; online_url: string; online_note: string; cover_key: string | null; design: string; recurrence: string | null; settings: string
  setup_dismissed: number; published_at: string | null; created_at: string; updated_at: string
}

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

const COUNTS = `(d.status = 'active' OR e.kind = 'single')`
type SummaryRow = Omit<EventSummary, 'cancelled'> & { cancelled: number }
const summaryOf = (row: SummaryRow): EventSummary => ({ ...row, cancelled: row.cancelled === 1 })
/** Columns of a summary: the event plus its next date, last end, and counts. `?1` is now (ISO). A one-off event keeps its time when it is cancelled. */
const SUMMARY = `e.id, e.slug, e.title, e.status, e.kind, e.location_type, e.venue_name, e.cover_key, e.timezone,
  COALESCE(
    (SELECT min(starts_at) FROM event_dates d WHERE d.event_id = e.id AND ${COUNTS} AND d.ends_at >= ?1),
    (SELECT max(starts_at) FROM event_dates d WHERE d.event_id = e.id AND ${COUNTS})) AS next_starts_at,
  (SELECT max(ends_at) FROM event_dates d WHERE d.event_id = e.id AND ${COUNTS}) AS last_ends_at,
  (e.kind = 'single' AND EXISTS (SELECT 1 FROM event_dates d WHERE d.event_id = e.id AND d.status = 'cancelled')) AS cancelled,
  (SELECT count(*) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active') AS date_count,
  (SELECT count(*) FROM event_ticket_types t WHERE t.event_id = e.id AND t.kind = 'ticket') AS ticket_count,
  (SELECT count(*) FROM event_ticket_types t WHERE t.event_id = e.id AND t.kind = 'product') AS product_count`

const TABS: Record<EventTab, string> = {
  mendatang: `e.status != 'archived' AND (last_ends_at IS NULL OR last_ends_at >= ?1)`,
  berakhir: `e.status != 'archived' AND last_ends_at < ?1`,
  arsip: `e.status = 'archived'`,
}

export function listEvents(sql: SqlStorage, tab: EventTab, q: string, now = new Date().toISOString()): EventSummary[] {
  const search = q ? ` AND e.title LIKE ?2 ESCAPE '\\'` : ''
  const order = tab === 'mendatang' ? 'next_starts_at IS NULL, next_starts_at' : 'last_ends_at DESC, e.id DESC'
  const params: SqlStorageValue[] = [now]
  if (q) params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
  return sql.exec<SummaryRow>(`SELECT * FROM (SELECT ${SUMMARY} FROM events e) e WHERE ${TABS[tab]}${search} ORDER BY ${order} LIMIT 200`, ...params).toArray().map(summaryOf)
}

function row(sql: SqlStorage, id: number) {
  return sql.exec<EventRow>('SELECT * FROM events WHERE id = ?', id).toArray()[0] ?? null
}

export function getEvent(sql: SqlStorage, id: number, now = new Date().toISOString(), duitkuReady = false): EventDetail | null {
  const event = row(sql, id)
  if (!event) return null
  const summary = summaryOf(sql.exec<SummaryRow>(`SELECT ${SUMMARY} FROM events e WHERE e.id = ?2`, now, id).one())
  const single = event.kind === 'single' ? sql.exec<DateRow>('SELECT * FROM event_dates WHERE event_id = ? ORDER BY starts_at LIMIT 1', id).toArray()[0] : undefined
  return {
    ...summary,
    description: event.description, category: event.category, venue_address: event.venue_address, maps_url: event.maps_url,
    online_url: event.online_url, online_note: event.online_note,
    recurrence: event.recurrence ? JSON.parse(event.recurrence) as RecurrenceRule : null,
    single_date: single ? dateRow(single) : null,
    setup_dismissed: event.setup_dismissed === 1, settings: eventSettings(event.settings), design: designOf(event.design), ticket_design: ticketDesignOf(event.design), duitku_ready: duitkuReady, mail_ready: mailEnabled(sql),
    has_paid_tickets: sql.exec(`SELECT 1 FROM event_ticket_types WHERE event_id = ? AND price_type IN ('paid', 'tiered', 'donation') LIMIT 1`, id).toArray().length > 0,
    published_at: event.published_at, created_at: event.created_at, updated_at: event.updated_at,
    ...orderCounts(sql, id),
  }
}

/** A slug no other event uses: the wanted one, or it with -2, -3, … appended. */
function freeSlug(sql: SqlStorage, wanted: string, exceptId = 0): string {
  const base = wanted || 'acara'
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base.slice(0, 75)}-${n}`
    if (!sql.exec('SELECT 1 FROM events WHERE slug = ? AND id != ?', candidate, exceptId).toArray().length) return candidate
  }
}

const utc = (local: string, timezone: Timezone) => { const { day, time } = parseLocal(local)!; return toUtc(day, time, timezone) }
/** A one-off event without an end time lasts two hours. */
const endOf = (startUtc: string, endLocal: string | null | undefined, timezone: Timezone) =>
  endLocal ? utc(endLocal, timezone) : new Date(Date.parse(startUtc) + 2 * 3_600_000).toISOString()

/** Creates a draft event with a default ticket category, and a one-off event's date. */
export function createEvent(sql: SqlStorage, input: CreateEventInput): EventDetail {
  const category = (EVENT_CATEGORIES as readonly string[]).includes(input.category) ? input.category : ''
  const { id } = sql.exec<{ id: number }>(`INSERT INTO events (slug, title, description, category, kind, timezone) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    freeSlug(sql, slugify(input.title)), input.title, input.description, category, input.kind, input.timezone).one()
  sql.exec(`INSERT INTO event_ticket_categories (event_id, name, sort) VALUES (?, 'Tiket', 0)`, id)
  createDefaultList(sql, id)
  if (input.kind === 'single' && input.starts_at) {
    const start = utc(input.starts_at, input.timezone)
    sql.exec('INSERT INTO event_dates (event_id, starts_at, ends_at) VALUES (?, ?, ?)', id, start, endOf(start, input.ends_at, input.timezone))
  }
  return getEvent(sql, id)!
}

/** Applies the fields present in the patch. Returns null for a missing event, or an error message (nothing changed). */
export function updateEvent(sql: SqlStorage, id: number, patch: EventPatch, by: By): EventDetail | null | string {
  const event = row(sql, id)
  if (!event) return null
  if (patch.slug !== undefined && patch.slug !== event.slug && sql.exec('SELECT 1 FROM events WHERE slug = ? AND id != ?', patch.slug, id).toArray().length) {
    return 'Alamat halaman itu sudah dipakai acara lain.'
  }
  if (patch.kind === 'single' && event.kind === 'recurring') {
    const count = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM event_dates WHERE event_id = ?`, id).one().n
    if (count > 1) return 'Acara ini punya lebih dari satu jadwal. Hapus jadwal lain dulu sebelum mengubahnya menjadi acara sekali.'
  }
  const timezone = patch.timezone ?? event.timezone
  const kind = patch.kind ?? event.kind
  if (patch.starts_at !== undefined && kind === 'single') {
    const start = utc(patch.starts_at, timezone)
    const end = endOf(start, patch.ends_at, timezone)
    const existing = sql.exec<{ id: number; starts_at: string; ends_at: string }>('SELECT id, starts_at, ends_at FROM event_dates WHERE event_id = ? ORDER BY starts_at LIMIT 1', id).toArray()[0]
    if (existing) {
      const problem = moveDates(sql, { id, kind, timezone }, [{ ...existing, new_starts_at: start, new_ends_at: end }], patch.move ?? null, by)
      if (problem) return problem
    } else sql.exec('INSERT INTO event_dates (event_id, starts_at, ends_at) VALUES (?, ?, ?)', id, start, end)
  }
  const columns = ['title', 'slug', 'category', 'description', 'timezone', 'location_type', 'venue_name', 'venue_address', 'maps_url', 'online_url', 'online_note', 'kind'] as const
  const sets: string[] = []
  const params: SqlStorageValue[] = []
  for (const column of columns) if (patch[column] !== undefined) { sets.push(`${column} = ?`); params.push(patch[column]!) }
  if (patch.setup_dismissed !== undefined) { sets.push('setup_dismissed = ?'); params.push(patch.setup_dismissed ? 1 : 0) }
  if (patch.settings !== undefined) { sets.push('settings = ?'); params.push(JSON.stringify(patch.settings)) }
  if (patch.kind === 'recurring' && event.kind === 'single') sets.push('recurrence = NULL')
  if (sets.length) sql.exec(`UPDATE events SET ${sets.join(', ')}, updated_at = ${NOW} WHERE id = ?`, ...params, id)
  return getEvent(sql, id)
}

/**
 * Draft ↔ live ↔ archived. Publishing records the first publication time. Restoring an archived event makes it a
 * draft, as Hi.Events does, so it is checked again before it goes live.
 */
export function setEventStatus(sql: SqlStorage, id: number, status: EventStatus): EventDetail | null {
  const event = row(sql, id)
  if (!event) return null
  const next = event.status === 'archived' && status === 'live' ? 'draft' : status
  sql.exec(`UPDATE events SET status = ?, published_at = CASE WHEN ? = 'live' THEN COALESCE(published_at, ${NOW}) ELSE published_at END, updated_at = ${NOW} WHERE id = ?`, next, next, id)
  return getEvent(sql, id)
}

/** Copies an event with its categories, tickets, tiers, and taxes, as a draft. A recurring event's dates are not copied. */
export function duplicateEvent(sql: SqlStorage, id: number): EventDetail | null {
  const event = row(sql, id)
  if (!event) return null
  const title = `${event.title.slice(0, 140)} (salinan)`
  const { id: copy } = sql.exec<{ id: number }>(`INSERT INTO events (slug, title, description, category, kind, timezone, location_type, venue_name, venue_address, maps_url, online_url, online_note, cover_key, design, recurrence, settings)
    SELECT ?, ?, description, category, kind, timezone, location_type, venue_name, venue_address, maps_url, online_url, online_note, cover_key, design, recurrence, settings FROM events WHERE id = ? RETURNING id`,
    freeSlug(sql, slugify(title)), title, id).one()
  if (event.kind === 'single') sql.exec(`INSERT INTO event_dates (event_id, starts_at, ends_at, label, capacity) SELECT ?, starts_at, ends_at, label, capacity FROM event_dates WHERE event_id = ? ORDER BY starts_at LIMIT 1`, copy, id)
  const tickets = new Map<number, number>()
  for (const category of sql.exec<{ id: number }>('SELECT id FROM event_ticket_categories WHERE event_id = ? ORDER BY sort, id', id).toArray()) {
    const { id: newCategory } = sql.exec<{ id: number }>(`INSERT INTO event_ticket_categories (event_id, name, description, hidden, sort) SELECT ?, name, description, hidden, sort FROM event_ticket_categories WHERE id = ? RETURNING id`, copy, category.id).one()
    for (const ticket of sql.exec<{ id: number }>('SELECT id FROM event_ticket_types WHERE category_id = ? ORDER BY sort, id', category.id).toArray()) {
      const { id: newTicket } = sql.exec<{ id: number }>(`INSERT INTO event_ticket_types (event_id, category_id, name, description, kind, price_type, price, min_donation, quantity, quantity_scope, min_per_order, max_per_order, sale_starts_at, sale_ends_at, hide_before_sale, hide_after_sale, hide_when_sold_out, show_remaining, collapsed, highlighted, highlight_note, hidden, requires_promo, paused, release_tiers_in_order, sort)
        SELECT ?, ?, name, description, kind, price_type, price, min_donation, quantity, quantity_scope, min_per_order, max_per_order, sale_starts_at, sale_ends_at, hide_before_sale, hide_after_sale, hide_when_sold_out, show_remaining, collapsed, highlighted, highlight_note, hidden, requires_promo, paused, release_tiers_in_order, sort
        FROM event_ticket_types WHERE id = ? RETURNING id`, copy, newCategory, ticket.id).one()
      tickets.set(ticket.id, newTicket)
      sql.exec(`INSERT INTO event_ticket_tiers (ticket_type_id, name, price, quantity, hidden, sort) SELECT ?, name, price, quantity, hidden, sort FROM event_ticket_tiers WHERE ticket_type_id = ?`, newTicket, ticket.id)
      sql.exec(`INSERT INTO event_ticket_taxes_fees (ticket_type_id, tax_fee_id) SELECT ?, tax_fee_id FROM event_ticket_taxes_fees WHERE ticket_type_id = ?`, newTicket, ticket.id)
    }
  }
  copyLists(sql, id, copy, tickets)
  copyGroups(sql, id, copy, tickets)
  copyQuestions(sql, id, copy, tickets)
  copyMailTemplates(sql, id, copy)
  return getEvent(sql, copy)
}

/** Deletes an event and everything under it. Refused once it has orders: archive it instead. */
export function deleteEvent(sql: SqlStorage, id: number): boolean | string {
  if (!row(sql, id)) return false
  if (sql.exec('SELECT 1 FROM event_orders WHERE event_id = ? LIMIT 1', id).toArray().length) return 'Acara ini sudah punya pesanan. Arsipkan saja.'
  // Tickets reference categories without cascade; remove them first.
  sql.exec('DELETE FROM event_ticket_types WHERE event_id = ?', id)
  sql.exec('DELETE FROM events WHERE id = ?', id)
  return true
}

// Saved locations. An event copies a location's fields when the organizer picks it, so editing a location later
// does not move events that already happened there.

export function listLocations(sql: SqlStorage): Location[] {
  return sql.exec<Location>(`SELECT l.id, l.name, l.address, l.maps_url,
    (SELECT count(*) FROM events e WHERE e.venue_name = l.name AND e.status != 'archived') AS event_count
    FROM event_locations l ORDER BY l.name COLLATE NOCASE`).toArray()
}

export function saveLocation(sql: SqlStorage, input: LocationInput, id?: number): Location | null {
  const saved = id === undefined
    ? sql.exec<{ id: number }>('INSERT INTO event_locations (name, address, maps_url) VALUES (?, ?, ?) RETURNING id', input.name, input.address, input.maps_url).toArray()[0]
    : sql.exec<{ id: number }>(`UPDATE event_locations SET name = ?, address = ?, maps_url = ?, updated_at = ${NOW} WHERE id = ? RETURNING id`, input.name, input.address, input.maps_url, id).toArray()[0]
  return saved ? listLocations(sql).find((location) => location.id === saved.id) ?? null : null
}

export function deleteLocation(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM event_locations WHERE id = ? RETURNING id', id).toArray().length !== 0
}

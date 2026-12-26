// Ticket categories, ticket types, and their price tiers. Runs inside the Durable Object, synchronously.
import { parseLocal, type CategoryInput, type TicketCategory, type TicketInput, type TicketTier, type TicketType } from './contract'
import { HOLDS } from './holds'
import { rulesByTicket, setTicketRules } from './taxes'
import { fromUtc, toUtc, type Timezone } from './recurrence'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
const FLAGS = ['hide_before_sale', 'hide_after_sale', 'hide_when_sold_out', 'show_remaining', 'collapsed', 'highlighted', 'hidden', 'requires_promo', 'paused', 'release_tiers_in_order'] as const
type TicketRow = Omit<TicketType, 'tiers' | 'sold' | 'tax_fee_ids' | (typeof FLAGS)[number]> & Record<(typeof FLAGS)[number], number>

const timezoneOf = (sql: SqlStorage, eventId: number) =>
  sql.exec<{ timezone: Timezone }>('SELECT timezone FROM events WHERE id = ?', eventId).toArray()[0]?.timezone ?? null
const utc = (local: string | null, timezone: Timezone) => { if (!local) return null; const { day, time } = parseLocal(local)!; return toUtc(day, time, timezone) }

/** Units held right now per ticket type, on every date (sold). */
function soldByTicket(sql: SqlStorage, eventId: number): Map<number, number> {
  return new Map(sql.exec<{ ticket_type_id: number; units: number }>(`SELECT i.ticket_type_id, SUM(i.quantity - i.cancelled) AS units FROM event_order_items i
    JOIN event_orders o ON o.id = i.order_id WHERE o.event_id = ? AND ${HOLDS} GROUP BY i.ticket_type_id`, eventId, new Date().toISOString()).toArray()
    .map((row) => [row.ticket_type_id, row.units]))
}

/** Whether any order, in any state, includes the ticket: its items point to it, so it can only be hidden. */
const ordered = (sql: SqlStorage, ticketIds: number[]) => ticketIds.length > 0 &&
  sql.exec(`SELECT 1 FROM event_order_items WHERE ticket_type_id IN (${ticketIds.map(() => '?').join(', ')}) LIMIT 1`, ...ticketIds).toArray().length > 0

function ticketOf(row: TicketRow, tiers: TicketTier[], sold: number, taxFeeIds: number[]): TicketType {
  const flags = Object.fromEntries(FLAGS.map((key) => [key, row[key] === 1])) as Record<(typeof FLAGS)[number], boolean>
  return { ...row, ...flags, tiers, sold, tax_fee_ids: taxFeeIds }
}

/** Every category of the event with its tickets, in display order. `sold`: units per ticket, when the caller has them or needs none. */
export function listTickets(sql: SqlStorage, eventId: number, sold = soldByTicket(sql, eventId)): TicketCategory[] | null {
  if (!timezoneOf(sql, eventId)) return null
  const tiers = new Map<number, TicketTier[]>()
  for (const tier of sql.exec<Omit<TicketTier, 'hidden'> & { id: number; ticket_type_id: number; hidden: number }>(`SELECT t.id, t.ticket_type_id, t.name, t.price, t.quantity, t.hidden FROM event_ticket_tiers t
      JOIN event_ticket_types y ON y.id = t.ticket_type_id WHERE y.event_id = ? ORDER BY t.sort, t.id`, eventId).toArray()) {
    const list = tiers.get(tier.ticket_type_id) ?? []
    list.push({ id: tier.id, name: tier.name, price: tier.price, quantity: tier.quantity, hidden: tier.hidden === 1 })
    tiers.set(tier.ticket_type_id, list)
  }
  const rules = rulesByTicket(sql, eventId)
  const tickets = sql.exec<TicketRow>('SELECT * FROM event_ticket_types WHERE event_id = ? ORDER BY sort, id', eventId).toArray()
    .map((row) => ticketOf(row, tiers.get(row.id) ?? [], sold.get(row.id) ?? 0, (rules.get(row.id) ?? []).map((rule) => rule.id)))
  return sql.exec<Omit<TicketCategory, 'tickets' | 'hidden'> & { hidden: number }>('SELECT id, event_id, name, description, hidden, sort FROM event_ticket_categories WHERE event_id = ? ORDER BY sort, id', eventId).toArray()
    .map((category) => ({ ...category, hidden: category.hidden === 1, tickets: tickets.filter((ticket) => ticket.category_id === category.id) }))
}

const categoryBelongs = (sql: SqlStorage, eventId: number, categoryId: number) =>
  sql.exec('SELECT 1 FROM event_ticket_categories WHERE id = ? AND event_id = ?', categoryId, eventId).toArray().length > 0

function writeTiers(sql: SqlStorage, ticketId: number, tiers: TicketTier[]) {
  const keep = tiers.flatMap((tier) => tier.id ? [tier.id] : [])
  sql.exec(`DELETE FROM event_ticket_tiers WHERE ticket_type_id = ?${keep.length ? ` AND id NOT IN (${keep.map(() => '?').join(', ')})` : ''}`, ticketId, ...keep)
  tiers.forEach((tier, sort) => {
    const updated = tier.id && sql.exec('UPDATE event_ticket_tiers SET name = ?, price = ?, quantity = ?, hidden = ?, sort = ? WHERE id = ? AND ticket_type_id = ? RETURNING id',
      tier.name, tier.price, tier.quantity, tier.hidden ? 1 : 0, sort, tier.id, ticketId).toArray().length
    if (!updated) sql.exec('INSERT INTO event_ticket_tiers (ticket_type_id, name, price, quantity, hidden, sort) VALUES (?, ?, ?, ?, ?, ?)', ticketId, tier.name, tier.price, tier.quantity, tier.hidden ? 1 : 0, sort)
  })
}

const COLUMNS = ['category_id', 'name', 'description', 'kind', 'price_type', 'price', 'min_donation', 'quantity', 'quantity_scope', 'min_per_order', 'max_per_order', 'sale_starts_at', 'sale_ends_at', 'highlight_note', ...FLAGS] as const
function values(input: TicketInput, timezone: Timezone): SqlStorageValue[] {
  return COLUMNS.map((column) => {
    if (column === 'sale_starts_at' || column === 'sale_ends_at') return utc(input[column], timezone)
    const value = input[column]
    return typeof value === 'boolean' ? (value ? 1 : 0) : value
  })
}

/** Creates a ticket at the end of its category, or updates one of the event's. Returns the ticket, null, or an error. */
export function saveTicket(sql: SqlStorage, eventId: number, input: TicketInput, ticketId?: number): TicketType | null | string {
  const timezone = timezoneOf(sql, eventId)
  if (!timezone) return null
  if (!categoryBelongs(sql, eventId, input.category_id)) return 'Kategori tidak ditemukan.'
  let id = ticketId
  if (id === undefined) {
    const { sort } = sql.exec<{ sort: number }>('SELECT COALESCE(max(sort) + 1, 0) AS sort FROM event_ticket_types WHERE category_id = ?', input.category_id).one()
    id = sql.exec<{ id: number }>(`INSERT INTO event_ticket_types (event_id, sort, ${COLUMNS.join(', ')}) VALUES (?, ?, ${COLUMNS.map(() => '?').join(', ')}) RETURNING id`,
      eventId, sort, ...values(input, timezone)).one().id
    if (!input.tax_fee_ids) sql.exec(`INSERT INTO event_ticket_taxes_fees (ticket_type_id, tax_fee_id) SELECT ?, id FROM event_taxes_fees WHERE auto_add = 1`, id)
  } else {
    const updated = sql.exec(`UPDATE event_ticket_types SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, updated_at = ${NOW} WHERE id = ? AND event_id = ? RETURNING id`,
      ...values(input, timezone), id, eventId).toArray().length
    if (!updated) return null
  }
  writeTiers(sql, id, input.price_type === 'tiered' ? input.tiers : [])
  if (input.tax_fee_ids) setTicketRules(sql, id, input.tax_fee_ids)
  return listTickets(sql, eventId)!.flatMap((c) => c.tickets).find((t) => t.id === id) ?? null
}

/** The sheet's starting values for an existing ticket: UTC sale times back to local. */
export function ticketInput(ticket: TicketType, timezone: Timezone): TicketInput {
  const local = (instant: string | null) => { if (!instant) return null; const { day, time } = fromUtc(instant, timezone); return `${day}T${time}` }
  const { id: _id, event_id: _event, sort: _sort, sold: _sold, ...rest } = ticket
  return { ...rest, sale_starts_at: local(ticket.sale_starts_at), sale_ends_at: local(ticket.sale_ends_at) }
}

export function duplicateTicket(sql: SqlStorage, eventId: number, ticketId: number): TicketType | null {
  const timezone = timezoneOf(sql, eventId)
  const ticket = timezone && listTickets(sql, eventId)!.flatMap((c) => c.tickets).find((t) => t.id === ticketId)
  if (!timezone || !ticket) return null
  const input = ticketInput(ticket, timezone)
  const copy = saveTicket(sql, eventId, { ...input, name: `${ticket.name.slice(0, 90)} (salinan)`, tiers: input.tiers.map(({ id: _id, ...tier }) => tier) })
  return typeof copy === 'string' ? null : copy
}

/** Deletes a ticket nobody bought; one with sales must be hidden instead. */
export function deleteTicket(sql: SqlStorage, eventId: number, ticketId: number): boolean | string {
  if (ordered(sql, [ticketId])) return 'Tiket ini sudah dipesan. Sembunyikan saja agar tidak tampil lagi.'
  return sql.exec('DELETE FROM event_ticket_types WHERE id = ? AND event_id = ? RETURNING id', ticketId, eventId).toArray().length > 0
}

/** Sets the order of the given tickets (all in one category of the event). */
export function sortTickets(sql: SqlStorage, eventId: number, ids: number[]): boolean {
  const owned = sql.exec<{ id: number }>(`SELECT id FROM event_ticket_types WHERE event_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, eventId, ...ids).toArray()
  if (owned.length !== ids.length) return false
  ids.forEach((id, sort) => sql.exec('UPDATE event_ticket_types SET sort = ? WHERE id = ?', sort, id))
  return true
}

export function saveCategory(sql: SqlStorage, eventId: number, input: CategoryInput, categoryId?: number): boolean | null {
  if (!timezoneOf(sql, eventId)) return null
  if (categoryId === undefined) {
    const { sort } = sql.exec<{ sort: number }>('SELECT COALESCE(max(sort) + 1, 0) AS sort FROM event_ticket_categories WHERE event_id = ?', eventId).one()
    sql.exec('INSERT INTO event_ticket_categories (event_id, name, description, hidden, sort) VALUES (?, ?, ?, ?, ?)', eventId, input.name, input.description, input.hidden ? 1 : 0, sort)
    return true
  }
  return sql.exec('UPDATE event_ticket_categories SET name = ?, description = ?, hidden = ? WHERE id = ? AND event_id = ? RETURNING id', input.name, input.description, input.hidden ? 1 : 0, categoryId, eventId).toArray().length > 0
}

/** Deletes a category and its tickets. The last category stays; a category with sold tickets too. */
export function deleteCategory(sql: SqlStorage, eventId: number, categoryId: number): boolean | string {
  const categories = listTickets(sql, eventId)
  const category = categories?.find((c) => c.id === categoryId)
  if (!categories || !category) return false
  if (categories.length === 1) return 'Kategori terakhir tidak bisa dihapus.'
  if (ordered(sql, category.tickets.map((ticket) => ticket.id))) return 'Kategori ini berisi tiket yang sudah dipesan.'
  sql.exec('DELETE FROM event_ticket_types WHERE category_id = ?', categoryId)
  sql.exec('DELETE FROM event_ticket_categories WHERE id = ?', categoryId)
  return true
}

export function sortCategories(sql: SqlStorage, eventId: number, ids: number[]): boolean {
  const owned = sql.exec<{ id: number }>(`SELECT id FROM event_ticket_categories WHERE event_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, eventId, ...ids).toArray()
  if (owned.length !== ids.length) return false
  ids.forEach((id, sort) => sql.exec('UPDATE event_ticket_categories SET sort = ? WHERE id = ?', sort, id))
  return true
}

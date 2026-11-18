// Whether units fit on a date right now, ignoring what only limits buyers (visibility, sale windows, pauses, tier
// order): for a payment that arrived after its order expired, an order the organizer adds by hand, and a ticket change.
// Runs inside the Durable Object, inside the write that depends on the answer.
import { dateRemaining, groupLimit, groupProblem, groupsLeft, publicTicket, type PublicTicket } from './availability'
import { activeGroups } from './groups'
import { heldFor } from './checkout'
import { listTickets } from './tickets'
import type { TicketType } from './contract'

export type UnitLine = { ticket_type_id: number; tier_id: number | null; kind: string; quantity: number }

/** The event's tickets with every buyer-only limit lifted, keyed by id. */
export function openTickets(sql: SqlStorage, eventId: number): Map<number, TicketType> {
  return new Map((listTickets(sql, eventId) ?? []).flatMap((c) => c.tickets).map((t) => [t.id, {
    ...t, hidden: false, requires_promo: false, paused: false, sale_starts_at: null, sale_ends_at: null, hide_before_sale: false, hide_after_sale: false,
    hide_when_sold_out: false, release_tiers_in_order: false,
  }]))
}

/** The date's per-ticket settings (price and quantity; visibility does not matter here). */
export function dateOverrides(sql: SqlStorage, dateId: number) {
  return new Map(sql.exec<{ ticket_type_id: number; price: number | null; quantity: number | null }>('SELECT ticket_type_id, price, quantity FROM event_date_tickets WHERE date_id = ?', dateId).toArray()
    .map((r) => [r.ticket_type_id, { hidden: false, price: r.price, quantity: r.quantity }]))
}

/** Each ticket as it stands on the date for the organizer: price on the date, tiers, and units left. */
export function organizerView(sql: SqlStorage, eventId: number, dateId: number, now: string): { tickets: Map<number, PublicTicket>; left: number | null } {
  const date = sql.exec<{ capacity: number | null }>('SELECT capacity FROM event_dates WHERE id = ?', dateId).one()
  const held = heldFor(sql, eventId, dateId, now)
  const left = dateRemaining(date.capacity, held)
  const overrides = dateOverrides(sql, dateId)
  const groups = activeGroups(sql, eventId)
  const groupLeft = groupsLeft(groups, held)
  const tickets = new Map<number, PublicTicket>()
  for (const ticket of openTickets(sql, eventId).values()) tickets.set(ticket.id, publicTicket(ticket, overrides.get(ticket.id), held, left, Date.parse(now), groupLimit(ticket.id, groups, groupLeft))!)
  return { tickets, left }
}

/**
 * Why `lines` do not fit on the date right now, or null when they do. `seats: false` skips the date's capacity (a
 * ticket change keeps its seat).
 */
export function capacityProblem(sql: SqlStorage, eventId: number, dateId: number, lines: UnitLine[], now: string, { seats = true } = {}): string | null {
  const date = sql.exec<{ capacity: number | null; status: string }>('SELECT capacity, status FROM event_dates WHERE id = ?', dateId).one()
  if (date.status !== 'active') return 'Jadwal ini dibatalkan.'
  const held = heldFor(sql, eventId, dateId, now)
  const left = dateRemaining(date.capacity, held)
  const overrides = dateOverrides(sql, dateId)
  const tickets = openTickets(sql, eventId)
  const groups = activeGroups(sql, eventId)
  const groupLeft = groupsLeft(groups, held)
  let taken = 0
  const perTicket = new Map<number, number>()
  const perTier = new Map<number, number>()
  for (const line of lines) {
    const ticket = tickets.get(line.ticket_type_id)
    if (!ticket) return 'Ada tiket yang sudah dihapus.'
    const view = publicTicket(ticket, overrides.get(ticket.id), held, seats ? left : null, Date.parse(now), seats ? groupLimit(ticket.id, groups, groupLeft) : null)!
    if (line.tier_id !== null) {
      const tier = view.tiers.find((t) => t.id === line.tier_id)
      const units = (perTier.get(line.tier_id) ?? 0) + line.quantity
      perTier.set(line.tier_id, units)
      if (tier?.remaining != null && units > tier.remaining) return `${ticket.name} · ${tier.name} tinggal ${tier.remaining}.`
    }
    const units = (perTicket.get(ticket.id) ?? 0) + line.quantity
    perTicket.set(ticket.id, units)
    if (view.remaining !== null && units > view.remaining) return view.remaining === 0 ? `${ticket.name} sudah habis.` : `${ticket.name} tinggal ${view.remaining}.`
    if (line.kind === 'ticket') taken += line.quantity
  }
  if (seats && left !== null && taken > left) return left === 0 ? 'Jadwal ini sudah penuh.' : `Jadwal ini tinggal ${left} kursi.`
  return seats ? groupProblem(groups, groupLeft, perTicket) : null
}

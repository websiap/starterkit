// What a buyer may book on one date: which tickets show, their price there, and how many are left. Pure, so the
// rules are tested on their own; checkout.ts gathers the counts and calls these inside one write.
import type { TicketType } from './contract'
import type { TaxFeeRule } from './pricing'

/** Units held by orders that keep them (reserved and not expired, awaiting payment or transfer, completed). */
export type Held = {
  /** Per ticket type, counted in the ticket's own scope: on this date (per_date) or on every date (total). */
  ticket: Map<number, number>
  /** Per tier, in the scope of its ticket. */
  tier: Map<number, number>
  /** Units of ticket-kind items on this date (products do not use seats). */
  dateTickets: number
  /** Per ticket type, on this date whatever its scope (for kuota bersama). */
  onDate: Map<number, number>
}

/** An active kuota bersama: at most `capacity` units of these tickets together on each date. */
export type CapacityGroup = { id: number; name: string; capacity: number; ticket_ids: number[] }

/** What is left of each group on the date. */
export const groupsLeft = (groups: CapacityGroup[], held: Held) =>
  new Map(groups.map((g) => [g.id, Math.max(0, g.capacity - g.ticket_ids.reduce((sum, id) => sum + (held.onDate.get(id) ?? 0), 0))]))

/** The tightest group limit on a ticket, or null when it is in no group. */
export function groupLimit(ticketId: number, groups: CapacityGroup[], left: Map<number, number>): number | null {
  let limit: number | null = null
  for (const g of groups) if (g.ticket_ids.includes(ticketId)) limit = Math.min(limit ?? Infinity, left.get(g.id) ?? 0)
  return limit
}

/** Why the requested units per ticket overflow a group together, or null. */
export function groupProblem(groups: CapacityGroup[], left: Map<number, number>, perTicket: Map<number, number>): string | null {
  for (const g of groups) {
    const wanted = g.ticket_ids.reduce((sum, id) => sum + (perTicket.get(id) ?? 0), 0)
    const room = left.get(g.id) ?? 0
    if (wanted > room) return room === 0 ? `Kuota ${g.name} sudah habis.` : `Kuota ${g.name} tinggal ${room}.`
  }
  return null
}

/** A ticket's settings on one date (event_date_tickets); absent means the defaults. */
export type DateOverride = { hidden: boolean; price: number | null; quantity: number | null }

export type TicketState = 'available' | 'sold_out' | 'not_started' | 'ended' | 'paused'

export type PublicTier = { id: number; name: string; price: number; remaining: number | null; state: 'available' | 'sold_out' | 'locked' }

export type PublicTicket = {
  id: number
  category_id: number
  name: string
  description: string
  kind: TicketType['kind']
  price_type: TicketType['price_type']
  /** The price on this date (a date's override wins); 0 for free and donation. */
  price: number
  min_donation: number
  min_per_order: number
  max_per_order: number
  /** Units a buyer may still take of this ticket, all tiers together: the ticket's and the date's limits. Null: no limit. */
  remaining: number | null
  show_remaining: boolean
  highlighted: boolean
  highlight_note: string
  collapsed: boolean
  state: TicketState
  sale_starts_at: string | null
  sale_ends_at: string | null
  tiers: PublicTier[]
  /** Taxes and fees added to its price (filled in by the caller). */
  charges: TaxFeeRule[]
}

const min = (...values: (number | null)[]) => values.reduce<number | null>((a, b) => b === null ? a : a === null ? b : Math.min(a, b), null)

/** The tiers of a tiered ticket with what is left of each. With `release_tiers_in_order`, only the first one not sold out is open. */
export function tiersOf(ticket: Pick<TicketType, 'tiers' | 'release_tiers_in_order'>, held: Held['tier']): PublicTier[] {
  let open = false
  return ticket.tiers.filter((tier) => !tier.hidden && tier.id !== undefined).map((tier) => {
    const remaining = tier.quantity === null ? null : Math.max(0, tier.quantity - (held.get(tier.id!) ?? 0))
    const soldOut = remaining === 0
    let state: PublicTier['state'] = soldOut ? 'sold_out' : 'available'
    if (ticket.release_tiers_in_order && !soldOut) { state = open ? 'locked' : 'available'; open = true }
    return { id: tier.id!, name: tier.name, price: tier.price, remaining, state }
  })
}

/**
 * A ticket as the buyer sees it on a date, or null when it does not show at all (hidden, promo only, hidden on this
 * date, or hidden by its sale window or sell-out settings). `dateRemaining` is the date's capacity left (tickets only).
 */
export function publicTicket(ticket: TicketType, override: DateOverride | undefined, held: Held, dateRemaining: number | null, now = Date.now(), groupRemaining: number | null = null): PublicTicket | null {
  if (ticket.hidden || ticket.requires_promo || override?.hidden) return null
  const notStarted = ticket.sale_starts_at !== null && Date.parse(ticket.sale_starts_at) > now
  const ended = ticket.sale_ends_at !== null && Date.parse(ticket.sale_ends_at) <= now
  if ((notStarted && ticket.hide_before_sale) || (ended && ticket.hide_after_sale)) return null

  const quantity = override?.quantity ?? ticket.quantity
  const own = quantity === null ? null : Math.max(0, quantity - (held.ticket.get(ticket.id) ?? 0))
  const tiers = ticket.price_type === 'tiered' ? tiersOf(ticket, held.tier) : []
  // Buyers pick a quantity per tier; the ticket is sold out once no tier is open.
  const tiersLeft = ticket.price_type === 'tiered' && !tiers.some((tier) => tier.state === 'available') ? 0 : null
  const remaining = min(own, ticket.kind === 'ticket' ? dateRemaining : null, tiersLeft, groupRemaining)
  const soldOut = remaining === 0
  if (soldOut && ticket.hide_when_sold_out) return null

  const state: TicketState = ticket.paused ? 'paused' : notStarted ? 'not_started' : ended ? 'ended' : soldOut ? 'sold_out' : 'available'
  return {
    id: ticket.id, category_id: ticket.category_id, name: ticket.name, description: ticket.description, kind: ticket.kind, price_type: ticket.price_type,
    price: ticket.price_type === 'paid' ? override?.price ?? ticket.price : 0,
    min_donation: ticket.min_donation, min_per_order: ticket.min_per_order, max_per_order: ticket.max_per_order,
    remaining, show_remaining: ticket.show_remaining, highlighted: ticket.highlighted, highlight_note: ticket.highlight_note, collapsed: ticket.collapsed,
    state, sale_starts_at: ticket.sale_starts_at, sale_ends_at: ticket.sale_ends_at, tiers, charges: [],
  }
}

/** The date's seats left, or null without a capacity. */
export const dateRemaining = (capacity: number | null, held: Held) => capacity === null ? null : Math.max(0, capacity - held.dateTickets)

/** The tiers a buyer can take now or once the ones before them sell out. */
export const openTiers = (tiers: PublicTier[]) => tiers.filter((tier) => tier.state !== 'sold_out')

/** The lowest price of a way into an event, per kind of price; null when there is none of that kind. */
export type EntryPrices = { free: boolean; donation: number | null; paid: number | null }

/** Over tickets on sale now or announced for later. Products are extras, not a way in. Null: no ticket can be bought. */
export function entryPrices(tickets: PublicTicket[]): EntryPrices | null {
  const prices: EntryPrices = { free: false, donation: null, paid: null }
  let any = false
  for (const ticket of tickets) {
    if (ticket.kind !== 'ticket' || (ticket.state !== 'available' && ticket.state !== 'not_started')) continue
    any = true
    if (ticket.price_type === 'donation') { prices.donation = min(prices.donation, ticket.min_donation); continue }
    for (const price of ticket.price_type === 'tiered' ? openTiers(ticket.tiers).map((tier) => tier.price) : [ticket.price]) {
      if (price === 0) prices.free = true
      else prices.paid = min(prices.paid, price)
    }
  }
  return any ? prices : null
}

// The public side: event pages, availability, reserving, buyer details, and the order link. Runs inside the Durable
// Object. Every check that guards stock and the writes that depend on it run synchronously in one call, so two buyers
// can never take the same last seat.
import { eventSettings, normalizePhone, type Promo, type AttendeeInput, type DetailsInput, type PaymentMethod, type PublicPayment, type OrderStatus, type OrganizerPage, type PublicDate, type PublicEvent, type PublicOrder, type ReserveInput, type TicketType } from './contract'
import { dateRemaining, entryPrices, groupLimit, groupProblem, groupsLeft, publicTicket, type DateOverride, type EntryPrices, type Held, type PublicTicket } from './availability'
import { activeGroups } from './groups'
import { duitkuReady, DUITKU_URLS } from './duitku'
import { HOLDS, WAITING } from './holds'
import { priceLine, promoDiscounts, totals, type PricedLine } from './pricing'
import { usablePromo } from './promos'
import { designOf, ticketLook } from './design'
import { queueOrderMail } from './mails'
import { appliesTo, checkAnswers } from './answers'
import { attendeeQuestions, listQuestions, orderQuestions, storeAnswers } from './questions'
import { insertCharges, orderCharges, rulesByTicket } from './taxes'
import { listTickets } from './tickets'
import { changesOf, closedBy, noticeFor, refundable } from './notices'
import { declineOf, hasTarget } from './refunds'
import type { Timezone } from './recurrence'
import { getSetting } from '@/features/settings/read'
import { DO_PUBLIC_TTL_MS, DO_STOCK_TTL_MS, eventCacheOf, setBounded } from './cache'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function randomCode(length: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}
export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export type EventRow = { id: number; slug: string; title: string; description: string; category: string; kind: 'single' | 'recurring'; status: PublicEvent['status']; timezone: Timezone
  location_type: 'venue' | 'online'; venue_name: string; venue_address: string; maps_url: string; online_url: string; online_note: string; cover_key: string | null; design: string; settings: string }

/** Units held per date, ticket, and tier; `until` is when the first of them lapses (null: none does). */
export type HeldRow = { date_id: number; ticket_type_id: number; tier_id: number | null; kind: string; quantity_scope: string; units: number; until: string | null }

const heldRows = (sql: SqlStorage, eventId: number, now: string) => sql.exec<HeldRow>(
  `SELECT o.date_id, i.ticket_type_id, i.tier_id, i.kind, t.quantity_scope, SUM(i.quantity - i.cancelled) AS units, min(CASE WHEN o.status != 'completed' THEN o.reserved_until END) AS until
   FROM event_order_items i JOIN event_orders o ON o.id = i.order_id JOIN event_ticket_types t ON t.id = i.ticket_type_id
   WHERE o.event_id = ? AND ${HOLDS} GROUP BY o.date_id, i.ticket_type_id, i.tier_id, i.kind`, eventId, now).toArray()

/** What each date holds, from the event's held rows: a ticket counted in total counts its units of every date. */
function heldByDate(rows: HeldRow[]): (dateId: number) => Held {
  const add = (map: Map<number, number>, id: number, units: number) => map.set(id, (map.get(id) ?? 0) + units)
  const total: Pick<Held, 'ticket' | 'tier'> = { ticket: new Map(), tier: new Map() }
  const byDate = new Map<number, HeldRow[]>()
  for (const row of rows) {
    byDate.set(row.date_id, [...byDate.get(row.date_id) ?? [], row])
    if (row.quantity_scope === 'per_date') continue
    add(total.ticket, row.ticket_type_id, row.units)
    if (row.tier_id !== null) add(total.tier, row.tier_id, row.units)
  }
  return (dateId) => {
    const held: Held = { ticket: new Map(total.ticket), tier: new Map(total.tier), dateTickets: 0, onDate: new Map() }
    for (const row of byDate.get(dateId) ?? []) {
      if (row.kind === 'ticket') held.dateTickets += row.units
      add(held.onDate, row.ticket_type_id, row.units)
      if (row.quantity_scope !== 'per_date') continue
      add(held.ticket, row.ticket_type_id, row.units)
      if (row.tier_id !== null) add(held.tier, row.tier_id, row.units)
    }
    return held
  }
}

/** The units each ticket, tier, and the date hold for a date of an event. */
export const heldFor = (sql: SqlStorage, eventId: number, dateId: number, now: string): Held => heldByDate(heldRows(sql, eventId, now))(dateId)

function eventBySlug(sql: SqlStorage, slug: string) {
  return sql.exec<EventRow>('SELECT * FROM events WHERE slug = ?', slug).toArray()[0] ?? null
}

/** A live event's public page data, or a draft one when `preview` (signed-in staff). Null otherwise. */
export function publicEvent(sql: SqlStorage, slug: string, preview: boolean, explicitNow?: string): PublicEvent | null {
  const nowMs = Date.now()
  const now = explicitNow ?? new Date(nowMs).toISOString()
  const cache = !explicitNow && !preview ? eventCacheOf(sql) : null
  if (cache) {
    const hit = cache.events.get(slug)
    if (hit && hit.expiresAt > nowMs) return hit.value
  }
  const event = eventBySlug(sql, slug)
  if (!event || event.status === 'archived' || (event.status === 'draft' && !preview)) {
    if (cache) setBounded(cache.events, slug, { value: null, expiresAt: nowMs + DO_PUBLIC_TTL_MS })
    return null
  }
  const dates = sql.exec<Omit<PublicDate, 'remaining'> & { capacity: number | null; held: number }>(`SELECT d.id, d.starts_at, d.ends_at, d.label, d.capacity,
      COALESCE((SELECT SUM(i.quantity - i.cancelled) FROM event_order_items i JOIN event_orders o ON o.id = i.order_id WHERE o.date_id = d.id AND i.kind = 'ticket' AND ${HOLDS}), 0) AS held
    FROM event_dates d WHERE d.event_id = ? AND d.status = 'active' AND d.ends_at > ? ORDER BY d.starts_at LIMIT 400`, now, event.id, now).toArray()
  const cancelled = event.kind === 'single' && dates.length === 0 ? sql.exec<{ starts_at: string; ends_at: string }>(`SELECT starts_at, ends_at FROM event_dates WHERE event_id = ? AND status = 'cancelled' LIMIT 1`, event.id).toArray()[0] : undefined
  const result: PublicEvent = {
    id: event.id, slug: event.slug, title: event.title, description: event.description, category: event.category, kind: event.kind, status: event.status,
    timezone: event.timezone, location_type: event.location_type, venue_name: event.venue_name, venue_address: event.venue_address, maps_url: event.maps_url, cover_key: event.cover_key,
    dates: dates.map(({ capacity, held, ...date }) => ({ ...date, remaining: capacity === null ? null : Math.max(0, capacity - held) })),
    cancelled: cancelled ?? null,
    price_display: eventSettings(event.settings).price_display,
    design: designOf(event.design),
    seo: (({ seo_title, seo_description, seo_index }) => ({ title: seo_title, description: seo_description, index: seo_index }))(eventSettings(event.settings)),
  }
  if (cache) setBounded(cache.events, slug, { value: result, expiresAt: nowMs + DO_PUBLIC_TTL_MS })
  return result
}

export type PublicCategory = { id: number; name: string; description: string; tickets: PublicTicket[] }

function overridesFor(sql: SqlStorage, dateId: number) {
  return new Map(sql.exec<Omit<DateOverride, 'hidden'> & { ticket_type_id: number; hidden: number }>('SELECT ticket_type_id, hidden, price, quantity FROM event_date_tickets WHERE date_id = ?', dateId).toArray()
    .map((row) => [row.ticket_type_id, { hidden: row.hidden === 1, price: row.price, quantity: row.quantity }]))
}

function bookableDate(sql: SqlStorage, eventId: number, dateId: number, now: string) {
  return sql.exec<{ id: number; capacity: number | null }>(`SELECT id, capacity FROM event_dates WHERE id = ? AND event_id = ? AND status = 'active' AND ends_at > ?`, dateId, eventId, now).toArray()[0] ?? null
}

/** What a buyer can book on a date, by category. Null when the event or date is not open. */
export function publicTickets(sql: SqlStorage, slug: string, dateId: number, preview: boolean, promoCode = '', explicitNow?: string): PublicCategory[] | null {
  const nowMs = Date.now()
  const now = explicitNow ?? new Date(nowMs).toISOString()
  const cache = !explicitNow && !preview ? eventCacheOf(sql) : null
  const cacheKey = `${slug}:${dateId}:${promoCode.toUpperCase()}`
  if (cache) {
    const hit = cache.tickets.get(cacheKey)
    if (hit && hit.expiresAt > nowMs) return hit.value
  }
  const event = eventBySlug(sql, slug)
  if (!event || event.status === 'archived' || (event.status === 'draft' && !preview)) {
    if (cache) setBounded(cache.tickets, cacheKey, { value: null, expiresAt: nowMs + DO_PUBLIC_TTL_MS })
    return null
  }
  const date = bookableDate(sql, event.id, dateId, now)
  if (!date) {
    if (cache) setBounded(cache.tickets, cacheKey, { value: null, expiresAt: nowMs + DO_PUBLIC_TTL_MS })
    return null
  }
  const held = heldFor(sql, event.id, dateId, now)
  const overrides = overridesFor(sql, dateId)
  const left = dateRemaining(date.capacity, held)
  const rules = rulesByTicket(sql, event.id)
  const groups = activeGroups(sql, event.id)
  const groupLeft = groupsLeft(groups, held)
  const promo = promoCode ? usablePromo(sql, event.id, promoCode, now) : null
  const unlock = unlocker(typeof promo === 'string' ? null : promo)
  const result = (listTickets(sql, event.id) ?? []).filter((category) => !category.hidden).map((category) => ({
    id: category.id, name: category.name, description: category.description,
    tickets: category.tickets.flatMap((original) => {
      const ticket = unlock(original)
      const view = publicTicket(ticket, overrides.get(ticket.id), held, left, Date.parse(now), groupLimit(ticket.id, groups, groupLeft))
      return view ? [{ ...view, charges: rules.get(ticket.id) ?? [] }] : []
    }),
  })).filter((category) => category.tickets.length > 0)
  if (cache) setBounded(cache.tickets, cacheKey, { value: result, expiresAt: nowMs + DO_PUBLIC_TTL_MS })
  return result
}

/** With a usable code, its tickets that show only with a code are open like any other. */
const unlocker = (promo: Promo | null) => (ticket: TicketType): TicketType =>
  promo && ticket.requires_promo && (promo.ticket_type_ids === null || promo.ticket_type_ids.includes(ticket.id)) ? { ...ticket, requires_promo: false } : ticket

const timeoutOf = (settings: string) => eventSettings(settings).order_timeout_minutes

/**
 * Reserves the requested units for the order timeout. Every limit is checked here, against units held right now:
 * the ticket's state and per-order limits, its quantity, the tier's, and the date's capacity.
 */
export function reserve(sql: SqlStorage, slug: string, input: ReserveInput, nowMs = Date.now()): { code: string; token: string; reserved_until: string } | string | null {
  const now = new Date(nowMs).toISOString()
  const event = eventBySlug(sql, slug)
  if (!event || event.status !== 'live') return null
  const date = bookableDate(sql, event.id, input.date_id, now)
  if (!date) return 'Tanggal ini sudah tidak tersedia. Pilih tanggal lain.'
  const held = heldFor(sql, event.id, date.id, now)
  const overrides = overridesFor(sql, date.id)
  const left = dateRemaining(date.capacity, held)
  const promo = input.promo_code ? usablePromo(sql, event.id, input.promo_code, now) : null
  if (typeof promo === 'string') return promo
  const unlock = unlocker(promo)
  const tickets = new Map((listTickets(sql, event.id) ?? []).filter((c) => !c.hidden).flatMap((c) => c.tickets).map((t) => [t.id, unlock(t)]))
  const groups = activeGroups(sql, event.id)
  const groupLeft = groupsLeft(groups, held)
  const viewOf = (ticket: TicketType) => publicTicket(ticket, overrides.get(ticket.id), held, left, nowMs, groupLimit(ticket.id, groups, groupLeft))

  const lines: { ticket: TicketType; tier_id: number | null; name: string; unit_price: number; quantity: number }[] = []
  const perTicket = new Map<number, number>()
  const perTier = new Map<number, number>()
  for (const item of input.items) {
    const ticket = tickets.get(item.ticket_type_id)
    const view = ticket && viewOf(ticket)
    if (!ticket || !view) return 'Ada tiket yang tidak tersedia. Muat ulang halaman.'
    if (view.state !== 'available') return `${ticket.name} sedang tidak dijual.`
    let unit = view.price
    let name = ticket.name
    let tierId: number | null = null
    if (ticket.price_type === 'tiered') {
      const tier = view.tiers.find((t) => t.id === item.tier_id)
      if (!tier || tier.state !== 'available') return `Harga ${ticket.name} yang dipilih sudah tidak tersedia.`
      unit = tier.price; name = `${ticket.name} · ${tier.name}`; tierId = tier.id
      const taken = (perTier.get(tier.id) ?? 0) + item.quantity
      if (tier.remaining !== null && taken > tier.remaining) return `${name} tinggal ${tier.remaining}.`
      perTier.set(tier.id, taken)
    } else if (ticket.price_type === 'donation') {
      const amount = item.amount ?? ticket.min_donation
      if (amount < ticket.min_donation) return `Donasi minimum untuk ${ticket.name} adalah Rp${ticket.min_donation.toLocaleString('id-ID')}.`
      unit = amount
    }
    perTicket.set(ticket.id, (perTicket.get(ticket.id) ?? 0) + item.quantity)
    lines.push({ ticket, tier_id: tierId, name, unit_price: unit, quantity: item.quantity })
  }
  let seats = 0
  for (const [id, quantity] of perTicket) {
    const ticket = tickets.get(id)!
    const view = viewOf(ticket)!
    if (quantity < ticket.min_per_order) return `Minimal ${ticket.min_per_order} ${ticket.name} per pesanan.`
    if (quantity > ticket.max_per_order) return `Maksimal ${ticket.max_per_order} ${ticket.name} per pesanan.`
    if (view.remaining !== null && quantity > view.remaining) return view.remaining === 0 ? `${ticket.name} sudah habis.` : `${ticket.name} tinggal ${view.remaining}.`
    if (ticket.kind === 'ticket') seats += quantity
  }
  if (left !== null && seats > left) return left === 0 ? 'Tanggal ini sudah penuh.' : `Tanggal ini tinggal ${left} kursi.`
  const shared = groupProblem(groups, groupLeft, perTicket)
  if (shared) return shared

  const rules = rulesByTicket(sql, event.id)
  const discounts = promoDiscounts(lines.map((line) => ({ ...line, ticket_type_id: line.ticket.id })), promo)
  const priced = lines.map((line, i) => ({ ...line, ticket_type_id: line.ticket.id, kind: line.ticket.kind, discount: discounts[i], charges: rules.get(line.ticket.id) ?? [] }))
  // The code counts as used when it touches the order: a discount, or a ticket it applies to.
  const promoId = promo && lines.some((line) => promo.ticket_type_ids === null || promo.ticket_type_ids.includes(line.ticket.id)) ? promo.id : null
  const amounts = totals(priced)
  const reservedUntil = new Date(nowMs + timeoutOf(event.settings) * 60_000).toISOString()
  const code = newOrderCode(sql)
  const token = randomToken()
  const { id } = sql.exec<{ id: number }>(`INSERT INTO event_orders (code, token, event_id, date_id, status, subtotal, discount, tax, fee, total, reserved_until, promo_code_id)
    VALUES (?, ?, ?, ?, 'reserved', ?, ?, ?, ?, ?, ?, ?) RETURNING id`, code, token, event.id, date.id, amounts.subtotal, amounts.discount, amounts.tax, amounts.fee, amounts.total, reservedUntil, promoId).one()
  insertLines(sql, id, priced)
  log(sql, id, 'created', 'pembeli', promoId && promo ? `Kode promo ${promo.code}` : '')
  return { code, token, reserved_until: reservedUntil }
}

export type OrderLine = PricedLine & { ticket_type_id: number; tier_id: number | null; kind: string; name: string }

/** Inserts an order's items with their discount, taxes, and fees (one row per charge). Returns the item ids, in order. */
export function insertLines(sql: SqlStorage, orderId: number, lines: OrderLine[]): number[] {
  return lines.map((line) => {
    const amounts = priceLine(line)
    const { id } = sql.exec<{ id: number }>('INSERT INTO event_order_items (order_id, ticket_type_id, tier_id, kind, name, unit_price, quantity, discount, tax, fee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      orderId, line.ticket_type_id, line.tier_id, line.kind, line.name, line.unit_price, line.quantity, amounts.discount, amounts.tax, amounts.fee).one()
    insertCharges(sql, id, amounts.charges)
    return id
  })
}

export const promoCodeOf = (sql: SqlStorage, id: number | null) =>
  id === null ? null : sql.exec<{ code: string }>('SELECT code FROM event_promo_codes WHERE id = ?', id).toArray()[0]?.code ?? null

/** An order code no order uses yet, e.g. `AC-7K2Q9M`. */
export function newOrderCode(sql: SqlStorage) {
  let code = ''
  do code = `AC-${randomCode(6)}`; while (sql.exec('SELECT 1 FROM event_orders WHERE code = ?', code).toArray().length)
  return code
}

/** One attendee for one unit of an order item, with a fresh ticket code (the QR payload). */
export function insertAttendee(sql: SqlStorage, order: { id: number; event_id: number; date_id: number }, itemId: number, attendee: AttendeeInput): number {
  let code = ''
  do code = randomCode(10); while (sql.exec('SELECT 1 FROM event_attendees WHERE code = ?', code).toArray().length)
  return sql.exec<{ id: number }>(`INSERT INTO event_attendees (code, order_id, order_item_id, event_id, date_id, ticket_type_id, name, email, phone)
    SELECT ?, ?, i.id, ?, ?, i.ticket_type_id, ?, ?, ? FROM event_order_items i WHERE i.id = ? RETURNING id`,
    code, order.id, order.event_id, order.date_id, attendee.name, attendee.email, attendee.phone, itemId).one().id
}

export function log(sql: SqlStorage, orderId: number, action: string, actor = '', detail = '') {
  sql.exec('INSERT INTO event_order_log (order_id, action, actor, detail) VALUES (?, ?, ?, ?)', orderId, action, actor, detail)
}

export type OrderRow = { id: number; code: string; token: string; event_id: number; date_id: number; status: OrderStatus; name: string; email: string; phone: string
  subtotal: number; discount: number; total: number; promo_code_id: number | null; reserved_until: string | null; created_at: string; completed_at: string | null
  payment_method: string | null; payment_reported_at: string | null; paid_at: string | null; refunded: number; date_change_id: number | null }

export function orderRow(sql: SqlStorage, code: string, token: string) {
  const order = sql.exec<OrderRow>('SELECT * FROM event_orders WHERE code = ?', code.toUpperCase()).toArray()[0]
  return order && sameSecret(order.token, token) ? order : null
}

/** A waiting order past its time reads as expired even before the alarm marks it. */
export const effectiveStatus = (order: Pick<OrderRow, 'status' | 'reserved_until'>, now: string): OrderStatus =>
  (WAITING as readonly string[]).includes(order.status) && order.reserved_until !== null && order.reserved_until <= now ? 'expired' : order.status

/** How this event's buyers may pay, given the event's settings and whether Duitku is set up. */
export function paymentMethods(settingsJson: string, duitku: boolean): PaymentMethod[] {
  const settings = eventSettings(settingsJson)
  return [...(settings.duitku && duitku ? ['qris', 'pop'] as const : []), ...(settings.transfer ? ['transfer'] as const : [])]
}

function paymentOf(sql: SqlStorage, env: object, order: OrderRow, event: EventRow): PublicPayment {
  const settings = eventSettings(event.settings)
  const current = sql.exec<{ method: 'qris' | 'pop'; qr_string: string; reference: string; expires_at: string }>(
    `SELECT method, qr_string, reference, expires_at FROM event_payments WHERE order_id = ? AND status = 'pending' AND reference != '' ORDER BY id DESC LIMIT 1`, order.id).toArray()[0]
  const mode = getSetting(sql, 'event.duitkuMode') === 'sandbox' ? 'sandbox' : 'production'
  return {
    methods: paymentMethods(event.settings, duitkuReady(sql, env)),
    current: current ? { ...current, pop_script: DUITKU_URLS[mode].popScriptUrl } : null,
    transfer_instructions: order.payment_method === 'transfer' || settings.transfer ? settings.transfer_instructions || getSetting(sql, 'event.transferInstructions') : '',
    reported_at: order.payment_reported_at,
  }
}

function toPublic(sql: SqlStorage, env: object, order: OrderRow, now: string): PublicOrder {
  const event = sql.exec<EventRow>('SELECT * FROM events WHERE id = ?', order.event_id).one()
  const date = sql.exec<{ starts_at: string; ends_at: string; label: string | null }>('SELECT starts_at, ends_at, label FROM event_dates WHERE id = ?', order.date_id).one()
  const items = sql.exec<PublicOrder['items'][number] & { ticket_type_id: number }>('SELECT id, ticket_type_id, name, kind, unit_price, quantity FROM event_order_items WHERE order_id = ? ORDER BY id', order.id).toArray()
  const ticketIds = [...new Set(items.map((item) => item.ticket_type_id))]
  const attendees = sql.exec<PublicOrder['attendees'][number]>(`SELECT a.code, a.name, i.name AS ticket, a.status FROM event_attendees a JOIN event_order_items i ON i.id = a.order_item_id WHERE a.order_id = ? ORDER BY a.id`, order.id).toArray()
  const status = effectiveStatus(order, now)
  const look = ticketLook(sql, event.design)
  const active = status === 'completed' || (WAITING as readonly string[]).includes(status)
  const notice = active ? noticeFor(changesOf(sql, order.date_id), order.id, date) : null
  const closed = active ? null : closedBy(sql, order.date_change_id)
  const due = status === 'needs_refund' ? refundable(order) : 0
  return {
    code: order.code, status,
    event: { title: event.title, slug: event.slug, timezone: event.timezone, location_type: event.location_type, venue_name: event.venue_name, venue_address: event.venue_address, maps_url: event.maps_url,
      online_url: status === 'completed' ? event.online_url : '', online_note: status === 'completed' ? event.online_note : '' },
    // The note may hold what only ticket holders should read: sent once tickets are issued.
    ticket_look: status === 'completed' || status === 'awaiting_transfer' ? look : { ...look, note: '' },
    date: { ...date, ...closed?.times }, name: order.name, email: order.email, phone: order.phone, items,
    slots: items.filter((item) => item.kind === 'ticket').flatMap((item) => Array.from({ length: item.quantity }, () => ({ item_id: item.id, ticket_type_id: item.ticket_type_id, ticket: item.name }))),
    questions: listQuestions(sql, event.id).filter((q) => !q.hidden_at_checkout && (q.applies_to === 'order' ? appliesTo(q, ticketIds) : ticketIds.some((id) => appliesTo(q, [id])))),
    attendee_details: eventSettings(event.settings).attendee_details,
    attendees, subtotal: order.subtotal, discount: order.discount, total: order.total, charges: orderCharges(sql, order.id), promo_code: promoCodeOf(sql, order.promo_code_id), reserved_until: (WAITING as readonly string[]).includes(status) ? order.reserved_until : null,
    created_at: order.created_at, completed_at: order.completed_at,
    details_done: order.name !== '', payment: paymentOf(sql, env, order, event),
    names_editable: namesEditable(status, date.starts_at, now) && attendees.some((a) => a.status === 'active'),
    moved: notice && { starts_at: notice.starts_at, ends_at: notice.ends_at, reason: notice.reason }, decline: declineOf(sql, order, status, notice, now),
    closed_by: closed?.by ?? null, closed_reason: closed?.reason ?? '', refund_due: due > 0 ? { amount: due, target_saved: hasTarget(sql, order.id) } : null, refunded: order.refunded,
  }
}

/** Buyers may rename attendees of a confirmed order until its date starts. */
const namesEditable = (status: OrderStatus, startsAt: string, now: string) => (status === 'completed' || status === 'awaiting_transfer') && startsAt > now

/** The buyer renames attendees from the order page. Only active attendees of this order; logged. */
export function renameAttendees(sql: SqlStorage, code: string, token: string, names: { code: string; name: string }[], now = new Date().toISOString()): true | string | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  const startsAt = sql.exec<{ starts_at: string }>('SELECT starts_at FROM event_dates WHERE id = ?', order.date_id).one().starts_at
  if (!namesEditable(effectiveStatus(order, now), startsAt, now)) return 'Nama peserta sudah tidak bisa diubah.'
  const current = new Map(sql.exec<{ code: string; name: string }>(`SELECT code, name FROM event_attendees WHERE order_id = ? AND status = 'active'`, order.id).toArray().map((a) => [a.code, a.name]))
  if (names.some((n) => !current.has(n.code))) return 'Ada peserta yang tidak ditemukan. Muat ulang halaman.'
  const changed = names.filter((n) => current.get(n.code) !== n.name)
  for (const n of changed) sql.exec('UPDATE event_attendees SET name = ? WHERE order_id = ? AND code = ?', n.name, order.id, n.code)
  if (changed.length) log(sql, order.id, 'attendees_renamed', 'pembeli', changed.map((n) => `${current.get(n.code)} → ${n.name}`).join(', '))
  return true
}

export function publicOrder(sql: SqlStorage, env: object, code: string, token: string, now = new Date().toISOString()): PublicOrder | null {
  const order = orderRow(sql, code, token)
  return order ? toPublic(sql, env, order, now) : null
}

/**
 * Step 2: the buyer's details and one attendee per ticket. A free order completes here. A paid one stays reserved
 * and goes on to step 3, which needs a way to pay.
 */
export function submitDetails(sql: SqlStorage, env: object, code: string, token: string, input: DetailsInput, origin: string, now = new Date().toISOString()): PublicOrder | null | string {
  const order = orderRow(sql, code, token)
  if (!order) return null
  if (effectiveStatus(order, now) !== 'reserved') return 'Pesanan ini sudah tidak bisa diubah. Mulai pesanan baru dari halaman acara.'
  const view = toPublic(sql, env, order, now)
  if (input.attendees.length !== view.slots.length) return 'Lengkapi data setiap peserta.'
  if (order.total > 0 && view.payment.methods.length === 0) return 'Pembayaran belum tersedia untuk acara ini. Hubungi penyelenggara.'
  // Every answer is checked before anything is written.
  const questions = listQuestions(sql, order.event_id)
  const orderScope = orderQuestions(questions, [...new Set(view.slots.map((slot) => slot.ticket_type_id))])
  const orderValues = checkAnswers(orderScope, input.answers ?? {})
  if (typeof orderValues === 'string') return orderValues
  const attendeeValues: { question_id: number; value: string }[][] = []
  for (const [index, slot] of view.slots.entries()) {
    const values = checkAnswers(attendeeQuestions(questions, slot.ticket_type_id), input.attendees[index]!.answers ?? {}, { label: `Peserta ${index + 1}: ` })
    if (typeof values === 'string') return values
    attendeeValues.push(values)
  }
  // "Pakai data pemesan": every ticket in the buyer's name.
  const buyer = view.attendee_details === 'buyer'
  sql.exec('DELETE FROM event_attendees WHERE order_id = ?', order.id)
  sql.exec('DELETE FROM event_answers WHERE order_id = ?', order.id)
  storeAnswers(sql, order.id, null, orderValues, [])
  view.slots.forEach((slot, index) => {
    const attendee = buyer ? { name: input.name, email: input.email, phone: input.phone } : input.attendees[index]!
    const attendeeId = insertAttendee(sql, order, slot.item_id, attendee)
    storeAnswers(sql, order.id, attendeeId, attendeeValues[index]!, [])
  })
  sql.exec(`UPDATE event_orders SET name = ?, email = ?, phone = ?, origin = ?, updated_at = ${NOW} WHERE id = ?`, input.name, input.email, input.phone, origin, order.id)
  if (order.total === 0) {
    sql.exec(`UPDATE event_orders SET status = 'completed', payment_method = 'free', completed_at = ${NOW}, reserved_until = NULL WHERE id = ?`, order.id)
    log(sql, order.id, 'completed', 'pembeli', 'Pesanan gratis')
    queueOrderMail(sql, order.id, 'completed')
  } else log(sql, order.id, 'details', 'pembeli')
  return publicOrder(sql, env, code, token, now)
}

/** The buyer leaves checkout: a reserved order is cancelled and its units go back. */
export function cancelReserved(sql: SqlStorage, code: string, token: string, now = new Date().toISOString()): boolean | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  if (effectiveStatus(order, now) !== 'reserved') return false
  sql.exec(`UPDATE event_orders SET status = 'cancelled', reserved_until = NULL, updated_at = ${NOW} WHERE id = ?`, order.id)
  sql.exec(`UPDATE event_attendees SET status = 'cancelled' WHERE order_id = ?`, order.id)
  log(sql, order.id, 'cancelled', 'pembeli', 'Keluar dari checkout')
  return true
}

/** Finds an order by its code and the buyer's email or WhatsApp number: the way back to a lost order link. */
export function lookupOrder(sql: SqlStorage, code: string, contact: string): { code: string; token: string } | null {
  const order = sql.exec<{ code: string; token: string; email: string; phone: string }>(`SELECT code, token, email, phone FROM event_orders WHERE code = ? AND status NOT IN ('reserved', 'expired', 'cancelled')`, code.trim().toUpperCase()).toArray()[0]
  if (!order) return null
  const value = contact.trim().toLowerCase()
  const phone = normalizePhone(value)
  return (value && value === order.email) || (phone !== null && phone === order.phone) ? { code: order.code, token: order.token } : null
}

/** Marks waiting orders past their time as expired. Returns their codes, and when the next one is due (or null). */
export function expireDue(sql: SqlStorage, now = new Date().toISOString()): { expired: string[]; next: string | null } {
  const expired = sql.exec<{ id: number; code: string }>(`UPDATE event_orders SET status = 'expired', updated_at = ${NOW}
    WHERE status IN ('reserved', 'awaiting_payment', 'awaiting_transfer') AND reserved_until <= ? RETURNING id, code`, now).toArray()
  for (const { id } of expired) log(sql, id, 'expired', 'sistem')
  const next = sql.exec<{ next: string | null }>(`SELECT min(reserved_until) AS next FROM event_orders WHERE status IN ('reserved', 'awaiting_payment', 'awaiting_transfer')`).one().next
  return { expired: expired.map((o) => o.code), next }
}

/** A fixed window counter per key (an IP and an action). True when the call is allowed. */
export function rateAllowed(sql: SqlStorage, key: string, limit: number, windowMs: number, nowMs = Date.now()): boolean {
  sql.exec('DELETE FROM event_rate WHERE reset_at <= ?', nowMs)
  const row = sql.exec<{ count: number }>('SELECT count FROM event_rate WHERE key = ?', key).toArray()[0]
  if (row && row.count >= limit) return false
  sql.exec('INSERT INTO event_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', key, nowMs + windowMs)
  return true
}

/** The event's held rows, kept until a write, the next hold that lapses, or a few minutes: the front page asks for every event. */
function cachedHeldRows(sql: SqlStorage, eventId: number, now: string): HeldRow[] {
  const { stock } = eventCacheOf(sql)
  const nowMs = Date.parse(now)
  const hit = stock.get(eventId)
  if (hit && hit.expiresAt > nowMs) return hit.value
  const value = heldRows(sql, eventId, now)
  const expiresAt = Math.min(nowMs + DO_STOCK_TTL_MS, ...value.flatMap((row) => row.until ? [Date.parse(row.until)] : []))
  setBounded(stock, eventId, { value, expiresAt })
  return value
}

/** What getting into an event costs, over the tickets a visitor can buy on its coming dates (the rules of `publicTickets`). */
function eventPrices(sql: SqlStorage, eventId: number, now: string, heldRowsOf: typeof heldRows): EntryPrices | null {
  // No sold counts: they read every order, and what is left comes from the held units.
  const tickets = (listTickets(sql, eventId, new Map()) ?? []).filter((category) => !category.hidden).flatMap((category) => category.tickets)
    .filter((ticket) => ticket.kind === 'ticket' && !ticket.hidden && !ticket.requires_promo)
  if (!tickets.length) return null
  const dates = sql.exec<{ id: number; capacity: number | null }>(`SELECT id, capacity FROM event_dates WHERE event_id = ? AND status = 'active' AND ends_at > ? ORDER BY starts_at LIMIT 400`, eventId, now).toArray()
  const overrides = new Map<number, Map<number, DateOverride>>()
  for (const row of sql.exec<{ date_id: number; ticket_type_id: number; hidden: number; price: number | null; quantity: number | null }>(`SELECT o.date_id, o.ticket_type_id, o.hidden, o.price, o.quantity
      FROM event_date_tickets o JOIN event_dates d ON d.id = o.date_id WHERE d.event_id = ?`, eventId)) {
    const ofDate = overrides.get(row.date_id) ?? new Map<number, DateOverride>()
    overrides.set(row.date_id, ofDate.set(row.ticket_type_id, { hidden: row.hidden === 1, price: row.price, quantity: row.quantity }))
  }
  const groups = activeGroups(sql, eventId)
  const limited = groups.length > 0 || dates.some((date) => date.capacity !== null) || tickets.some((ticket) => ticket.quantity !== null || ticket.tiers.some((tier) => tier.quantity !== null))
    || [...overrides.values()].some((ofDate) => [...ofDate.values()].some((override) => override.quantity !== null))
  const heldOn = heldByDate(limited ? heldRowsOf(sql, eventId, now) : [])
  return entryPrices(dates.flatMap((date) => {
    const held = heldOn(date.id)
    const left = dateRemaining(date.capacity, held)
    const groupLeft = groupsLeft(groups, held)
    return tickets.flatMap((ticket) => publicTicket(ticket, overrides.get(date.id)?.get(ticket.id), held, left, Date.parse(now), groupLimit(ticket.id, groups, groupLeft)) ?? [])
  }))
}

/** The organizer page: live events with upcoming dates first, then past ones. */
export function organizerPage(sql: SqlStorage, title: string, explicitNow?: string): OrganizerPage {
  const nowMs = Date.now()
  const now = explicitNow ?? new Date(nowMs).toISOString()
  const cache = !explicitNow ? eventCacheOf(sql) : null
  if (cache?.organizerPage && cache.organizerPage.title === title && cache.organizerPage.expiresAt > nowMs) {
    return cache.organizerPage.value
  }
  const rows = sql.exec<Omit<OrganizerPage['upcoming'][number], 'prices'>>(`SELECT * FROM (SELECT e.id, e.slug, e.title, e.status, e.kind, e.location_type, e.venue_name, e.cover_key, e.timezone,
      (SELECT min(starts_at) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active' AND d.ends_at > ?1) AS next_starts_at,
      (SELECT max(ends_at) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active') AS last_ends_at,
      (SELECT count(*) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active' AND d.ends_at > ?1) AS date_count
    FROM events e WHERE e.status = 'live') ORDER BY next_starts_at IS NULL, next_starts_at, last_ends_at DESC LIMIT 200`, now).toArray()
  const result: OrganizerPage = {
    title,
    upcoming: rows.filter((e) => e.next_starts_at !== null).map((e) => ({ ...e, prices: eventPrices(sql, e.id, now, cache ? cachedHeldRows : heldRows) })),
    past: rows.filter((e) => e.next_starts_at === null && e.last_ends_at !== null).slice(0, 20).map(({ id, slug, title: t, last_ends_at, timezone }) => ({ id, slug, title: t, last_ends_at, timezone })),
  }
  if (cache) cache.organizerPage = { title, value: result, expiresAt: nowMs + DO_PUBLIC_TTL_MS }
  return result
}

/** Live events for the sitemap. */
export const sitemapEvents = (sql: SqlStorage) => sql.exec<{ slug: string; updated_at: string }>(`SELECT slug, updated_at FROM events WHERE status = 'live' AND COALESCE(json_extract(settings, '$.seo_index'), 1) != 0 ORDER BY id`).toArray()

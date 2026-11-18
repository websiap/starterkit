// The public side: event pages, availability, reserving, buyer details, and the order link. Runs inside the Durable
// Object. Every check that guards stock and the writes that depend on it run synchronously in one call, so two buyers
// can never take the same last seat.
import { eventSettings, normalizePhone, type AttendeeInput, type DetailsInput, type PaymentMethod, type PublicPayment, type OrderStatus, type OrganizerPage, type PublicDate, type PublicEvent, type PublicOrder, type ReserveInput, type TicketType } from './contract'
import { dateRemaining, publicTicket, type DateOverride, type Held, type PublicTicket } from './availability'
import { duitkuReady, DUITKU_URLS } from './duitku'
import { HOLDS, WAITING } from './holds'
import { totals } from './pricing'
import { listTickets } from './tickets'
import type { Timezone } from './recurrence'
import { getSetting } from '@/features/settings/read'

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
  location_type: 'venue' | 'online'; venue_name: string; venue_address: string; maps_url: string; online_url: string; online_note: string; cover_key: string | null; settings: string }

/** The units each ticket, tier, and the date hold for a date of an event. */
export function heldFor(sql: SqlStorage, eventId: number, dateId: number, now: string): Held {
  const rows = (dateFilter: boolean) => sql.exec<{ ticket_type_id: number; tier_id: number | null; kind: string; units: number }>(
    `SELECT i.ticket_type_id, i.tier_id, i.kind, SUM(i.quantity - i.cancelled) AS units FROM event_order_items i JOIN event_orders o ON o.id = i.order_id
     WHERE o.event_id = ? ${dateFilter ? 'AND o.date_id = ?' : ''} AND ${HOLDS} GROUP BY i.ticket_type_id, i.tier_id, i.kind`,
    ...(dateFilter ? [eventId, dateId, now] : [eventId, now])).toArray()
  const scope = new Map(sql.exec<{ id: number; quantity_scope: string }>('SELECT id, quantity_scope FROM event_ticket_types WHERE event_id = ?', eventId).toArray().map((t) => [t.id, t.quantity_scope]))
  const held: Held = { ticket: new Map(), tier: new Map(), dateTickets: 0 }
  for (const [perDate, list] of [[true, rows(true)], [false, rows(false)]] as const) {
    for (const row of list) {
      if (perDate && row.kind === 'ticket') held.dateTickets += row.units
      if ((scope.get(row.ticket_type_id) === 'per_date') !== perDate) continue
      held.ticket.set(row.ticket_type_id, (held.ticket.get(row.ticket_type_id) ?? 0) + row.units)
      if (row.tier_id !== null) held.tier.set(row.tier_id, (held.tier.get(row.tier_id) ?? 0) + row.units)
    }
  }
  return held
}

function eventBySlug(sql: SqlStorage, slug: string) {
  return sql.exec<EventRow>('SELECT * FROM events WHERE slug = ?', slug).toArray()[0] ?? null
}

/** A live event's public page data, or a draft one when `preview` (signed-in staff). Null otherwise. */
export function publicEvent(sql: SqlStorage, slug: string, preview: boolean, now = new Date().toISOString()): PublicEvent | null {
  const event = eventBySlug(sql, slug)
  if (!event || event.status === 'archived' || (event.status === 'draft' && !preview)) return null
  const dates = sql.exec<Omit<PublicDate, 'remaining'> & { capacity: number | null; held: number }>(`SELECT d.id, d.starts_at, d.ends_at, d.label, d.capacity,
      COALESCE((SELECT SUM(i.quantity - i.cancelled) FROM event_order_items i JOIN event_orders o ON o.id = i.order_id WHERE o.date_id = d.id AND i.kind = 'ticket' AND ${HOLDS}), 0) AS held
    FROM event_dates d WHERE d.event_id = ? AND d.status = 'active' AND d.ends_at > ? ORDER BY d.starts_at LIMIT 400`, now, event.id, now).toArray()
  return {
    id: event.id, slug: event.slug, title: event.title, description: event.description, category: event.category, kind: event.kind, status: event.status,
    timezone: event.timezone, location_type: event.location_type, venue_name: event.venue_name, venue_address: event.venue_address, maps_url: event.maps_url, cover_key: event.cover_key,
    dates: dates.map(({ capacity, held, ...date }) => ({ ...date, remaining: capacity === null ? null : Math.max(0, capacity - held) })),
  }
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
export function publicTickets(sql: SqlStorage, slug: string, dateId: number, preview: boolean, now = new Date().toISOString()): PublicCategory[] | null {
  const event = eventBySlug(sql, slug)
  if (!event || event.status === 'archived' || (event.status === 'draft' && !preview)) return null
  const date = bookableDate(sql, event.id, dateId, now)
  if (!date) return null
  const held = heldFor(sql, event.id, dateId, now)
  const overrides = overridesFor(sql, dateId)
  const left = dateRemaining(date.capacity, held)
  return (listTickets(sql, event.id) ?? []).filter((category) => !category.hidden).map((category) => ({
    id: category.id, name: category.name, description: category.description,
    tickets: category.tickets.flatMap((ticket) => publicTicket(ticket, overrides.get(ticket.id), held, left, Date.parse(now)) ?? []),
  })).filter((category) => category.tickets.length > 0)
}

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
  const tickets = new Map((listTickets(sql, event.id) ?? []).filter((c) => !c.hidden).flatMap((c) => c.tickets).map((t) => [t.id, t]))

  const lines: { ticket: TicketType; tier_id: number | null; name: string; unit_price: number; quantity: number }[] = []
  const perTicket = new Map<number, number>()
  const perTier = new Map<number, number>()
  for (const item of input.items) {
    const ticket = tickets.get(item.ticket_type_id)
    const view = ticket && publicTicket(ticket, overrides.get(ticket.id), held, left, nowMs)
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
    const view = publicTicket(ticket, overrides.get(id), held, left, nowMs)!
    if (quantity < ticket.min_per_order) return `Minimal ${ticket.min_per_order} ${ticket.name} per pesanan.`
    if (quantity > ticket.max_per_order) return `Maksimal ${ticket.max_per_order} ${ticket.name} per pesanan.`
    if (view.remaining !== null && quantity > view.remaining) return view.remaining === 0 ? `${ticket.name} sudah habis.` : `${ticket.name} tinggal ${view.remaining}.`
    if (ticket.kind === 'ticket') seats += quantity
  }
  if (left !== null && seats > left) return left === 0 ? 'Tanggal ini sudah penuh.' : `Tanggal ini tinggal ${left} kursi.`

  const amounts = totals(lines)
  const reservedUntil = new Date(nowMs + timeoutOf(event.settings) * 60_000).toISOString()
  const code = newOrderCode(sql)
  const token = randomToken()
  const { id } = sql.exec<{ id: number }>(`INSERT INTO event_orders (code, token, event_id, date_id, status, subtotal, discount, tax, fee, total, reserved_until)
    VALUES (?, ?, ?, ?, 'reserved', ?, ?, ?, ?, ?, ?) RETURNING id`, code, token, event.id, date.id, amounts.subtotal, amounts.discount, amounts.tax, amounts.fee, amounts.total, reservedUntil).one()
  for (const line of lines) {
    sql.exec('INSERT INTO event_order_items (order_id, ticket_type_id, tier_id, kind, name, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, line.ticket.id, line.tier_id, line.ticket.kind, line.name, line.unit_price, line.quantity)
  }
  log(sql, id, 'created', 'pembeli')
  return { code, token, reserved_until: reservedUntil }
}

/** An order code no order uses yet, e.g. `AC-7K2Q9M`. */
export function newOrderCode(sql: SqlStorage) {
  let code = ''
  do code = `AC-${randomCode(6)}`; while (sql.exec('SELECT 1 FROM event_orders WHERE code = ?', code).toArray().length)
  return code
}

/** One attendee for one unit of an order item, with a fresh ticket code (the QR payload). */
export function insertAttendee(sql: SqlStorage, order: { id: number; event_id: number; date_id: number }, itemId: number, attendee: AttendeeInput) {
  let code = ''
  do code = randomCode(10); while (sql.exec('SELECT 1 FROM event_attendees WHERE code = ?', code).toArray().length)
  sql.exec(`INSERT INTO event_attendees (code, order_id, order_item_id, event_id, date_id, ticket_type_id, name, email, phone)
    SELECT ?, ?, i.id, ?, ?, i.ticket_type_id, ?, ?, ? FROM event_order_items i WHERE i.id = ?`,
    code, order.id, order.event_id, order.date_id, attendee.name, attendee.email, attendee.phone, itemId)
}

export function log(sql: SqlStorage, orderId: number, action: string, actor = '', detail = '') {
  sql.exec('INSERT INTO event_order_log (order_id, action, actor, detail) VALUES (?, ?, ?, ?)', orderId, action, actor, detail)
}

export type OrderRow = { id: number; code: string; token: string; event_id: number; date_id: number; status: OrderStatus; name: string; email: string; phone: string
  subtotal: number; total: number; reserved_until: string | null; created_at: string; completed_at: string | null
  payment_method: string | null; payment_reported_at: string | null }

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
  const items = sql.exec<PublicOrder['items'][number]>('SELECT id, name, kind, unit_price, quantity FROM event_order_items WHERE order_id = ? ORDER BY id', order.id).toArray()
  const attendees = sql.exec<PublicOrder['attendees'][number]>(`SELECT a.code, a.name, i.name AS ticket, a.status FROM event_attendees a JOIN event_order_items i ON i.id = a.order_item_id WHERE a.order_id = ? ORDER BY a.id`, order.id).toArray()
  const status = effectiveStatus(order, now)
  return {
    code: order.code, status,
    event: { title: event.title, slug: event.slug, timezone: event.timezone, location_type: event.location_type, venue_name: event.venue_name, venue_address: event.venue_address, maps_url: event.maps_url,
      online_url: status === 'completed' ? event.online_url : '', online_note: status === 'completed' ? event.online_note : '' },
    date, name: order.name, email: order.email, phone: order.phone, items,
    slots: items.filter((item) => item.kind === 'ticket').flatMap((item) => Array.from({ length: item.quantity }, () => ({ item_id: item.id, ticket: item.name }))),
    attendees, subtotal: order.subtotal, total: order.total, reserved_until: (WAITING as readonly string[]).includes(status) ? order.reserved_until : null,
    created_at: order.created_at, completed_at: order.completed_at,
    details_done: order.name !== '', payment: paymentOf(sql, env, order, event),
    names_editable: namesEditable(status, date.starts_at, now) && attendees.some((a) => a.status === 'active'),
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
export function submitDetails(sql: SqlStorage, env: object, code: string, token: string, input: DetailsInput, now = new Date().toISOString()): PublicOrder | null | string {
  const order = orderRow(sql, code, token)
  if (!order) return null
  if (effectiveStatus(order, now) !== 'reserved') return 'Pesanan ini sudah tidak bisa diubah. Mulai pesanan baru dari halaman acara.'
  const view = toPublic(sql, env, order, now)
  if (input.attendees.length !== view.slots.length) return 'Lengkapi data setiap peserta.'
  if (order.total > 0 && view.payment.methods.length === 0) return 'Pembayaran belum tersedia untuk acara ini. Hubungi penyelenggara.'
  sql.exec('DELETE FROM event_attendees WHERE order_id = ?', order.id)
  view.slots.forEach((slot, index) => insertAttendee(sql, order, slot.item_id, input.attendees[index]!))
  sql.exec(`UPDATE event_orders SET name = ?, email = ?, phone = ?, updated_at = ${NOW} WHERE id = ?`, input.name, input.email, input.phone, order.id)
  if (order.total === 0) {
    sql.exec(`UPDATE event_orders SET status = 'completed', payment_method = 'free', completed_at = ${NOW}, reserved_until = NULL WHERE id = ?`, order.id)
    log(sql, order.id, 'completed', 'pembeli', 'Pesanan gratis')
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

/** The organizer page: live events with upcoming dates first, then past ones. */
export function organizerPage(sql: SqlStorage, title: string, now = new Date().toISOString()): OrganizerPage {
  const rows = sql.exec<OrganizerPage['upcoming'][number]>(`SELECT * FROM (SELECT e.id, e.slug, e.title, e.status, e.kind, e.location_type, e.venue_name, e.cover_key, e.timezone,
      (SELECT min(starts_at) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active' AND d.ends_at > ?1) AS next_starts_at,
      (SELECT max(ends_at) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active') AS last_ends_at,
      (SELECT count(*) FROM event_dates d WHERE d.event_id = e.id AND d.status = 'active' AND d.ends_at > ?1) AS date_count,
      (SELECT min(CASE t.price_type WHEN 'paid' THEN t.price WHEN 'tiered' THEN (SELECT min(price) FROM event_ticket_tiers r WHERE r.ticket_type_id = t.id) ELSE 0 END)
        FROM event_ticket_types t WHERE t.event_id = e.id AND t.hidden = 0 AND t.requires_promo = 0) AS from_price
    FROM events e WHERE e.status = 'live') ORDER BY next_starts_at IS NULL, next_starts_at, last_ends_at DESC LIMIT 200`, now).toArray()
  return {
    title,
    upcoming: rows.filter((e) => e.next_starts_at !== null),
    past: rows.filter((e) => e.next_starts_at === null && e.last_ends_at !== null).slice(0, 20).map(({ id, slug, title: t, last_ends_at, timezone }) => ({ id, slug, title: t, last_ends_at, timezone })),
  }
}

/** Live events for the sitemap. */
export const sitemapEvents = (sql: SqlStorage) => sql.exec<{ slug: string; updated_at: string }>(`SELECT slug, updated_at FROM events WHERE status = 'live' ORDER BY id`).toArray()

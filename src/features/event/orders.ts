// The organizer's orders (SPEC: "Pesanan"): the list and its CSV, one order with its items, attendees, payments, and
// timeline, and what the organizer does to an order (add one by hand, cancel, record a refund, edit the buyer, notes).
// Runs inside the Durable Object; each change is one synchronous write.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { mailForStatus, ORDER_MAIL_LABELS, ORDER_STATUS_LABELS, PAID_BY_LABELS, type AttendeeInput, type ContactInput, type ManualOrderInput, type OrderDetail, type OrderStatus, type OrderSummary, type PaidBy } from './contract'
import { attendeesOf } from './attendees'
import { capacityProblem, organizerView, type UnitLine } from './capacity'
import { effectiveStatus, insertAttendee, insertLines, promoCodeOf, log, newOrderCode, randomToken } from './checkout'
import { orderCharges, rulesByTicket } from './taxes'
import { answerColumns, answersOf } from './questions'
import { mailEnabled } from '@/features/mail/server'
import { dropWaitingMail, orderMails, queueOrderMail } from './mails'
import { localTime, toCsv } from './csv'
import { ATTENDING, LISTED, STATUS_NOW } from './holds'
import { totals } from './pricing'
import { formatRange, rupiah } from './format'
import { changesOf, closedBy, refundable } from './notices'
import { dropTarget } from './refunds'
import type { Timezone } from './recurrence'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

const ORDERS = `(SELECT o.id, o.event_id, o.code, o.name, o.email, o.phone, ${STATUS_NOW} AS status, o.subtotal, o.discount, o.tax, o.fee, o.total, o.refunded,
    CASE WHEN o.refunded = 0 THEN 'none' WHEN o.refunded >= o.total THEN 'full' ELSE 'partial' END AS refund,
    (SELECT COALESCE(SUM(i.quantity), 0) FROM event_order_items i WHERE i.order_id = o.id) AS units,
    o.payment_method, o.payment_reported_at, o.reserved_until, o.source, o.date_id, d.starts_at AS date_starts_at, o.created_at,
    o.code || ' ' || o.name || ' ' || o.email || ' ' || o.phone AS search, ${LISTED} AS listed
  FROM event_orders o JOIN event_dates d ON d.id = o.date_id) AS o`
const COLUMNS = 'id, code, name, email, phone, status, subtotal, discount, tax, fee, total, refunded, refund, units, payment_method, payment_reported_at, reserved_until, source, date_id, date_starts_at, created_at'

const STATUSES: OrderStatus[] = ['reserved', 'awaiting_payment', 'awaiting_transfer', 'completed', 'cancelled', 'expired', 'needs_refund']
const ORDER_LIST: ListSpec = {
  search: 'search',
  sort: { created_at: 'created_at', total: 'total', name: 'name COLLATE NOCASE', date: 'date_starts_at' },
  defaultSort: '-created_at',
  facets: {
    status: { column: 'status', values: Object.fromEntries(STATUSES.map((s) => [s, s])) },
    refund: { column: 'refund', values: { none: 'none', partial: 'partial', full: 'full' } },
    source: { column: 'source', values: { online: 'online', manual: 'manual' } },
  },
}

const ids = (value: string | null) => (value ?? '').split(',').filter((v) => /^[1-9]\d{0,9}$/.test(v)).map(Number).slice(0, 50)
const timezoneOf = (sql: SqlStorage, eventId: number) => sql.exec<{ timezone: Timezone }>('SELECT timezone FROM events WHERE id = ?', eventId).toArray()[0]?.timezone ?? null

/** The list's condition: this event, listed orders, and the ticket (`tiket=3,4`) and date (`tanggal=12`) filters. */
function scope(eventId: number, params: URLSearchParams) {
  const where = ['event_id = ?', 'listed = 1']
  const values: SqlStorageValue[] = [eventId]
  const tickets = ids(params.get('tiket'))
  if (tickets.length) { where.push(`EXISTS (SELECT 1 FROM event_order_items i WHERE i.order_id = o.id AND i.ticket_type_id IN (${tickets.map(() => '?').join(', ')}))`); values.push(...tickets) }
  const date = ids(params.get('tanggal'))[0]
  if (date) { where.push('date_id = ?'); values.push(date) }
  return { where: where.join(' AND '), params: values }
}

/** `search` is the request's query string: q, sort, page, size, status, refund, source, tiket, tanggal. */
export function listOrders(sql: SqlStorage, eventId: number, search: string): ListPage<OrderSummary> | null {
  if (!timezoneOf(sql, eventId)) return null
  const params = new URLSearchParams(search)
  return listPage<OrderSummary>(sql, ORDERS, COLUMNS, ORDER_LIST, parseListQuery(params, ORDER_LIST), scope(eventId, params))
}

export const EXPORT_LIMIT = 10_000

/** The filtered orders as CSV, one row per order. */
export function ordersCsv(sql: SqlStorage, eventId: number, search: string): string | null {
  const timezone = timezoneOf(sql, eventId)
  if (!timezone) return null
  const params = new URLSearchParams(search)
  const { items: orders } = listPage<OrderSummary>(sql, ORDERS, COLUMNS, ORDER_LIST, { ...parseListQuery(params, ORDER_LIST), page: 1, size: EXPORT_LIMIT }, scope(eventId, params))
  const extra = answerColumns(sql, eventId, 'order')
  const items = new Map<number, string[]>()
  for (const item of sql.exec<{ order_id: number; name: string; quantity: number }>('SELECT i.order_id, i.name, i.quantity FROM event_order_items i JOIN event_orders o ON o.id = i.order_id WHERE o.event_id = ? ORDER BY i.id', eventId)) {
    items.set(item.order_id, [...items.get(item.order_id) ?? [], `${item.quantity}x ${item.name}`])
  }
  return toCsv([
    ['Kode', 'Dipesan', 'Jadwal', 'Nama', 'Email', 'WhatsApp', 'Status', 'Item', 'Subtotal', 'Diskon', 'Pajak', 'Biaya', 'Total', 'Refund', 'Pembayaran', 'Sumber', ...extra.headers],
    ...orders.map((o) => [o.code, localTime(o.created_at, timezone), localTime(o.date_starts_at, timezone), o.name, o.email, o.phone ? `+${o.phone}` : '', ORDER_STATUS_LABELS[o.status],
      (items.get(o.id) ?? []).join('; '), o.subtotal, o.discount, o.tax, o.fee, o.total, o.refunded, o.payment_method ? PAID_BY_LABELS[o.payment_method] : '', o.source === 'manual' ? 'Manual' : 'Online', ...extra.cells(o.id)]),
  ])
}

type OrderRecord = { id: number; code: string; token: string; event_id: number; date_id: number; status: OrderStatus; total: number; refunded: number; paid_at: string | null
  completed_at: string | null; reserved_until: string | null; payment_method: PaidBy | null; payment_ref: string | null; notes: string; name: string; email: string; phone: string; date_change_id: number | null }

function orderOf(sql: SqlStorage, eventId: number, orderId: number): OrderRecord | null {
  const order = sql.exec<OrderRecord>('SELECT * FROM event_orders WHERE id = ?', orderId).toArray()[0]
  return order && order.event_id === eventId ? order : null
}

/** The timeline, with what happened to the order's date: moves of it since the order, and its cancellation. */
function timeline(sql: SqlStorage, order: OrderRecord, timezone: Timezone): OrderDetail['log'] {
  const entries = sql.exec<OrderDetail['log'][number]>('SELECT id, action, actor, detail, created_at FROM event_order_log WHERE order_id = ? ORDER BY id', order.id).toArray()
  const range = (start: string, end: string) => formatRange(start, end, timezone)
  const changes = changesOf(sql, order.date_id).filter((c) => c.kind === 'moved' ? c.last_order_id >= order.id : c.id === order.date_change_id).map((c) => ({
    id: -c.id, action: c.kind === 'moved' ? 'date_moved' : 'date_cancelled', actor: c.actor, created_at: c.created_at,
    detail: [...(c.kind === 'moved' ? [`${range(c.old_starts_at, c.old_ends_at)} → ${range(c.new_starts_at, c.new_ends_at)}`] : []), ...(c.reason ? [c.reason] : []), ...(c.notify ? [] : ['pembeli tidak diberi tahu'])].join(' · '),
  }))
  return changes.length ? [...entries, ...changes].sort((a, b) => a.created_at.localeCompare(b.created_at)) : entries
}

/** One order with everything the order sheet shows. Null when it is not this event's. */
export function getOrder(sql: SqlStorage, eventId: number, orderId: number): OrderDetail | null {
  const record = orderOf(sql, eventId, orderId)
  if (!record) return null
  const summary = sql.exec<OrderSummary>(`SELECT ${COLUMNS} FROM ${ORDERS} WHERE id = ?`, orderId).one()
  const closed = closedBy(sql, record.date_change_id)
  return {
    ...summary, mails: orderMails(sql, orderId),
    token: record.token, payment_ref: record.payment_ref, paid_at: record.paid_at, completed_at: record.completed_at, notes: record.notes, refundable: refundable(record), closed_by: closed?.by ?? null,
    date: { ...sql.exec<OrderDetail['date']>('SELECT id, starts_at, ends_at, label FROM event_dates WHERE id = ?', record.date_id).one(), ...closed?.times },
    items: sql.exec<OrderDetail['items'][number]>('SELECT id, ticket_type_id, name, kind, unit_price, quantity, cancelled FROM event_order_items WHERE order_id = ? ORDER BY id', orderId).toArray(),
    charges: orderCharges(sql, orderId),
    promo_code: promoCodeOf(sql, sql.exec<{ promo_code_id: number | null }>('SELECT promo_code_id FROM event_orders WHERE id = ?', orderId).one().promo_code_id),
    ...(() => { const answers = answersOf(sql, orderId); return { answers: answers.get('order') ?? [], attendee_answers: Object.fromEntries([...answers].filter(([k]) => k !== 'order')) } })(),
    attendees: attendeesOf(sql, orderId),
    payments: sql.exec<OrderDetail['payments'][number]>('SELECT merchant_order_id, method, amount, status, reference, created_at, paid_at FROM event_payments WHERE order_id = ? ORDER BY id', orderId).toArray(),
    log: timeline(sql, record, timezoneOf(sql, eventId)!),
  }
}

export type ManualResult = { id: number; code: string; token: string; reserved_until: string | null } | { full: string } | string | null

/** A manual order before it is written: its priced lines, and why they do not fit (null when they do). A string refuses it. */
export function planManualOrder(sql: SqlStorage, eventId: number, input: Pick<ManualOrderInput, 'date_id' | 'items' | 'payment'>, now: string) {
  const event = sql.exec<{ status: string }>('SELECT status FROM events WHERE id = ?', eventId).toArray()[0]
  if (!event) return null
  if (event.status === 'archived') return 'Acara ini diarsipkan. Pulihkan dulu untuk menambah pesanan.'
  const date = sql.exec<{ id: number; status: string; ends_at: string }>('SELECT id, status, ends_at FROM event_dates WHERE id = ? AND event_id = ?', input.date_id, eventId).toArray()[0]
  if (!date) return 'Jadwal tidak ditemukan.'
  if (date.status !== 'active') return 'Jadwal ini dibatalkan.'

  const { tickets } = organizerView(sql, eventId, date.id, now)
  const lines: (UnitLine & { name: string; unit_price: number })[] = []
  for (const item of input.items) {
    const ticket = tickets.get(item.ticket_type_id)
    if (!ticket) return 'Ada tiket yang tidak ditemukan. Muat ulang halaman.'
    let unit = ticket.price
    let name = ticket.name
    let tierId: number | null = null
    if (ticket.price_type === 'tiered') {
      const tier = ticket.tiers.find((t) => t.id === item.tier_id)
      if (!tier) return `Pilih tingkat harga untuk ${ticket.name}.`
      unit = tier.price; name = `${ticket.name} · ${tier.name}`; tierId = tier.id
    } else if (ticket.price_type === 'donation') unit = item.amount ?? ticket.min_donation
    if (input.payment === 'free') unit = 0
    lines.push({ ticket_type_id: ticket.id, tier_id: tierId, kind: ticket.kind, quantity: item.quantity, name, unit_price: unit })
  }
  const problem = capacityProblem(sql, eventId, date.id, lines, now)
  const rules = rulesByTicket(sql, eventId)
  const priced = lines.map((line) => ({ ...line, charges: input.payment === 'free' ? [] : rules.get(line.ticket_type_id) ?? [] }))
  return { date, priced, amounts: totals(priced), problem }
}

/**
 * An order the organizer adds by hand (Buat pesanan manual, Tambah peserta, Tambah massal). Visibility, sale windows,
 * and per-order limits do not apply; quantities and capacity do unless `override`, which the timeline records. Each
 * ticket unit gets an attendee: the next of `people`, else with the buyer's details. Unpaid orders hold their tickets
 * until the date ends. `notify` false sends no email.
 */
export function createManualOrder(sql: SqlStorage, eventId: number, input: ManualOrderInput, actor: string, origin: string,
  { nowMs = Date.now(), people = [], notify = true }: { nowMs?: number; people?: AttendeeInput[]; notify?: boolean } = {}): ManualResult {
  const now = new Date(nowMs).toISOString()
  const plan = planManualOrder(sql, eventId, input, now)
  if (plan === null || typeof plan === 'string') return plan
  const { date, priced, amounts, problem } = plan
  if (problem && !input.override) return { full: problem }
  const free = amounts.total === 0
  const unpaid = !free && input.payment === 'unpaid'
  const method: PaidBy = free ? 'free' : input.payment === 'cash' ? 'cash' : 'transfer'
  const holdUntil = date.ends_at > now ? date.ends_at : new Date(nowMs + 24 * 3_600_000).toISOString()
  const code = newOrderCode(sql)
  const token = randomToken()
  const order = sql.exec<{ id: number; event_id: number; date_id: number }>(`INSERT INTO event_orders (code, token, event_id, date_id, status, name, email, phone, subtotal, discount, tax, fee, total,
      reserved_until, payment_method, paid_at, source, completed_at, origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?) RETURNING id, event_id, date_id`,
    code, token, eventId, date.id, unpaid ? 'awaiting_transfer' : 'completed', input.name, input.email, input.phone,
    amounts.subtotal, amounts.discount, amounts.tax, amounts.fee, amounts.total, unpaid ? holdUntil : null, method, unpaid || free ? null : now, unpaid ? null : now, origin).one()
  const itemIds = insertLines(sql, order.id, priced)
  let next = 0
  for (const [index, line] of priced.entries()) {
    const itemId = itemIds[index]!
    if (line.kind === 'ticket') for (let n = 0; n < line.quantity; n++) insertAttendee(sql, order, itemId, people[next++] ?? { name: input.name, email: input.email, phone: input.phone })
  }
  log(sql, order.id, 'created', actor, `Pesanan manual · ${unpaid ? 'belum bayar' : PAID_BY_LABELS[method].toLowerCase()}`)
  if (problem) log(sql, order.id, 'override', actor, problem)
  if (notify) queueOrderMail(sql, order.id, unpaid ? 'transfer' : 'completed')
  return { id: order.id, code, token, reserved_until: unpaid ? holdUntil : null }
}

/**
 * The organizer cancels an order: its units go back and its attendees are cancelled. With `refund`, a paid order's
 * remaining amount is recorded as refunded (the money itself moves outside the app).
 */
export function cancelOrder(sql: SqlStorage, eventId: number, orderId: number, actor: string, refund: boolean, now = new Date().toISOString()): { code: string } | string | null {
  const order = orderOf(sql, eventId, orderId)
  if (!order) return null
  const status = effectiveStatus(order, now)
  if (status === 'cancelled' || status === 'expired') return 'Pesanan ini sudah tidak aktif.'
  sql.exec(`UPDATE event_orders SET status = 'cancelled', reserved_until = NULL, updated_at = ${NOW} WHERE id = ?`, order.id)
  sql.exec(`UPDATE event_attendees SET status = 'cancelled' WHERE order_id = ?`, order.id)
  dropTarget(sql, order.id)
  log(sql, order.id, 'cancelled', actor)
  const amount = refund ? refundable(order) : 0
  if (amount > 0) {
    sql.exec(`UPDATE event_orders SET refunded = refunded + ? WHERE id = ?`, amount, order.id)
    log(sql, order.id, 'refunded', actor, `${rupiah(amount)} (penuh)`)
  }
  queueOrderMail(sql, order.id, 'cancelled')
  return { code: order.code }
}

/** Records money returned to the buyer, in full or in part. A fully refunded order that needed a refund is done (cancelled). */
export function recordRefund(sql: SqlStorage, eventId: number, orderId: number, actor: string, amount: number): { code: string } | string | null {
  const order = orderOf(sql, eventId, orderId)
  if (!order) return null
  const left = refundable(order)
  if (left === 0) return 'Pesanan ini tidak punya pembayaran yang bisa direfund.'
  if (amount > left) return `Refund maksimal ${rupiah(left)}.`
  const full = amount === left
  sql.exec(`UPDATE event_orders SET refunded = refunded + ?, status = CASE WHEN ? AND status = 'needs_refund' THEN 'cancelled' ELSE status END, updated_at = ${NOW} WHERE id = ?`, amount, full ? 1 : 0, order.id)
  if (full) dropTarget(sql, order.id)
  log(sql, order.id, 'refunded', actor, `${rupiah(amount)} (${order.refunded + amount >= order.total ? 'penuh' : 'sebagian'})`)
  queueOrderMail(sql, order.id, 'refunded', { amount })
  return { code: order.code }
}

/** Kirim ulang email: the mail for where the order stands now, to its current address. */
export function resendMail(sql: SqlStorage, eventId: number, orderId: number, actor: string, origin: string, now = new Date().toISOString()): { email: string } | string | null {
  const order = orderOf(sql, eventId, orderId)
  if (!order) return null
  if (!mailEnabled(sql)) return 'Email belum aktif. Minta Pengelola mengatur SMTP di Pengaturan.'
  const kind = mailForStatus(effectiveStatus(order, now), closedBy(sql, order.date_change_id)?.by)
  if (!kind) return 'Belum ada email untuk status pesanan ini.'
  if (orderMails(sql, orderId).some((mail) => mail.kind === kind && mail.status === 'sending')) return 'Email ini sedang dikirim. Tunggu sebentar.'
  sql.exec(`UPDATE event_orders SET origin = ? WHERE id = ? AND origin = ''`, origin, orderId)
  dropWaitingMail(sql, orderId, kind)
  if (!queueOrderMail(sql, orderId, kind, { force: true })) return 'Pesanan ini tidak punya alamat email yang valid.'
  log(sql, orderId, 'email_resent', actor, `${ORDER_MAIL_LABELS[kind]} ke ${order.email}`)
  return { email: order.email }
}

/** Ubah data pemesan. Logs which fields changed. */
export function updateBuyer(sql: SqlStorage, eventId: number, orderId: number, actor: string, input: ContactInput): true | null {
  const order = orderOf(sql, eventId, orderId)
  if (!order) return null
  const labels = { name: 'nama', email: 'email', phone: 'WhatsApp' } as const
  const changed = (Object.keys(labels) as (keyof typeof labels)[]).filter((key) => order[key] !== input[key])
  if (!changed.length) return true
  sql.exec(`UPDATE event_orders SET name = ?, email = ?, phone = ?, updated_at = ${NOW} WHERE id = ?`, input.name, input.email, input.phone, order.id)
  log(sql, order.id, 'edited', actor, `Data pemesan diubah: ${changed.map((key) => labels[key]).join(', ')}`)
  return true
}

/** The organizer's internal notes on an order (never shown to the buyer). */
export function setOrderNotes(sql: SqlStorage, eventId: number, orderId: number, notes: string): true | null {
  const order = orderOf(sql, eventId, orderId)
  if (!order) return null
  sql.exec(`UPDATE event_orders SET notes = ?, updated_at = ${NOW} WHERE id = ?`, notes, order.id)
  return true
}

/** Listed orders and confirmed attendees, for the workspace's navigation badges. */
export function orderCounts(sql: SqlStorage, eventId: number) {
  return sql.exec<{ orders: number; attendees: number }>(`SELECT
      (SELECT count(*) FROM event_orders o WHERE o.event_id = ?1 AND ${LISTED}) AS orders,
      (SELECT count(*) FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.event_id = ?1 AND ${ATTENDING}) AS attendees`, eventId).one()
}

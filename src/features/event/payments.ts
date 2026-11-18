// Step 3 and what follows: Duitku transactions (QRIS, POP), transfer manual, Duitku's callback, the status check of
// overdue transactions, late payments, and the organizer marking a transfer paid. Calls to Duitku happen between
// writes (`steps`), never while holding the write lock.
import type { RpcContext } from '@/server/plugin'
import { eventSettings, type PaymentMethod, type PublicOrder } from './contract'
import { dateRemaining, publicTicket } from './availability'
import { effectiveStatus, expireDue, heldFor, log, orderRow, paymentMethods, publicOrder, type EventRow, type OrderRow } from './checkout'
import { callbackSignatureValid, checkTransaction, createPop, createQris, duitkuConfig, duitkuReady, testCredentials } from './duitku'
import { getSetting } from '@/features/settings/read'
import { listTickets } from './tickets'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
/** Minutes a Duitku transaction stays payable; the order's hold is extended to match. */
export const PAYMENT_MINUTES = 15

type PaymentRow = { id: number; order_id: number; merchant_order_id: string; method: 'qris' | 'pop'; amount: number; status: string; reference: string; expires_at: string; checked_at: string | null }

const eventOf = (sql: SqlStorage, id: number) => sql.exec<EventRow>('SELECT * FROM events WHERE id = ?', id).one()
const orderById = (sql: SqlStorage, id: number) => sql.exec<OrderRow>('SELECT * FROM event_orders WHERE id = ?', id).toArray()[0] ?? null

/** Tells the order's open pages (WebSocket, tag `order:CODE`) to fetch it again. */
export function notify(state: DurableObjectState, codes: string[]) {
  for (const code of codes) for (const socket of state.getWebSockets(`order:${code}`)) { try { socket.send('{"type":"changed"}') } catch { /* closed */ } }
}

/** Sets the alarm for `at` unless one is due sooner. */
export async function scheduleAt(storage: DurableObjectStorage, at: string | null) {
  if (!at) return
  const current = await storage.getAlarm()
  const when = Math.max(Date.parse(at), Date.now() + 1000)
  if (current === null || when < current) await storage.setAlarm(when)
}

type Prepared = { kind: 'done' } | { kind: 'duitku'; paymentId: number; merchantOrderId: string; amount: number; productDetails: string; email: string; phone: string; name: string }

/** Step 3, first write: checks the order and method, and either starts a transfer or opens a Duitku transaction. */
function prepare(sql: SqlStorage, env: object, code: string, token: string, method: PaymentMethod, now: string): Prepared | string | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  const status = effectiveStatus(order, now)
  if (status !== 'reserved' && status !== 'awaiting_payment') return status === 'expired' ? 'Waktu pemesanan habis. Mulai lagi dari halaman acara.' : 'Pesanan ini tidak menunggu pembayaran.'
  if (order.name === '') return 'Lengkapi data pemesan dulu.'
  if (order.total <= 0) return 'Pesanan ini gratis.'
  const event = eventOf(sql, order.event_id)
  if (!paymentMethods(event.settings, duitkuReady(sql, env)).includes(method)) return 'Metode pembayaran ini tidak tersedia.'

  if (method === 'transfer') {
    if (status !== 'reserved') return 'Pembayaran online sudah dimulai. Selesaikan, atau tunggu sampai kedaluwarsa.'
    const settings = eventSettings(event.settings)
    const start = sql.exec<{ starts_at: string }>('SELECT starts_at FROM event_dates WHERE id = ?', order.date_id).one().starts_at
    const hold = Math.max(Math.min(Date.parse(now) + settings.transfer_hold_hours * 3_600_000, Date.parse(start)), Date.parse(now) + 15 * 60_000)
    sql.exec(`UPDATE event_orders SET status = 'awaiting_transfer', payment_method = 'transfer', reserved_until = ?, updated_at = ${NOW} WHERE id = ?`, new Date(hold).toISOString(), order.id)
    log(sql, order.id, 'awaiting_transfer', 'pembeli')
    return { kind: 'done' }
  }

  const attempt = sql.exec<{ n: number }>('SELECT count(*) AS n FROM event_payments WHERE order_id = ?', order.id).one().n + 1
  if (attempt > 10) return 'Terlalu banyak percobaan pembayaran untuk pesanan ini.'
  const merchantOrderId = `${order.code}-${attempt}`
  const expires = new Date(Date.parse(now) + PAYMENT_MINUTES * 60_000).toISOString()
  const { id } = sql.exec<{ id: number }>('INSERT INTO event_payments (order_id, merchant_order_id, method, amount, expires_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
    order.id, merchantOrderId, method, order.total, expires).one()
  return { kind: 'duitku', paymentId: id, merchantOrderId, amount: order.total, productDetails: `${event.title} (${order.code})`.slice(0, 255), email: order.email, phone: order.phone, name: order.name }
}

/** Step 3, last write: keeps the transaction Duitku opened, or records why it failed. */
function record(sql: SqlStorage, paymentId: number, result: { ok: true; reference: string; qrString?: string } | { ok: false; error: string }): string | null {
  const payment = sql.exec<PaymentRow>('SELECT * FROM event_payments WHERE id = ?', paymentId).one()
  if (!result.ok) {
    sql.exec(`UPDATE event_payments SET status = 'failed' WHERE id = ?`, paymentId)
    log(sql, payment.order_id, 'payment_failed', 'sistem', result.error)
    return result.error
  }
  sql.exec('UPDATE event_payments SET reference = ?, qr_string = ? WHERE id = ?', result.reference, result.qrString ?? '', paymentId)
  // The order now waits for this transaction, and holds its tickets as long as it is payable.
  sql.exec(`UPDATE event_orders SET status = 'awaiting_payment', payment_method = 'duitku', reserved_until = max(COALESCE(reserved_until, ''), ?), updated_at = ${NOW}
    WHERE id = ? AND status IN ('reserved', 'awaiting_payment')`, payment.expires_at, payment.order_id)
  log(sql, payment.order_id, 'awaiting_payment', 'pembeli', `${payment.method.toUpperCase()} ${payment.merchant_order_id}`)
  return null
}

/** Step 3: pay by QRIS, POP, or transfer manual. Answers the order afterwards, or an error message. */
export async function startPayment(ctx: RpcContext, code: string, token: string, method: PaymentMethod, origin: string): Promise<PublicOrder | string | null> {
  const { sql, storage, state, env } = ctx
  const prepared = await ctx.write(() => prepare(sql, env, code, token, method, new Date().toISOString()))
  if (prepared === null || typeof prepared === 'string') return prepared
  if (prepared.kind === 'duitku') {
    const config = await duitkuConfig(storage, env)
    const charge = {
      merchantOrderId: prepared.merchantOrderId, amount: prepared.amount, productDetails: prepared.productDetails, email: prepared.email,
      phone: prepared.phone.replace(/^62/, '0'), customerName: prepared.name, callbackUrl: `${origin}/api/webhook/duitku`,
      returnUrl: `${origin}/pesanan/${code}?t=${encodeURIComponent(token)}`, expiryMinutes: PAYMENT_MINUTES,
    }
    const result = !config ? { ok: false as const, error: 'Duitku belum diatur.' } : method === 'qris' ? await createQris(config, charge) : await createPop(config, charge)
    const error = await ctx.write(() => record(sql, prepared.paymentId, result))
    if (error) return error
  }
  const order = publicOrder(sql, env, code, token)
  await scheduleAt(storage, order?.reserved_until ?? null)
  notify(state, [code])
  return order
}

/**
 * Whether an order's units fit right now: for a payment that arrived after its order expired. Visibility and sale
 * windows do not matter here (the buyer chose while they were open); quantities and capacity do.
 */
function fitsNow(sql: SqlStorage, order: OrderRow, now: string): boolean {
  const date = sql.exec<{ capacity: number | null; status: string }>('SELECT capacity, status FROM event_dates WHERE id = ?', order.date_id).one()
  if (date.status !== 'active') return false
  const held = heldFor(sql, order.event_id, order.date_id, now)
  const left = dateRemaining(date.capacity, held)
  const tickets = new Map((listTickets(sql, order.event_id) ?? []).flatMap((c) => c.tickets).map((t) => [t.id, t]))
  const overrides = new Map(sql.exec<{ ticket_type_id: number; price: number | null; quantity: number | null }>('SELECT ticket_type_id, price, quantity FROM event_date_tickets WHERE date_id = ?', order.date_id).toArray().map((r) => [r.ticket_type_id, r]))
  const items = sql.exec<{ ticket_type_id: number; tier_id: number | null; kind: string; quantity: number }>('SELECT ticket_type_id, tier_id, kind, quantity FROM event_order_items WHERE order_id = ?', order.id).toArray()
  let seats = 0
  const perTicket = new Map<number, number>()
  for (const item of items) {
    const ticket = tickets.get(item.ticket_type_id)
    if (!ticket) return false
    const open = { ...ticket, hidden: false, requires_promo: false, paused: false, sale_starts_at: null, sale_ends_at: null, hide_when_sold_out: false, release_tiers_in_order: false }
    const override = overrides.get(ticket.id)
    const view = publicTicket(open, override && { hidden: false, price: override.price, quantity: override.quantity }, held, left)!
    if (item.tier_id !== null) { const tier = view.tiers.find((t) => t.id === item.tier_id); if (tier?.remaining != null && item.quantity > tier.remaining) return false }
    perTicket.set(ticket.id, (perTicket.get(ticket.id) ?? 0) + item.quantity)
    if (view.remaining !== null && perTicket.get(ticket.id)! > view.remaining) return false
    if (item.kind === 'ticket') seats += item.quantity
  }
  return left === null || seats <= left
}

/** A payment Duitku confirmed. Completes its order, also after it expired if the tickets still fit; otherwise the order needs a refund. Idempotent. */
function settlePaid(sql: SqlStorage, payment: PaymentRow, actor: string, now: string): string | null {
  if (payment.status === 'paid') return null
  sql.exec(`UPDATE event_payments SET status = 'paid', paid_at = ? WHERE id = ?`, now, payment.id)
  const order = orderById(sql, payment.order_id)!
  const status = effectiveStatus(order, now)
  if (order.status === 'completed') { log(sql, order.id, 'duplicate_payment', actor, `${payment.merchant_order_id}: dibayar lagi, kembalikan salah satunya`); return order.code }
  if (order.status === 'needs_refund') { log(sql, order.id, 'payment', actor, payment.merchant_order_id); return order.code }
  const holding = status === 'reserved' || status === 'awaiting_payment' || status === 'awaiting_transfer'
  if (holding || fitsNow(sql, order, now)) {
    sql.exec(`UPDATE event_orders SET status = 'completed', payment_method = 'duitku', payment_ref = ?, paid_at = ?, completed_at = ?, reserved_until = NULL, updated_at = ${NOW} WHERE id = ?`,
      payment.merchant_order_id, now, now, order.id)
    log(sql, order.id, 'paid', actor, holding ? payment.merchant_order_id : `${payment.merchant_order_id} (terlambat, tiket masih tersedia)`)
  } else {
    sql.exec(`UPDATE event_orders SET status = 'needs_refund', payment_method = 'duitku', payment_ref = ?, paid_at = ?, reserved_until = NULL, updated_at = ${NOW} WHERE id = ?`, payment.merchant_order_id, now, order.id)
    log(sql, order.id, 'needs_refund', actor, `${payment.merchant_order_id}: dibayar setelah kedaluwarsa, tiket sudah habis`)
  }
  return order.code
}

/** Duitku's callback after its signature was checked. `resultCode` '00' is paid, '01' failed. */
function applyCallback(sql: SqlStorage, fields: Record<string, string>, now: string): { status: 200 | 400 | 404; text: string; code: string | null } {
  const payment = sql.exec<PaymentRow>('SELECT * FROM event_payments WHERE merchant_order_id = ?', fields.merchantOrderId ?? '').toArray()[0]
  if (!payment) return { status: 404, text: 'Unknown order', code: null }
  if (String(payment.amount) !== String(Number(fields.amount))) {
    log(sql, payment.order_id, 'amount_mismatch', 'duitku', `Nominal ${fields.amount}, seharusnya ${payment.amount}`)
    return { status: 400, text: 'Amount mismatch', code: null }
  }
  if (fields.resultCode === '00') return { status: 200, text: 'OK', code: settlePaid(sql, payment, 'duitku', now) }
  if (payment.status === 'pending') {
    sql.exec(`UPDATE event_payments SET status = 'failed' WHERE id = ?`, payment.id)
    log(sql, payment.order_id, 'payment_failed', 'duitku', payment.merchant_order_id)
  }
  return { status: 200, text: 'OK', code: null }
}

/**
 * The callback route's work, one write (no network): check the signature with the stored key, then apply. Answers
 * the HTTP status and body for Duitku, and the order code whose pages to tell.
 */
export async function handleCallback(sql: SqlStorage, storage: DurableObjectStorage, env: object, fields: Record<string, string>): Promise<{ status: number; text: string; code: string | null }> {
  const config = await duitkuConfig(storage, env)
  if (!config) return { status: 503, text: 'Not configured', code: null }
  if (!await callbackSignatureValid(fields, config)) return { status: 400, text: 'Bad Signature', code: null }
  return applyCallback(sql, fields, new Date().toISOString())
}

/**
 * The alarm: asks Duitku about transactions past their time that nobody heard back about (a callback can be lost),
 * then expires overdue orders and waits for the next deadline.
 */
export async function runAlarm(ctx: RpcContext) {
  const { sql, storage, state, env } = ctx
  const now = new Date().toISOString()
  const overdue = sql.exec<PaymentRow>(`SELECT * FROM event_payments WHERE status = 'pending' AND reference != '' AND expires_at <= ? AND checked_at IS NULL ORDER BY expires_at LIMIT 10`, now).toArray()
  const changed: string[] = []
  const config = overdue.length ? await duitkuConfig(storage, env) : null
  for (const payment of overdue) {
    const result = config ? await checkTransaction(config, payment.merchant_order_id) : null
    const code = await ctx.write(() => {
      sql.exec('UPDATE event_payments SET checked_at = ? WHERE id = ?', now, payment.id)
      if (!result?.ok) return null
      if (result.statusCode === '00' && String(Number(result.amount)) === String(payment.amount)) return settlePaid(sql, payment, 'duitku (cek status)', new Date().toISOString())
      sql.exec(`UPDATE event_payments SET status = ? WHERE id = ?`, result.statusCode === '02' ? 'failed' : 'expired', payment.id)
      return null
    })
    if (code) changed.push(code)
  }
  const { expired, next } = await ctx.write(() => expireDue(sql))
  notify(state, [...changed, ...expired])
  const nextCheck = sql.exec<{ at: string | null }>(`SELECT min(expires_at) AS at FROM event_payments WHERE status = 'pending' AND reference != '' AND checked_at IS NULL`).one().at
  const due = [next, nextCheck && new Date(Date.parse(nextCheck) + 60_000).toISOString()].filter((x): x is string => !!x).sort()[0] ?? null
  if (due) await storage.setAlarm(Math.max(Date.parse(due), Date.now() + 1000))
}

/** "Saya sudah bayar" on a transfer order: tells the organizer to check. */
export function reportTransfer(sql: SqlStorage, code: string, token: string, now = new Date().toISOString()): boolean | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  if (effectiveStatus(order, now) !== 'awaiting_transfer') return false
  sql.exec(`UPDATE event_orders SET payment_reported_at = ?, updated_at = ${NOW} WHERE id = ?`, now, order.id)
  log(sql, order.id, 'payment_reported', 'pembeli')
  return true
}

/**
 * The organizer received a transfer. A transfer order still within its time completes; one that expired completes
 * only if its tickets still fit. Returns the order code, null for a missing order, or an error message.
 */
export function markPaid(sql: SqlStorage, eventId: number, orderId: number, actor: string, now = new Date().toISOString()): { code: string } | string | null {
  const order = orderById(sql, orderId)
  if (!order || order.event_id !== eventId) return null
  const status = effectiveStatus(order, now)
  if (order.payment_method !== 'transfer' || !['awaiting_transfer', 'expired'].includes(status)) return 'Hanya pesanan transfer manual yang menunggu atau kedaluwarsa yang bisa ditandai lunas.'
  if (status === 'expired' && !fitsNow(sql, order, now)) return 'Tiket pesanan ini sudah habis dipesan orang lain. Hubungi pembeli untuk pengembalian dana.'
  sql.exec(`UPDATE event_orders SET status = 'completed', paid_at = ?, completed_at = ?, reserved_until = NULL, updated_at = ${NOW} WHERE id = ?`, now, now, order.id)
  log(sql, order.id, 'paid', actor, 'Transfer manual ditandai lunas')
  return { code: order.code }
}

export type PendingTransfer = { id: number; code: string; name: string; phone: string; total: number; status: string; reserved_until: string | null; payment_reported_at: string | null; created_at: string }

/** Transfer orders waiting for the organizer, with the ones that expired in the last week. */
export function pendingTransfers(sql: SqlStorage, eventId: number, now = new Date().toISOString()): PendingTransfer[] {
  const weekAgo = new Date(Date.parse(now) - 7 * 86_400_000).toISOString()
  return sql.exec<PendingTransfer>(`SELECT id, code, name, phone, total, status, reserved_until, payment_reported_at, created_at FROM event_orders
    WHERE event_id = ? AND payment_method = 'transfer' AND (status = 'awaiting_transfer' OR (status = 'expired' AND updated_at >= ?))
    ORDER BY payment_reported_at IS NULL, created_at`, eventId, weekAgo).toArray()
    .map((order) => ({ ...order, status: effectiveStatus(order as unknown as OrderRow, now) }))
}

/** The admin's view of Duitku: set up or not, and a live test of the credentials. */
export async function testDuitku(ctx: RpcContext): Promise<{ ok: boolean; message: string }> {
  const config = await duitkuConfig(ctx.storage, ctx.env)
  if (!config) return { ok: false, message: 'Duitku belum diatur: isi merchant code dan API key di Pengaturan.' }
  const result = await testCredentials(config)
  return result.ok ? { ok: true, message: `Terhubung ke Duitku (${config.mode === 'sandbox' ? 'sandbox' : 'produksi'}, merchant ${config.merchantCode}).` } : { ok: false, message: result.error }
}

/** What the admin's Pembayaran page shows: never the key. */
export function duitkuStatus(sql: SqlStorage, env: object) {
  return { ready: duitkuReady(sql, env), merchant_code: getSetting(sql, 'event.duitkuMerchantCode'), mode: getSetting(sql, 'event.duitkuMode'), qris_method: getSetting(sql, 'event.duitkuQrisMethod'),
    transfer_instructions: getSetting(sql, 'event.transferInstructions') !== '' }
}

/** The WebSocket of an order page: `/api/publik/pesanan/:code/status?t=`. Reads only; tagged so the plugin's hooks get it. */
export function openOrderSocket(state: DurableObjectState, sql: SqlStorage, request: Request): Response {
  const url = new URL(request.url)
  const code = (url.pathname.split('/')[4] ?? '').toUpperCase()
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected websocket', { status: 426 })
  if (!orderRow(sql, code, url.searchParams.get('t') ?? '')) return new Response('Not found', { status: 404 })
  const pair = new WebSocketPair()
  state.acceptWebSocket(pair[1], ['event', `order:${code}`])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

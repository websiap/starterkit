// Pembayaran Online (Durable Object only): a buyer's Duitku transactions and what a payment does to its order. Duitku is
// called between writes (`steps`), never while holding the write lock. A callback, the buyer's return, and the alarm
// all lead to the same question to Duitku; only its answer marks an order paid.
import { reclaimOrderBalance } from './balance'
import { poHasRoom } from './po-list'
import { reserveAttemptKeys } from '@/features/auth/server'
import type { RpcContext } from '@/server/plugin'
import { callbackSignatureValid, checkTransaction, createInvoice, DUITKU_MAX_MINUTES, duitkuConfig, onlineReady, testCredentials, type TransactionState } from './duitku'
import { scheduleAlarm } from './expiry'
import { rupiah } from './format'
import { notifyBuyer, queueOrderMail } from './notifications'
import type { AdminRow } from './order-admin'
import { markPaid } from './order-admin'
import { settleOrder } from './settle'
import { invalidateStorefrontCache } from './cache'
import { dueOf, ONLINE_MIN } from './payment'

type Payment = { id: number; order_id: number; merchant_order_id: string; amount: number; status: 'pending' | 'paid' | 'failed' | 'expired'; reference: string; payment_url: string; expires_at: number; check_at: number | null; checks: number }
type Order = AdminRow & { origin: string | null }

const MINUTE = 60_000
/** Payment pages opened per order, and started or checked per visitor in 15 minutes. */
const ORDER_LIMIT = 20
const START_LIMIT = 10
const CHECK_LIMIT = 30
/**
 * When Duitku does not answer, the alarm asks again 10 minutes later, then 20, and so on up to an hour, and keeps
 * asking: only Duitku's own answer may close a transaction. At this many unanswered checks the order notes it for staff.
 */
const CHECKS = 6

const TOO_MANY = { status: 429 as const, error: 'Terlalu banyak percobaan. Coba lagi nanti.' }
const MISSING = { status: 404 as const, error: 'Pesanan tidak ditemukan.' }
type Refusal = { status: 404 | 409 | 429 | 502; error: string }

const orderFor = (sql: SqlStorage, number: string, secret: string) => {
  const row = sql.exec<Order>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  return row && secret && row.secret === secret ? row : null
}
const log = (sql: SqlStorage, orderId: number, type: string, detail: string) =>
  sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, at) VALUES (?, ?, ?, ?)', orderId, type, detail, Date.now())

/** First write: checks the order, and gives back its open payment page or records a new transaction. */
function prepare(sql: SqlStorage, number: string, secret: string, clientKey: string): Refusal | { url: string } | { payment: Payment; order: Order; minutes: number } {
  if (reserveAttemptKeys(sql, [[`shopkit-online:${clientKey}`, START_LIMIT]])) return TOO_MANY
  const order = orderFor(sql, number, secret)
  if (!order) return MISSING
  const conflict = (error: string) => ({ status: 409 as const, error })
  if (order.balance_full || order.payment_method !== 'online' || order.payment_status !== 'unpaid' || order.total === null) return conflict('Pesanan ini tidak menunggu pembayaran online.')
  if (!onlineReady(sql)) return conflict('Pembayaran online sedang tidak tersedia. Hubungi toko.')
  const amount = dueOf(order.total, order.balance_used)!
  if (amount < ONLINE_MIN) return conflict(`Pembayaran online minimal ${rupiah(ONLINE_MIN)}. Hubungi toko.`)
  if (!order.email) return conflict('Pesanan ini belum punya email. Hubungi toko.')
  const now = Date.now()
  const minutes = Math.min(DUITKU_MAX_MINUTES, order.expires_at === null ? DUITKU_MAX_MINUTES : Math.floor((order.expires_at - now) / MINUTE))
  if (minutes < 1) return conflict('Batas waktu bayar pesanan ini sudah habis.')
  // Never reuse a link created before (or at the same ms as) a total, method, or order edit; keep old links pending so Duitku checks still catch late payments.
  const changedAt = sql.exec<{ at: number | null }>(
    `SELECT max(at) AS at FROM shopkit_order_events WHERE order_id = ? AND type IN ('total', 'method', 'edited')`,
    order.id,
  ).one().at ?? -1
  const open = sql.exec<Payment>(`SELECT * FROM shopkit_online_payments WHERE order_id = ? AND status = 'pending' AND payment_url <> '' AND amount = ? AND expires_at > ? AND created_at > ?
    ORDER BY id DESC LIMIT 1`, order.id, amount, now + 2 * MINUTE, changedAt).toArray()[0]
  if (open) return { url: open.payment_url }
  if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_online_payments WHERE order_id = ?', order.id).one().n >= ORDER_LIMIT) return TOO_MANY
  // Unique at Duitku for the merchant, also when two stores (or a test store) share one project and number alike.
  const merchantOrderId = `${order.number}-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  const payment = sql.exec<Payment>('INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *',
    order.id, merchantOrderId, amount, now + minutes * MINUTE, now).one()
  return { payment, order, minutes }
}

/** Bayar Sekarang: the address of Duitku's payment page for this order. */
export async function startOnline(ctx: RpcContext, number: string, secret: string, clientKey: string, origin: string): Promise<Refusal | { url: string }> {
  const { sql, storage } = ctx
  const prepared = await ctx.write(() => prepare(sql, number, secret, clientKey))
  if (!('payment' in prepared)) return prepared
  const { payment, order, minutes } = prepared
  const config = await duitkuConfig(storage, ctx.env)
  const result = !config ? { ok: false as const, error: 'Duitku belum diatur.' } : await createInvoice(config, {
    merchantOrderId: payment.merchant_order_id, amount: payment.amount, productDetails: `Pesanan #${order.number}`, email: order.email, phone: order.phone.replace(/[^\d+]/g, ''), name: order.name,
    callbackUrl: `${origin}/api/webhook/duitku`, returnUrl: `${origin}/invoice/${encodeURIComponent(order.number)}?s=${order.secret}&bayar=1`, minutes,
  })
  return ctx.write(async () => {
    if (!result.ok) {
      sql.exec(`UPDATE shopkit_online_payments SET status = 'failed' WHERE id = ?`, payment.id)
      log(sql, order.id, 'online_failed', result.error)
      return { status: 502 as const, error: 'Halaman pembayaran belum bisa dibuka. Coba lagi sebentar, atau hubungi toko.' }
    }
    sql.exec('UPDATE shopkit_online_payments SET reference = ?, payment_url = ?, check_at = ? WHERE id = ?', result.reference, result.url, Math.max(Date.now() + MINUTE, payment.expires_at - MINUTE), payment.id)
    await scheduleAlarm(storage)
    return { url: result.url }
  })
}

/**
 * Applies Duitku's answer about one transaction. Paid with the order's total: the order becomes Terbayar, also when it
 * had expired meanwhile. Money that does not fit is never dropped: a wrong total waits for staff (Bisa Dikonfirmasi),
 * a cancelled or refused order becomes Ingin Refund, and a second payment is noted on the order. Idempotent.
 */
export function applyTransaction(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, paymentId: number, result: TransactionState): void {
  const { sql } = storage
  storage.transactionSync(() => {
    const payment = sql.exec<Payment>('SELECT * FROM shopkit_online_payments WHERE id = ?', paymentId).toArray()[0]
    if (!payment || payment.status === 'paid' || result.state === 'pending') return
    if (result.state === 'failed') { sql.exec(`UPDATE shopkit_online_payments SET status = 'failed', check_at = NULL WHERE id = ?`, payment.id); return }
    const order = sql.exec<Order>('SELECT * FROM shopkit_orders WHERE id = ?', payment.order_id).one()
    const now = Date.now()
    sql.exec(`UPDATE shopkit_online_payments SET status = 'paid', amount = ?, paid_at = ?, check_at = NULL WHERE id = ?`, result.amount, now, payment.id)
    const detail = `${rupiah(result.amount)} lewat Duitku (${result.reference || payment.reference})`
    const notify = order.origin ? notifyBuyer(order.origin) : null
    const fullNoCode = order.total === null ? null : order.total - order.unique_code
    const expectedDue = dueOf(fullNoCode, order.balance_used)
    const setOnlineTotal = () => sql.exec(`UPDATE shopkit_orders SET payment_method = 'online', unique_code = 0, total = ? WHERE id = ?`, fullNoCode, order.id)
    if (order.payment_status === 'expired' && !poHasRoom(sql, order.id)) {
      // A PO List's order that expired gave its quantity back, and another order took it or the store cancelled the product: only a refund is left.
      if (expectedDue === result.amount) setOnlineTotal()
      sql.exec('UPDATE shopkit_order_items SET po_entry_id = NULL WHERE order_id = ?', order.id)
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested', refund_reason = ?, paid_at = ?, updated_at = ? WHERE id = ?`,
        `Dibayar ${rupiah(result.amount)} secara online setelah expired; jumlah komitmen PO-nya sudah dipakai order lain, atau produknya dibatalkan toko.`, now, now, order.id)
      log(sql, order.id, 'online_late', detail)
    } else if (['unpaid', 'confirmable', 'cod', 'expired'].includes(order.payment_status) && expectedDue === result.amount) {
      // If the order's held balance had returned (e.g. expired), re-take it before marking paid. Never drop money.
      const reclaim = order.balance_state === 'returned' ? reclaimOrderBalance(sql, order.id, null, now) : { ok: true as const, reclaimed: 0 }
      if (!reclaim.ok) {
        setOnlineTotal()
        sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested', refund_reason = ?, paid_at = ?, updated_at = ? WHERE id = ?`,
          reclaim.error, now, now, order.id)
        log(sql, order.id, 'online_late', `${detail}; ${reclaim.error}`)
      } else {
        // Staff may have changed the method after the page was opened: what was paid decides. Keep orders.total as full value.
        setOnlineTotal()
        markPaid(sql, order, detail, null, notify, now)
        // An order that expired meanwhile gave its stock back, which may have been sold since: staff must know.
        const short = oversold(sql, order.id)
        if (short.length) log(sql, order.id, 'online_oversold', short.join(', '))
      }
    } else if (order.payment_status === 'cancelled' || order.payment_status === 'rejected') {
      // Its quantity went back to the PO List when it was cancelled; this money buys nothing there.
      if (expectedDue === result.amount) setOnlineTotal()
      sql.exec('UPDATE shopkit_order_items SET po_entry_id = NULL WHERE order_id = ?', order.id)
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested', refund_reason = ?, paid_at = ?, updated_at = ? WHERE id = ?`,
        `Dibayar ${rupiah(result.amount)} secara online setelah pesanan dibatalkan.`, now, now, order.id)
      log(sql, order.id, 'online_late', detail)
    } else if (order.payment_status === 'unpaid' || order.payment_status === 'expired') {
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'confirmable', updated_at = ? WHERE id = ?`, now, order.id)
      log(sql, order.id, 'online_mismatch', `${detail}, sisa bayar order ${expectedDue === null ? 'belum ada' : rupiah(expectedDue)}`)
    } else if (['confirmable', 'cod', 'awaiting_shipping_cost'].includes(order.payment_status)) log(sql, order.id, 'online_mismatch', `${detail}, sisa bayar order ${expectedDue === null ? 'belum ada' : rupiah(expectedDue)}`)
    else log(sql, order.id, 'online_extra', detail)
    settleOrder(sql, order.id, now)
    queueOrderMail(sql, 'staff_online_paid', order.number, notify)
    invalidateStorefrontCache(sql)
  })
}

/** The order's tracked stock that is now below zero, as "name (variant): stok n". */
function oversold(sql: SqlStorage, orderId: number): string[] {
  return sql.exec<{ name: string; variant: string; stock: number }>(`SELECT DISTINCT i.name, i.variant, r.stock FROM shopkit_order_items i
    JOIN shopkit_products p ON p.id = i.product_id AND p.track_stock = 1 JOIN shopkit_stock_rules r ON r.id = i.stock_rule_id
    WHERE i.order_id = ? AND r.stock < 0 ORDER BY i.position`, orderId).toArray().map((r) => `${r.name}${r.variant ? ` (${r.variant})` : ''}: stok ${r.stock}`)
}

const byOrderId = (sql: SqlStorage, id: string) => sql.exec<Payment>('SELECT * FROM shopkit_online_payments WHERE merchant_order_id = ?', id).toArray()[0]

/** Duitku's callback. A signed one is a hint to ask Duitku; without an answer Duitku is told to send it again. */
export async function duitkuCallback(ctx: RpcContext, fields: Record<string, string>): Promise<{ status: 200 | 400 | 404 | 503; text: string }> {
  const { sql, storage } = ctx
  const config = await ctx.write(() => duitkuConfig(storage, ctx.env)) // waits for a backup, like every write
  if (!config) return { status: 503, text: 'Not configured' }
  if (!await callbackSignatureValid(fields, config)) return { status: 400, text: 'Bad Signature' }
  const payment = byOrderId(sql, fields.merchantOrderId ?? '')
  if (!payment) return { status: 404, text: 'Unknown order' }
  if (payment.status === 'paid') return { status: 200, text: 'OK' }
  const result = await checkTransaction(config, payment.merchant_order_id)
  await ctx.write(async () => {
    if (result.ok) applyTransaction(storage, payment.id, result)
    // Not settled yet: the alarm asks again soon, also if Duitku never calls back.
    if (!result.ok || result.state === 'pending') sql.exec('UPDATE shopkit_online_payments SET check_at = ? WHERE id = ?', Date.now() + 5 * MINUTE, payment.id)
    await scheduleAlarm(storage)
  })
  return result.ok ? { status: 200, text: 'OK' } : { status: 503, text: 'Try again' }
}

/** The buyer came back from Duitku (or pressed Cek Status): asks about the order's open transactions. */
export async function checkOnline(ctx: RpcContext, number: string, secret: string, clientKey: string): Promise<Refusal | { settled: boolean }> {
  const { sql, storage } = ctx
  const found = await ctx.write(() => {
    if (reserveAttemptKeys(sql, [[`shopkit-online-check:${clientKey}`, CHECK_LIMIT]])) return TOO_MANY
    return orderFor(sql, number, secret) ?? MISSING
  })
  if ('error' in found) return found
  const open = sql.exec<Payment>(`SELECT * FROM shopkit_online_payments WHERE order_id = ? AND status = 'pending' AND reference <> '' ORDER BY id DESC LIMIT 3`, found.id).toArray()
  const config = open.length ? await duitkuConfig(storage, ctx.env) : null
  for (const payment of open) {
    const result = config ? await checkTransaction(config, payment.merchant_order_id) : null
    if (result?.ok && result.state !== 'pending') await ctx.write(async () => { applyTransaction(storage, payment.id, result); await scheduleAlarm(storage) })
  }
  const now = sql.exec<{ payment_status: string }>('SELECT payment_status FROM shopkit_orders WHERE id = ?', found.id).one().payment_status
  return { settled: now !== 'unpaid' }
}

export const onlineDue = (sql: SqlStorage) => sql.exec<{ at: number | null }>('SELECT min(check_at) AS at FROM shopkit_online_payments WHERE check_at IS NOT NULL').one().at

/** The alarm's part: asks about transactions nobody reported back on, for a lost callback. */
export async function checkDue(ctx: RpcContext) {
  const { sql, storage } = ctx
  const due = sql.exec<Payment>(`SELECT * FROM shopkit_online_payments WHERE check_at <= ? ORDER BY check_at LIMIT 10`, Date.now()).toArray()
  const config = due.length ? await duitkuConfig(storage, ctx.env) : null
  for (const payment of due) {
    const result = config ? await checkTransaction(config, payment.merchant_order_id) : null
    await ctx.write(() => {
      const now = Date.now()
      if (result?.ok && result.state !== 'pending') return applyTransaction(storage, payment.id, result)
      if (result?.ok) {
        // Duitku says still pending: after its time is over nobody paid. (A late callback still settles it.)
        if (payment.expires_at <= now) sql.exec(`UPDATE shopkit_online_payments SET status = 'expired', check_at = NULL WHERE id = ? AND status = 'pending'`, payment.id)
        else sql.exec('UPDATE shopkit_online_payments SET check_at = ? WHERE id = ?', payment.expires_at + MINUTE, payment.id)
        return
      }
      // No answer proves nothing: the transaction stays open, asked again later, never given up on.
      const checks = payment.checks + 1
      sql.exec('UPDATE shopkit_online_payments SET checks = ?, check_at = ? WHERE id = ?', checks, now + Math.min(checks, CHECKS) * 10 * MINUTE, payment.id)
      if (checks === CHECKS) log(sql, payment.order_id, 'online_unchecked', `${payment.merchant_order_id}: ${result?.error ?? 'Duitku belum diatur.'}`)
    })
  }
}

/** Uji Koneksi: whether the stored code and key work, and the methods the Duitku project offers. */
export async function testDuitku(ctx: RpcContext): Promise<{ ok: boolean; message: string }> {
  const config = await duitkuConfig(ctx.storage, ctx.env)
  if (!config) return { ok: false, message: 'Merchant code atau API key Duitku belum diisi.' }
  const result = await testCredentials(config)
  return result.ok ? { ok: true, message: `Terhubung ke Duitku ${config.mode === 'sandbox' ? 'sandbox' : 'produksi'}.${result.methods.length ? ` Metode aktif: ${result.methods.join(', ')}.` : ' Belum ada metode pembayaran yang aktif di proyek ini.'}` }
    : { ok: false, message: result.error }
}

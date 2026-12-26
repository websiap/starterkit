// Pembayaran Online (SPEC 9), Durable Object only: a buyer's Duitku transactions and what a payment does to its order.
// Duitku is called between writes (`steps`), never while holding the write lock. A callback, the buyer's return, and
// the alarm all lead to the same question to Duitku; only its answer marks an order paid. Copied from shopkit's
// online.ts, with kioslink's statuses.
import { reserveAttemptKeys } from '@/features/auth/server'
import { deliverDue, nextMailDue } from '@/features/mail/server'
import type { RpcContext } from '@/server/plugin'
import { invalidateStorefront } from './cache'
import { callbackSignatureValid, checkTransaction, createInvoice, DUITKU_MAX_MINUTES, duitkuConfig, onlineReady, testCredentials, type TransactionState } from './duitku'
import { ONLINE_MIN, ORDER_MESSAGES } from './order'
import { event, expireDue, markPaid, scheduleAlarm, type OrderRowDb } from './orders'
import { rp } from './product'

type Payment = {
  id: number; order_id: number; merchant_order_id: string; amount: number; status: 'pending' | 'paid' | 'failed' | 'expired'; reference: string
  payment_url: string; origin: string; expires_at: number; check_at: number | null; checks: number
}
type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const MINUTE = 60_000
/** Payment pages opened per order, and started or checked per client in 15 minutes. */
const ORDER_LIMIT = 20
const START_LIMIT = 10
const CHECK_LIMIT = 30
/**
 * When Duitku does not answer, the alarm asks again 10 minutes later, then 20, and so on up to an hour, and keeps
 * asking (SPEC 9): only Duitku's own answer may close a transaction. At this many unanswered checks the order notes it.
 */
const CHECKS = 6

type Refusal = { ok: false; status: 404 | 409 | 429 | 502; error: string }
const TOO_MANY: Refusal = { ok: false, status: 429, error: ORDER_MESSAGES.limited }
const MISSING: Refusal = { ok: false, status: 404, error: ORDER_MESSAGES.orderMissing }
const conflict = (error: string): Refusal => ({ ok: false, status: 409, error })

const orderFor = (sql: SqlStorage, number: string, secret: string) => {
  const row = sql.exec<OrderRowDb>('SELECT * FROM kios_orders WHERE number = ?', number).toArray()[0]
  return row && secret.length === 24 && row.secret === secret ? row : null
}

/** First write: checks the order, and gives back its open payment page or records a new transaction. */
function prepare(sql: SqlStorage, number: string, secret: string, clientKey: string, origin: string):
  Refusal | { ok: true; url: string } | { ok: true; payment: Payment; order: OrderRowDb; minutes: number } {
  if (reserveAttemptKeys(sql, [[`kios-online:${clientKey}`, START_LIMIT]])) return TOO_MANY
  const order = orderFor(sql, number, secret)
  if (!order) return MISSING
  if (order.method !== 'online' || order.status !== 'pending') return conflict('Pesanan ini tidak menunggu pembayaran online.')
  if (!onlineReady(sql)) return conflict('Pembayaran online sedang tidak tersedia. Hubungi penjual.')
  if (order.total < ONLINE_MIN) return conflict(ORDER_MESSAGES.onlineMinimum)
  const now = Date.now()
  const minutes = Math.min(DUITKU_MAX_MINUTES, order.expires_at === null ? DUITKU_MAX_MINUTES : Math.floor((order.expires_at - now) / MINUTE))
  if (minutes < 1) return conflict('Batas waktu bayar pesanan ini sudah habis.')
  const open = sql.exec<Payment>(`SELECT * FROM kios_online_payments WHERE order_id = ? AND status = 'pending' AND payment_url <> '' AND amount = ? AND expires_at > ?
    ORDER BY id DESC LIMIT 1`, order.id, order.total, now + 2 * MINUTE).toArray()[0]
  if (open) return { ok: true, url: open.payment_url }
  if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM kios_online_payments WHERE order_id = ?', order.id).one().n >= ORDER_LIMIT) return TOO_MANY
  // Unique at Duitku for the merchant, also when two stores (or a test store) share one project and numbers alike.
  const merchantOrderId = `${order.number}-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  const payment = sql.exec<Payment>(`INSERT INTO kios_online_payments (order_id, merchant_order_id, amount, origin, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?) RETURNING *`, order.id, merchantOrderId, order.total, origin, now + minutes * MINUTE, now).one()
  return { ok: true, payment, order, minutes }
}

/** "Bayar Sekarang": the address of Duitku's payment page for this order. */
export async function startOnline(ctx: RpcContext, number: string, secret: string, clientKey: string, origin: string): Promise<Refusal | { ok: true; value: { url: string } }> {
  const { sql, storage } = ctx
  const prepared = await ctx.write(() => prepare(sql, number, secret, clientKey, origin))
  if (!prepared.ok) return prepared
  if (!('payment' in prepared)) return { ok: true, value: { url: prepared.url } }
  const { payment, order, minutes } = prepared
  const items = sql.exec<{ title: string }>('SELECT title FROM kios_order_items WHERE order_id = ? ORDER BY id', order.id).toArray().map((i) => i.title).join(', ')
  const config = await duitkuConfig(storage, ctx.env)
  const result = !config ? { ok: false as const, error: 'Duitku belum diatur.' } : await createInvoice(config, {
    merchantOrderId: payment.merchant_order_id, amount: payment.amount, productDetails: `${order.number}: ${items}`, email: order.email,
    phone: order.phone.replace(/[^\d+]/g, ''), name: order.name || order.email.split('@')[0]!,
    callbackUrl: `${origin}/api/webhook/duitku`, returnUrl: `${origin}/pesanan/${encodeURIComponent(order.number)}?s=${order.secret}&bayar=1`, minutes,
  })
  return ctx.write(async () => {
    if (!result.ok) {
      sql.exec(`UPDATE kios_online_payments SET status = 'failed' WHERE id = ?`, payment.id)
      event(sql, order.id, 'online_failed', result.error, Date.now())
      return { ok: false as const, status: 502 as const, error: 'Halaman pembayaran belum bisa dibuka. Coba lagi sebentar, atau hubungi penjual.' }
    }
    sql.exec('UPDATE kios_online_payments SET reference = ?, payment_url = ?, check_at = ? WHERE id = ?', result.reference, result.url,
      Math.max(Date.now() + MINUTE, payment.expires_at - MINUTE), payment.id)
    await scheduleAlarm(storage)
    return { ok: true as const, value: { url: result.url } }
  })
}

/**
 * Applies Duitku's answer about one transaction. Paid with the order's total: the order becomes paid, also when it had
 * expired meanwhile (SPEC 9; missing stock is noted). Money that does not fit is never dropped: a wrong amount, a
 * cancelled order, or a second payment is noted on the order's timeline for the creator. Idempotent (TC-14).
 */
export function applyTransaction(storage: Storage, paymentId: number, result: TransactionState): void {
  const { sql } = storage
  storage.transactionSync(() => {
    const payment = sql.exec<Payment>('SELECT * FROM kios_online_payments WHERE id = ?', paymentId).toArray()[0]
    if (!payment || payment.status === 'paid' || result.state === 'pending') return
    if (result.state === 'failed') { sql.exec(`UPDATE kios_online_payments SET status = 'failed', check_at = NULL WHERE id = ?`, payment.id); return }
    const order = sql.exec<OrderRowDb>('SELECT * FROM kios_orders WHERE id = ?', payment.order_id).one()
    const now = Date.now()
    sql.exec(`UPDATE kios_online_payments SET status = 'paid', amount = ?, paid_at = ?, check_at = NULL WHERE id = ?`, result.amount, now, payment.id)
    const detail = `${rp(result.amount)} lewat Duitku (${result.reference || payment.reference})`
    if (['pending', 'reported', 'expired'].includes(order.status) && order.total === result.amount) {
      markPaid(sql, order, `Dibayar ${detail}`, payment.origin, now, true)
    } else if (order.status === 'paid') event(sql, order.id, 'online_extra', `Pembayaran tambahan ${detail}: kembalikan ke pembeli`, now)
    else if (order.status === 'cancelled') event(sql, order.id, 'online_late', `Dibayar ${detail} setelah dibatalkan: kembalikan ke pembeli`, now)
    else event(sql, order.id, 'online_mismatch', `Dibayar ${detail}, total pesanan ${rp(order.total)}: periksa lalu konfirmasi`, now)
    invalidateStorefront(sql)
  })
}

const byMerchantId = (sql: SqlStorage, id: string) => sql.exec<Payment>('SELECT * FROM kios_online_payments WHERE merchant_order_id = ?', id).toArray()[0]

/** Duitku's callback. A signed one is a hint to ask Duitku; without an answer Duitku is told to send it again (TC-13). */
export async function duitkuCallback(ctx: RpcContext, fields: Record<string, string>): Promise<{ status: 200 | 400 | 404 | 503; text: string }> {
  const { sql, storage } = ctx
  const config = await ctx.write(() => duitkuConfig(storage, ctx.env)) // waits for a backup, like every write
  if (!config) return { status: 503, text: 'Not configured' }
  if (!await callbackSignatureValid(fields, config)) return { status: 400, text: 'Bad Signature' }
  const payment = byMerchantId(sql, fields.merchantOrderId ?? '')
  if (!payment) return { status: 404, text: 'Unknown order' }
  if (payment.status === 'paid') return { status: 200, text: 'OK' }
  const result = await checkTransaction(config, payment.merchant_order_id)
  await ctx.write(async () => {
    if (result.ok) applyTransaction(storage, payment.id, result)
    // Not settled yet: the alarm asks again soon, also if Duitku never calls back.
    if (!result.ok || result.state === 'pending') sql.exec('UPDATE kios_online_payments SET check_at = ? WHERE id = ?', Date.now() + 5 * MINUTE, payment.id)
    await scheduleAlarm(storage)
  })
  return result.ok ? { status: 200, text: 'OK' } : { status: 503, text: 'Try again' }
}

/** The buyer came back from Duitku (or pressed "Cek status"): asks about the order's open transactions. */
export async function checkOnline(ctx: RpcContext, number: string, secret: string, clientKey: string): Promise<Refusal | { ok: true; value: { settled: boolean } }> {
  const { sql, storage } = ctx
  const found = await ctx.write(() => {
    if (reserveAttemptKeys(sql, [[`kios-online-check:${clientKey}`, CHECK_LIMIT]])) return TOO_MANY
    return orderFor(sql, number, secret) ?? MISSING
  })
  if ('ok' in found) return found
  const open = sql.exec<Payment>(`SELECT * FROM kios_online_payments WHERE order_id = ? AND status = 'pending' AND reference <> '' ORDER BY id DESC LIMIT 3`, found.id).toArray()
  const config = open.length ? await duitkuConfig(storage, ctx.env) : null
  for (const payment of open) {
    const result = config ? await checkTransaction(config, payment.merchant_order_id) : null
    if (result?.ok && result.state !== 'pending') await ctx.write(async () => { applyTransaction(storage, payment.id, result); await scheduleAlarm(storage) })
  }
  const status = sql.exec<{ status: string }>('SELECT status FROM kios_orders WHERE id = ?', found.id).one().status
  return { ok: true, value: { settled: status !== 'pending' } }
}

/** The alarm's part: asks about transactions nobody reported back on, for a lost callback. */
export async function checkDue(ctx: RpcContext) {
  const { sql, storage } = ctx
  const due = sql.exec<Payment>(`SELECT * FROM kios_online_payments WHERE check_at <= ? ORDER BY check_at LIMIT 10`, Date.now()).toArray()
  const config = due.length ? await duitkuConfig(storage, ctx.env) : null
  for (const payment of due) {
    const result = config ? await checkTransaction(config, payment.merchant_order_id) : null
    await ctx.write(() => {
      const now = Date.now()
      if (result?.ok && result.state !== 'pending') return applyTransaction(storage, payment.id, result)
      if (result?.ok) {
        // Duitku says still pending: after its time is over nobody paid. (A late callback still settles it.)
        if (payment.expires_at <= now) sql.exec(`UPDATE kios_online_payments SET status = 'expired', check_at = NULL WHERE id = ? AND status = 'pending'`, payment.id)
        else sql.exec('UPDATE kios_online_payments SET check_at = ? WHERE id = ?', payment.expires_at + MINUTE, payment.id)
        return
      }
      // No answer proves nothing: the transaction stays open, asked again later (up to hourly), never given up on.
      const checks = payment.checks + 1
      sql.exec('UPDATE kios_online_payments SET checks = ?, check_at = ? WHERE id = ?', checks, now + Math.min(checks, CHECKS) * 10 * MINUTE, payment.id)
      if (checks === CHECKS) event(sql, payment.order_id, 'online_unchecked', `${payment.merchant_order_id}: ${result?.error ?? 'Duitku belum diatur.'}`, now)
    })
  }
}

/** Sends the mail that is due and points the alarm at the next retry. The outbox records what fails (`mail-state.ts`). */
export async function deliverMail(ctx: RpcContext) {
  await deliverDue({ storage: ctx.storage, env: ctx.env, write: ctx.write }).catch(() => undefined)
  await ctx.write(() => scheduleAlarm(ctx.storage))
}

/** The plugin's alarm: online payments first (a payment found keeps its order from expiring), expiry, mail, the next wake-up. */
export async function runAlarm(ctx: RpcContext) {
  await checkDue(ctx)
  await ctx.write(() => expireDue(ctx.storage, Date.now()))
  const due = nextMailDue(ctx.storage.sql)
  if (due !== null && due <= Date.now()) return deliverMail(ctx)
  await ctx.write(() => scheduleAlarm(ctx.storage))
}

/** "Uji koneksi": whether the stored code and key work, and the methods the Duitku project offers. */
export async function testDuitku(ctx: RpcContext): Promise<{ ok: boolean; message: string }> {
  const config = await duitkuConfig(ctx.storage, ctx.env)
  if (!config) return { ok: false, message: 'Merchant code atau API key Duitku belum diisi.' }
  const result = await testCredentials(config)
  return result.ok ? { ok: true, message: `Terhubung ke Duitku ${config.mode === 'sandbox' ? 'sandbox' : 'produksi'}.${result.methods.length ? ` Metode aktif: ${result.methods.join(', ')}.` : ' Belum ada metode pembayaran yang aktif di proyek ini.'}` }
    : { ok: false, message: result.error }
}

// Checkout, the buyer's order page, the creator's orders, and expiry (SPEC 8, 9 transfer, 10). Runs only inside the
// Durable Object. `createOrder` checks the product, stock, and rate, picks the unique code, and writes the order in
// one synchronous transaction: two buyers racing for the last unit cannot both get it.
import { reserveAttemptKeys } from '@/features/auth/server'
import { nextMailDue } from '@/features/mail/server'
import { getSetting } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import { orderAddons } from './addons'
import { blockShows } from './blocks'
import { countFlash } from './flashes'
import { invalidateStorefront } from './cache'
import { queueCreatorPaid, queueCreatorReported, queueOrderCreated, queueOrderPaid } from './emails'
import { orderMail } from './mail-state'
import {
  actionsFor, addonsText, checkCheckout, checkoutProduct, quote, ORDER_LIMITS, ORDER_MESSAGES, ORDER_PAGE_SIZE, ORDER_TABS, pickUniqueCode, STATUS_LABELS, METHOD_LABELS, toCsv,
  UNIQUE_CODE_MAX, type BankSnapshot, type CheckoutInput, type CheckoutProduct, type OrderAction, type OrderDetail, type OrderFilter, type OrderList, type OrderRow,
  type OrderStatus, type OrderTab, type PaymentMethod, type PublicOrder, type TransferReport,
} from './order'
import { listBankAccounts, shopState } from './payments'
import { productPage } from './products'
import { dayOf, dayStart } from './time'
import { voucherFor } from './vouchers'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type AlarmStorage = Storage & Pick<DurableObjectStorage, 'getAlarm' | 'setAlarm' | 'deleteAlarm'>
/** `product`: with a changed price, the product as it sells now, for the open checkout page. */
export type Failure = { ok: false; error: string; status: 404 | 409 | 422 | 429; product?: CheckoutProduct }
const fail = (error: string, status: Failure['status'] = 422): Failure => ({ ok: false, error, status })

export type OrderRowDb = {
  id: number; number: string; secret: string; email: string; name: string; phone: string; answers: string; subtotal: number; discount: number
  voucher_code: string; unique_code: number; total: number; method: PaymentMethod; bank: string | null; status: OrderStatus; report: string | null
  note: string; stock_held: number; stock_short: number; expires_at: number | null; paid_at: number | null; created_at: number
}
type ItemRow = { product_id: number; code: string | null; title: string; price: number; quantity: number; success_message: string | null; sale_id: number | null }

const orderRow = (sql: SqlStorage, number: string) => sql.exec<OrderRowDb>('SELECT * FROM kios_orders WHERE number = ?', number).toArray()[0]
const itemsOf = (sql: SqlStorage, orderId: number) => sql.exec<ItemRow>(`SELECT i.product_id, p.code, i.title, i.price, i.quantity, i.sale_id, p.success_message
  FROM kios_order_items i LEFT JOIN kios_products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.id`, orderId).toArray()

function publicOf(sql: SqlStorage, o: OrderRowDb): PublicOrder {
  const items = itemsOf(sql, o.id)
  return {
    number: o.number, status: o.status, method: o.method, email: o.email,
    items: items.map((i) => ({ code: i.code ?? '', title: i.title, price: i.price, quantity: i.quantity })), addons: orderAddons(sql, o.id),
    subtotal: o.subtotal, discount: o.discount, uniqueCode: o.unique_code, total: o.total,
    bank: o.bank ? JSON.parse(o.bank) as BankSnapshot : null, expiresAt: o.expires_at, paidAt: o.paid_at, createdAt: o.created_at,
    successMessage: o.status === 'paid' ? items.map((i) => i.success_message ?? '').find(Boolean) ?? '' : '',
  }
}

export const event = (sql: SqlStorage, orderId: number, type: string, detail: string, at: number) =>
  sql.exec('INSERT INTO kios_order_events (order_id, type, detail, at) VALUES (?, ?, ?, ?)', orderId, type, detail, at)

export const randomSecret = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** `KL-YYMMDD-NNNN`: the day in the store's time zone and that day's sequence. */
function nextNumber(sql: SqlStorage, now: number): string {
  const day = dayOf(now, getSetting(sql, 'kios.timezone')).replace(/-/g, '').slice(2)
  const prefix = `KL-${day}-`
  const last = sql.exec<{ n: number | null }>('SELECT max(CAST(substr(number, 11) AS INTEGER)) AS n FROM kios_orders WHERE number LIKE ?', `${prefix}%`).one().n ?? 0
  return `${prefix}${String(last + 1).padStart(4, '0')}`
}

/** A code no unpaid transfer order of the same total would collide with (SPEC 9, TC-12). */
function uniqueCodeFor(sql: SqlStorage, amount: number): number {
  const taken = new Set(sql.exec<{ total: number }>(`SELECT total FROM kios_orders WHERE method = 'transfer' AND status IN ('pending', 'reported')
    AND total BETWEEN ? AND ?`, amount + 1, amount + UNIQUE_CODE_MAX).toArray().map((r) => r.total - amount))
  return pickUniqueCode(taken, UNIQUE_CODE_MAX) ?? 0
}

/** Takes up to `quantity` from a product's stock; answers how many units were missing (only a late payment has any). */
function takeStock(sql: SqlStorage, productId: number, quantity: number): number {
  const stock = sql.exec<{ stock: number | null }>('SELECT stock FROM kios_products WHERE id = ?', productId).toArray()[0]?.stock ?? null
  if (stock === null) return 0
  const taken = Math.min(stock, quantity)
  sql.exec('UPDATE kios_products SET stock = stock - ?, updated_at = ? WHERE id = ?', taken, Date.now(), productId)
  return quantity - taken
}

/** Gives back what an expired or cancelled order holds: stock, and its units of a flash sale's quota (SPEC 17). */
function releaseStock(sql: SqlStorage, o: Pick<OrderRowDb, 'id' | 'stock_held'>) {
  if (!o.stock_held) return
  for (const item of itemsOf(sql, o.id)) {
    sql.exec('UPDATE kios_products SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL', item.quantity, item.product_id)
    if (item.sale_id !== null) countFlash(sql, item.sale_id, -item.quantity)
  }
  sql.exec('UPDATE kios_orders SET stock_held = 0 WHERE id = ?', o.id)
}

/** Counts the units of an order that just became paid (SPEC 26). `markPaid` and a free order call it, once each. */
const countSold = (sql: SqlStorage, orderId: number) => {
  for (const item of itemsOf(sql, orderId)) sql.exec('UPDATE kios_products SET sold_count = sold_count + ? WHERE id = ?', item.quantity, item.product_id)
}

/** Marks an order paid once (SPEC 9: a repeated confirmation changes nothing). Takes stock back if expiry released it. */
export function markPaid(sql: SqlStorage, o: OrderRowDb, detail: string, origin: string, now: number, notifyCreator: boolean) {
  if (o.status === 'paid') return
  let short = 0
  if (!o.stock_held) for (const item of itemsOf(sql, o.id)) {
    short += takeStock(sql, item.product_id, item.quantity)
    if (item.sale_id !== null) countFlash(sql, item.sale_id, item.quantity)
  }
  sql.exec(`UPDATE kios_orders SET status = 'paid', paid_at = ?, stock_held = 1, stock_short = stock_short + ?, updated_at = ? WHERE id = ?`, now, short, now, o.id)
  countSold(sql, o.id)
  event(sql, o.id, 'paid', detail, now)
  if (short) event(sql, o.id, 'stock', `Stok kurang ${short} saat pembayaran diterima`, now)
  const paid = publicOf(sql, orderRow(sql, o.number)!)
  queueOrderPaid(sql, paid, o.secret, origin)
  if (notifyCreator) queueCreatorPaid(sql, paid, origin)
}

/**
 * Creates an order from the checkout form (SPEC 8). Null: the product is missing, deleted, hidden, or outside its
 * window (404, TC-07). A total of 0 is paid at once (method `free`). The price is the one of this moment (a flash
 * sale's while it runs); when the buyer saw another total, nothing is written and the new price is answered (SPEC 17).
 */
export function createOrder(storage: Storage, code: string, input: CheckoutInput, clientKey: string, origin: string, now = Date.now()):
  { ok: true; value: { number: string; secret: string } } | Failure | null {
  const { sql } = storage
  return storage.transactionSync(() => {
    const page = productPage(sql, code)
    if (!page || !blockShows({ visible: true, show_from: page.showFrom, show_until: page.showUntil }, now)) return null
    const product = { ...checkoutProduct(page, now), id: page.id }
    // During a sale the voucher is not looked up: checkCheckout refuses it, after the total the buyer saw is compared.
    const voucher = input.voucher && !product.sale ? voucherFor(sql, input.voucher, product.id, now) : null
    if (voucher && !voucher.ok) return fail(voucher.error)
    const seen = quote(product, input, voucher?.value.terms ?? null)
    if (seen.ok && input.expectedTotal !== null && seen.value.total !== input.expectedTotal) return { ...fail(ORDER_MESSAGES.changed, 409), product: checkoutProduct(page, now) }
    const checked = checkCheckout(product, shopState(sql), input, voucher?.value.terms ?? null)
    if (!checked.ok) return fail(checked.error)
    const limited = reserveAttemptKeys(sql, [[`kios-order:${clientKey}`, ORDER_LIMITS.client], [`kios-order-email:${input.email}`, ORDER_LIMITS.email]])
    if (limited) return fail(ORDER_MESSAGES.limited, 429)
    const q = checked.value
    if (product.stock !== null) {
      const updated = sql.exec('UPDATE kios_products SET stock = stock - ? WHERE id = ? AND stock >= ? RETURNING id', q.quantity, product.id, q.quantity).toArray()
      if (!updated.length) return fail(ORDER_MESSAGES.stock, 409)
    }
    // The quota was checked above and nothing can write in between.
    if (product.sale) countFlash(sql, product.sale.id, q.quantity)
    const free = q.method === 'free'
    const transfer = q.method === 'transfer'
    const base = q.subtotal - q.discount
    const uniqueCode = transfer && getSetting(sql, 'kios.uniqueCode') ? uniqueCodeFor(sql, base) : 0
    const account = transfer ? listBankAccounts(sql)[0] : undefined
    const bank: BankSnapshot | null = account ? { bank: account.bank, name: account.name, number: account.number } : null
    const number = nextNumber(sql, now)
    const secret = randomSecret()
    const answers = product.questions.map((question, i) => ({ label: question.label, answer: input.answers[i] ?? '' }))
    const expiresAt = free ? null : now + getSetting(sql, 'kios.expiryHours') * 3_600_000
    const { id } = sql.exec<{ id: number }>(`INSERT INTO kios_orders (number, secret, email, name, phone, answers, subtotal, discount, voucher_code, voucher_id,
      unique_code, total, method, bank, status, stock_held, expires_at, paid_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?) RETURNING id`,
    number, secret, input.email, product.askName === 'off' ? '' : input.name, product.askPhone === 'off' ? '' : input.phone, JSON.stringify(answers),
    q.subtotal, q.discount, q.discount ? input.voucher : '', q.discount ? voucher!.value.id : null, uniqueCode, base + uniqueCode, q.method, bank && JSON.stringify(bank), free ? 'paid' : 'pending', expiresAt,
    free ? now : null, now, now).one()
    sql.exec('INSERT INTO kios_order_items (order_id, product_id, title, price, quantity, sale_id) VALUES (?, ?, ?, ?, ?, ?)', id, product.id, product.title, q.unit, q.quantity, product.sale?.id ?? null)
    for (const a of q.addons) sql.exec('INSERT INTO kios_order_addons (order_id, addon_id, name, price) VALUES (?, ?, ?, ?)', id, a.id, a.name, a.price)
    event(sql, id, 'created', `Pesanan dibuat (${METHOD_LABELS[q.method]})`, now)
    const order = publicOf(sql, orderRow(sql, number)!)
    if (free) {
      countSold(sql, id)
      event(sql, id, 'paid', 'Gratis', now)
      queueOrderPaid(sql, order, secret, origin)
      queueCreatorPaid(sql, order, origin)
    } else queueOrderCreated(sql, order, secret, origin)
    return { ok: true, value: { number, secret } }
  })
}

/** The buyer's order page: null unless the secret matches (TC-16). */
export function getPublicOrder(sql: SqlStorage, number: string, secret: string): PublicOrder | null {
  const o = orderRow(sql, number)
  return o && secret.length === 24 && o.secret === secret ? publicOf(sql, o) : null
}

/** "Sudah Transfer" (SPEC 9): a pending transfer order becomes `reported` and stops expiring. */
export function reportTransfer(storage: Storage, number: string, secret: string, report: TransferReport, clientKey: string, origin: string, now = Date.now()):
  { ok: true; value: PublicOrder } | Failure | null {
  const { sql } = storage
  return storage.transactionSync(() => {
    const o = orderRow(sql, number)
    if (!o || o.secret !== secret) return null
    const limited = reserveAttemptKeys(sql, [[`kios-report:${clientKey}`, ORDER_LIMITS.client]])
    if (limited) return fail(ORDER_MESSAGES.limited, 429)
    if (o.status !== 'pending' || o.method !== 'transfer' || (o.expires_at !== null && o.expires_at <= now)) return fail(ORDER_MESSAGES.notPending, 409)
    sql.exec(`UPDATE kios_orders SET status = 'reported', report = ?, updated_at = ? WHERE id = ?`, JSON.stringify({ ...report, at: now }), now, o.id)
    event(sql, o.id, 'reported', `Pembeli melaporkan transfer: ${report.sender} (${report.bank})`, now)
    const order = publicOf(sql, orderRow(sql, number)!)
    queueCreatorReported(sql, order, report, origin)
    return { ok: true, value: order }
  })
}

// The creator's orders (/admin/pesanan).

/** The WHERE clause of a filter, without its tab (the tab counts are taken over the rest). */
function filterSql(sql: SqlStorage, f: OrderFilter): { where: string[]; args: unknown[] } {
  const zone = getSetting(sql, 'kios.timezone')
  const where: string[] = [], args: unknown[] = []
  if (f.q) {
    const like = `%${f.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    where.push("(lower(o.number) LIKE ? ESCAPE '\\' OR o.email LIKE ? ESCAPE '\\')")
    args.push(like, like)
  }
  if (f.product) { where.push('EXISTS (SELECT 1 FROM kios_order_items i WHERE i.order_id = o.id AND i.product_id = ?)'); args.push(f.product) }
  if (f.from) { where.push('o.created_at >= ?'); args.push(dayStart(f.from, zone)) }
  if (f.to) { where.push('o.created_at < ?'); args.push(dayStart(f.to, zone) + 86_400_000) }
  return { where, args }
}

type ListRow = Omit<OrderRow, 'createdAt' | 'paidAt' | 'addons'> & { created_at: number; paid_at: number | null; addons: string }
const LIST_COLUMNS = `o.number, o.email, o.name, o.total, o.method, o.status, o.created_at, o.paid_at,
  (SELECT group_concat(title, ', ') FROM kios_order_items i WHERE i.order_id = o.id) AS title,
  (SELECT sum(quantity) FROM kios_order_items i WHERE i.order_id = o.id) AS quantity,
  (SELECT json_group_array(json_object('name', name, 'price', price)) FROM kios_order_addons a WHERE a.order_id = o.id) AS addons`
const toListRow = ({ created_at, paid_at, addons, ...r }: ListRow): OrderRow => ({ ...r, addons: JSON.parse(addons) as OrderRow['addons'], createdAt: created_at, paidAt: paid_at })

function filteredRows(sql: SqlStorage, f: OrderFilter, limit: number, offset: number) {
  const { where, args } = filterSql(sql, f)
  const statuses = ORDER_TABS[f.tab].statuses
  where.push(`o.status IN (${statuses.map(() => '?').join(', ')})`)
  args.push(...statuses)
  const clause = `WHERE ${where.join(' AND ')}`
  const total = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kios_orders o ${clause}`, ...args).one().n
  const items = sql.exec<ListRow>(`SELECT ${LIST_COLUMNS} FROM kios_orders o ${clause} ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`, ...args, limit, offset)
    .toArray().map(toListRow)
  return { items, total }
}

export function listOrders(sql: SqlStorage, f: OrderFilter): OrderList {
  const { items, total } = filteredRows(sql, f, ORDER_PAGE_SIZE, (f.page - 1) * ORDER_PAGE_SIZE)
  const { where, args } = filterSql(sql, f)
  const byStatus = new Map(sql.exec<{ status: OrderStatus; n: number }>(
    `SELECT o.status, count(*) AS n FROM kios_orders o ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY o.status`, ...args).toArray().map((r) => [r.status, r.n]))
  const counts = Object.fromEntries(Object.entries(ORDER_TABS).map(([tab, { statuses }]) =>
    [tab, statuses.reduce((n, s) => n + (byStatus.get(s) ?? 0), 0)])) as Record<OrderTab, number>
  const products = sql.exec<{ id: number; title: string }>(`SELECT id, title FROM kios_products
    WHERE deleted_at IS NULL OR id IN (SELECT product_id FROM kios_order_items) ORDER BY title, id`).toArray()
  return { items, total, counts, products }
}

/** CSV of every order the filter shows (TC-25), newest first, up to 10,000 rows. */
export function exportOrders(sql: SqlStorage, f: OrderFilter): string {
  const zone = getSetting(sql, 'kios.timezone')
  const time = (at: number | null) => (at === null ? '' : new Date(at).toLocaleString('sv-SE', { timeZone: zone }))
  const { items } = filteredRows(sql, f, 10_000, 0)
  return toCsv([['Nomor', 'Tanggal', 'Email', 'Nama', 'Produk', 'Jumlah', 'Total', 'Cara bayar', 'Status', 'Dibayar', 'Add-on'],
    ...items.map((o) => [o.number, time(o.createdAt), o.email, o.name, o.title, o.quantity, o.total, METHOD_LABELS[o.method], STATUS_LABELS[o.status], time(o.paidAt), addonsText(o.addons)])])
}

export function getOrderDetail(sql: SqlStorage, number: string): OrderDetail | null {
  const o = orderRow(sql, number)
  if (!o) return null
  return {
    ...publicOf(sql, o), name: o.name, phone: o.phone, answers: JSON.parse(o.answers) as OrderDetail['answers'], voucherCode: o.voucher_code,
    note: o.note, report: o.report ? JSON.parse(o.report) as OrderDetail['report'] : null, stockShort: o.stock_short,
    mail: orderMail(sql, o.number, o.status === 'paid'),
    flashSale: itemsOf(sql, o.id).some((i) => i.sale_id !== null),
    events: sql.exec<{ type: string; detail: string; at: number }>('SELECT type, detail, at FROM kios_order_events WHERE order_id = ? ORDER BY id', o.id).toArray(),
  }
}

export function saveOrderNote(sql: SqlStorage, number: string, note: string): OrderDetail | null {
  const o = orderRow(sql, number)
  if (!o) return null
  sql.exec('UPDATE kios_orders SET note = ?, updated_at = ? WHERE id = ?', note, Date.now(), o.id)
  return getOrderDetail(sql, number)
}

/**
 * The creator's actions (SPEC 9, 10): confirm a transfer (`paid`), reject a report (back to `pending`), cancel an
 * unpaid order (stock released), or send the buyer's email again (how to pay, or the
 * access email of a paid one).
 */
export function orderAction(storage: Storage, number: string, action: OrderAction, origin: string, now = Date.now()): { ok: true; value: OrderDetail } | Failure | null {
  const { sql } = storage
  return storage.transactionSync(() => {
    const o = orderRow(sql, number)
    if (!o) return null
    if (!actionsFor(o.status, o.method).includes(action)) return fail(ORDER_MESSAGES.action, 409)
    if (action === 'confirm') markPaid(sql, o, o.status === 'expired' ? 'Transfer dikonfirmasi setelah kedaluwarsa' : 'Transfer dikonfirmasi', origin, now, false)
    else if (action === 'reject') {
      sql.exec(`UPDATE kios_orders SET status = 'pending', report = NULL, updated_at = ? WHERE id = ?`, now, o.id)
      event(sql, o.id, 'rejected', 'Laporan transfer ditolak', now)
    } else if (action === 'cancel') {
      releaseStock(sql, o)
      sql.exec(`UPDATE kios_orders SET status = 'cancelled', updated_at = ? WHERE id = ?`, now, o.id)
      event(sql, o.id, 'cancelled', 'Dibatalkan penjual', now)
    } else {
      const queue = o.status === 'paid' ? queueOrderPaid : queueOrderCreated
      queue(sql, publicOf(sql, o), o.secret, origin)
      event(sql, o.id, 'resent', 'Penjual mengirim ulang email', now)
    }
    return { ok: true, value: getOrderDetail(sql, number)! }
  })
}

// Expiry and the alarm's schedule (copied from shopkit's expiry.ts; the alarm itself is in online.ts).

/** Expires every pending order due by `now`: stock released (SPEC 8). A reported order never expires (SPEC 9). */
export function expireDue(storage: Storage, now: number): number {
  const { sql } = storage
  return storage.transactionSync(() => {
    const due = sql.exec<OrderRowDb>(`SELECT * FROM kios_orders WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at`, now).toArray()
    for (const o of due) {
      releaseStock(sql, o)
      sql.exec(`UPDATE kios_orders SET status = 'expired', updated_at = ? WHERE id = ?`, now, o.id)
      event(sql, o.id, 'expired', 'Otomatis: lewat batas waktu bayar', now)
    }
    // The alarm is no RPC write, so `afterWrite` does not clear the storefront's cached stock.
    if (due.length) invalidateStorefront(sql)
    return due.length
  })
}

/** Points the alarm at the next expiry, online payment check, or mail due, or clears it. The kios plugin owns the alarm. */
export async function scheduleAlarm(storage: AlarmStorage) {
  const expiry = storage.sql.exec<{ at: number | null }>(`SELECT min(expires_at) AS at FROM kios_orders WHERE status = 'pending' AND expires_at IS NOT NULL`).one().at
  const online = storage.sql.exec<{ at: number | null }>('SELECT min(check_at) AS at FROM kios_online_payments WHERE check_at IS NOT NULL').one().at
  const due = [expiry, online, nextMailDue(storage.sql)].filter((v): v is number => v !== null)
  const next = due.length ? Math.min(...due) : null
  const current = await storage.getAlarm()
  if (next === null) { if (current !== null) await storage.deleteAlarm(); return }
  if (current !== next) await storage.setAlarm(next)
}

/** For write methods that change an order's expiry or queue mail: point the alarm again before answering. */
export async function rescheduled<T>({ storage }: RpcContext, result: T): Promise<T> {
  await scheduleAlarm(storage)
  return result
}

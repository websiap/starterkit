// Export tables: orders, products in Berdu's import shapes (Produk Baru, Update Harga, Update Stok, Update Berat), and
// customers (Pelanggan import shape). The routes turn a table into CSV or XLSX (table-file.ts).
import { getSetting } from '@/features/settings/server'
import type { Product } from './contract'
import { dayStart } from './report'
import { ADMIN_PAYMENT_LABELS, SHIPPING_STATUS_LABELS, type PaymentStatus } from './order'
import { amountToPayOf, DISPLAY_PAYMENT_METHOD_LABELS, dueOf, effectivePaymentMethod, isBalanceClosed, type PaymentMethod } from './payment'
import { hasLabelSql, orderLabelsSql } from './labels'
import { hasPreorderSql, readyOf } from './preorder'
import { orderReadyLabel } from './format'
import type { OrderPreOrder } from './order'
import { TABS } from './order-admin'
import type { Group, Opts } from './pricing'
import { getProduct } from './products'
import { AFFILIATE_ENTRY_LABELS, formatPayoutMonths, formatShortDate, PAYOUT_STATUS_LABELS, type PayoutStatus } from './affiliate-contract'
import { maskBankNumber } from './rewards'
import type { Cell, Table } from './table-file'

export type ExportKind = 'orders' | 'products' | 'prices' | 'stocks' | 'weights' | 'customers' | 'points' | 'redemptions' | 'affiliate_transactions' | 'affiliate_payouts'
export const EXPORT_KINDS: Record<ExportKind, string> = {
  orders: 'Order', products: 'Produk Baru', prices: 'Update Harga', stocks: 'Update Stok', weights: 'Update Berat', customers: 'Pelanggan',
  points: 'Poin', redemptions: 'Penukaran Hadiah',
  affiliate_transactions: 'Transaksi Afiliasi', affiliate_payouts: 'Pencairan Afiliasi',
}
/** Orders: the order list's tab and period (store dates). */
export type ExportFilter = { tab: string; from: string; to: string; label: number | null; preorder?: boolean; fullBank?: boolean }

export const EXPORT_PAGE_SIZE = 500

const POINT_KIND_LABELS: Record<string, string> = {
  order: 'Order', staff: 'Ubah Poin', expire: 'Hangus', carry: 'Pindah Periode', redeem: 'Penukaran', redeem_return: 'Pengembalian',
}
const REDEMPTION_STATUS_LABELS: Record<string, string> = {
  waiting: 'Menunggu', approved: 'Disetujui', done: 'Selesai', rejected: 'Ditolak', cancelled: 'Dibatalkan',
}
const POINTS_HEADER = ['ID', 'Waktu', 'Kode Pelanggan', 'Nama Pelanggan', 'Periode', 'Jenis', 'Jumlah', 'Saldo Setelah', 'Nomor Order', 'Alasan', 'Oleh']
const REDEMPTIONS_HEADER = ['Kode', 'Waktu', 'Status', 'Kode Pelanggan', 'Nama Pelanggan', 'Hadiah', 'Jumlah', 'Poin Satuan', 'Total Poin', 'Poin Hangus', 'Jadwal', 'Tahun Batas', 'Bank', 'Nomor Rekening', 'Pemilik Rekening', 'Alamat', 'Catatan', 'Alasan Tolak', 'Disetujui', 'Selesai', 'Ditolak', 'Dibatalkan']

const timeFormat = (timeZone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' })

export function exportPointsPage(sql: SqlStorage, afterId = 0, limit = EXPORT_PAGE_SIZE): { rows: Cell[][]; nextAfterId: number | null; header: string[] } {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const time = timeFormat(timeZone)
  const size = Math.min(EXPORT_PAGE_SIZE, Math.max(1, Math.floor(limit)))
  const items = sql.exec<{
    id: number; at: number; customer_code: string | null; customer_name: string | null; first_day: string; last_day: string | null
    kind: string; balance_entry_id: number | null; delta: number; after: number; order_number: string | null; reason: string; actor: string | null
  }>(
    `SELECT e.id, e.at, c.code AS customer_code, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) AS customer_name,
            p.first_day, p.last_day, e.kind, e.balance_entry_id, e.delta, e.after, o.number AS order_number, e.reason, u.username AS actor
     FROM shopkit_point_entries e
     JOIN shopkit_point_periods p ON p.id = e.period_id
     LEFT JOIN shopkit_customers c ON c.id = e.customer_id
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.id > ? ORDER BY e.id ASC LIMIT ?`,
    afterId, size,
  ).toArray()
  const rows: Cell[][] = items.map((r) => [
    r.id, time.format(new Date(r.at)), r.customer_code ?? '', r.customer_name ?? '',
    r.last_day ? `${r.first_day} s.d. ${r.last_day}` : `${r.first_day}+`,
    r.balance_entry_id !== null ? 'Diubah jadi saldo' : (POINT_KIND_LABELS[r.kind] ?? r.kind), r.delta, r.after, r.order_number ?? '', r.reason, r.actor ?? '',
  ])
  return { header: POINTS_HEADER, rows, nextAfterId: items.length === size ? items.at(-1)!.id : null }
}

export function exportRedemptionsPage(sql: SqlStorage, afterId = 0, limit = EXPORT_PAGE_SIZE, fullBank = false): { rows: Cell[][]; nextAfterId: number | null; header: string[] } {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const time = timeFormat(timeZone)
  const size = Math.min(EXPORT_PAGE_SIZE, Math.max(1, Math.floor(limit)))
  const items = sql.exec<{
    id: number; code: string; created_at: number; status: string; customer_code: string | null; customer_name: string | null
    reward_name: string; qty: number; points_each: number; points_total: number; voided_points: number; window_name: string | null; limit_year: string
    bank_name: string | null; bank_number: string | null; bank_owner: string | null; address_json: string | null
    note: string; reject_reason: string; approved_at: number | null; done_at: number | null; rejected_at: number | null; cancelled_at: number | null
  }>(
    `SELECT r.id, r.code, r.created_at, r.status, c.code AS customer_code, trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) AS customer_name,
            r.reward_name, r.qty, r.points_each, r.points_total, r.voided_points, w.name AS window_name, r.limit_year,
            r.bank_name, r.bank_number, r.bank_owner, r.address_json, r.note, r.reject_reason, r.approved_at, r.done_at, r.rejected_at, r.cancelled_at
     FROM shopkit_redemptions r
     LEFT JOIN shopkit_customers c ON c.id = r.customer_id
     LEFT JOIN shopkit_reward_windows w ON w.id = r.window_id
     WHERE r.id > ? ORDER BY r.id ASC LIMIT ?`,
    afterId, size,
  ).toArray()
  const fmt = (ms: number | null) => ms === null ? '' : time.format(new Date(ms))
  const fmtAddr = (json: string | null) => {
    if (!fullBank || !json) return ''
    try {
      const a = JSON.parse(json) as { name?: string; phone?: string; address?: string; region?: string; postalCode?: string }
      return [a.name, a.phone, a.address, a.region, a.postalCode].filter(Boolean).join(', ')
    } catch { return '' }
  }
  const rows: Cell[][] = items.map((r) => [
    r.code, fmt(r.created_at), REDEMPTION_STATUS_LABELS[r.status] ?? r.status, r.customer_code ?? '', r.customer_name ?? '',
    r.reward_name, r.qty, r.points_each, r.points_total, r.voided_points, r.window_name ?? '', r.limit_year,
    r.bank_name ?? '', r.bank_number ? (fullBank ? r.bank_number : maskBankNumber(r.bank_number)) : '',
    fullBank ? (r.bank_owner ?? '') : '', fmtAddr(r.address_json),
    r.note, r.reject_reason, fmt(r.approved_at), fmt(r.done_at), fmt(r.rejected_at), fmt(r.cancelled_at),
  ])
  return { header: REDEMPTIONS_HEADER, rows, nextAfterId: items.length === size ? items.at(-1)!.id : null }
}

const AFFILIATE_TX_HEADER = ['ID', 'Waktu', 'Kode Afiliasi', 'Nama Afiliasi', 'Jenis', 'Nomor Order', 'Jumlah', 'Saldo Setelah', 'Hari Efektif', 'Alasan', 'Oleh']
const AFFILIATE_PAYOUT_HEADER = ['ID', 'Tanggal Cair', 'Status', 'Kode Afiliasi', 'Nama Afiliasi', 'Metode', 'Bulan', 'Komisi', 'Potongan Pajak', 'Ditransfer', 'Bank', 'Nomor Rekening', 'Pemilik Rekening', 'Catatan', 'Alasan Batal', 'Oleh', 'Dibatalkan Oleh']

export function exportAffiliateTransactionsPage(sql: SqlStorage, afterId = 0, limit = EXPORT_PAGE_SIZE): { rows: Cell[][]; nextAfterId: number | null; header: string[] } {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const time = timeFormat(timeZone)
  const size = Math.min(EXPORT_PAGE_SIZE, Math.max(1, Math.floor(limit)))
  const items = sql.exec<{
    id: number; at: number; affiliate_code: string; affiliate_name: string | null; kind: string
    order_number: string | null; delta: number; after: number; effective_day: string; reason: string; actor: string | null
  }>(
    `SELECT e.id, e.at, a.code AS affiliate_code,
            CASE WHEN c.id IS NULL THEN NULL ELSE trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) END AS affiliate_name,
            e.kind, o.number AS order_number, e.delta, e.after, e.effective_day, e.reason, u.username AS actor
     FROM shopkit_commission_entries e
     JOIN shopkit_affiliates a ON a.id = e.affiliate_id
     LEFT JOIN shopkit_customers c ON c.id = a.customer_id
     LEFT JOIN shopkit_orders o ON o.id = e.order_id
     LEFT JOIN users u ON u.id = e.actor_id
     WHERE e.id > ? ORDER BY e.id ASC LIMIT ?`,
    afterId, size,
  ).toArray()
  const rows: Cell[][] = items.map((r) => [
    r.id, time.format(new Date(r.at)), r.affiliate_code, r.affiliate_name ?? '',
    AFFILIATE_ENTRY_LABELS[r.kind as keyof typeof AFFILIATE_ENTRY_LABELS] ?? r.kind,
    r.order_number ?? '', r.delta, r.after, r.effective_day, r.reason, r.actor ?? '',
  ])
  return { header: AFFILIATE_TX_HEADER, rows, nextAfterId: items.length === size ? items.at(-1)!.id : null }
}

export function exportAffiliatePayoutsPage(sql: SqlStorage, afterId = 0, limit = EXPORT_PAGE_SIZE, fullBank = false): { rows: Cell[][]; nextAfterId: number | null; header: string[] } {
  const size = Math.min(EXPORT_PAGE_SIZE, Math.max(1, Math.floor(limit)))
  const items = sql.exec<{
    id: number; paid_date: string; status: PayoutStatus; affiliate_code: string; affiliate_name: string | null
    method: 'bank' | 'balance'; months: string; gross_amount: number; tax_amount: number; net_amount: number
    bank_name: string | null; bank_number: string | null; bank_owner: string | null
    note: string; cancel_reason: string | null; actor: string | null; cancelled_by: string | null
  }>(
    `SELECT p.id, p.paid_date, p.status, a.code AS affiliate_code,
            CASE WHEN c.id IS NULL THEN NULL ELSE trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) END AS affiliate_name,
            p.method, p.months, p.gross_amount, p.tax_amount, p.net_amount,
            p.bank_name, p.bank_number, p.bank_owner, p.note, p.cancel_reason, u1.username AS actor, u2.username AS cancelled_by
     FROM shopkit_affiliate_payouts p
     JOIN shopkit_affiliates a ON a.id = p.affiliate_id
     LEFT JOIN shopkit_customers c ON c.id = a.customer_id
     LEFT JOIN users u1 ON u1.id = p.actor_id
     LEFT JOIN users u2 ON u2.id = p.cancelled_by
     WHERE p.id > ? ORDER BY p.id ASC LIMIT ?`,
    afterId, size,
  ).toArray()
  const rows: Cell[][] = items.map((r) => [
    r.id, formatShortDate(r.paid_date), PAYOUT_STATUS_LABELS[r.status] ?? r.status,
    r.affiliate_code, r.affiliate_name ?? '',
    r.method === 'balance' ? 'Saldo' : 'Transfer bank',
    formatPayoutMonths(r.months ? r.months.split(',').filter(Boolean) : []),
    r.gross_amount, r.tax_amount, r.net_amount,
    r.bank_name ?? '',
    r.bank_number ? (fullBank ? r.bank_number : maskBankNumber(r.bank_number)) : '',
    fullBank ? (r.bank_owner ?? '') : '',
    r.note, r.cancel_reason ?? '', r.actor ?? '', r.cancelled_by ?? '',
  ])
  return { header: AFFILIATE_PAYOUT_HEADER, rows, nextAfterId: items.length === size ? items.at(-1)!.id : null }
}

export function exportTable(sql: SqlStorage, kind: Exclude<ExportKind, 'points' | 'redemptions' | 'affiliate_transactions' | 'affiliate_payouts'>, origin: string, filter: ExportFilter): Table {
  if (kind === 'orders') return ordersTable(sql, filter)
  if (kind === 'customers') return customersTable(sql)
  const products = sql.exec<{ code: string }>('SELECT code FROM shopkit_products WHERE archived_at IS NULL ORDER BY id').toArray().map((r) => getProduct(sql, r.code)!)
  if (kind === 'products') return newProductsTable(products, origin)
  const groups = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM shopkit_reseller_groups').toArray().map((g) => [g.id, g.name]))
  return ruleTable(products, kind, groups)
}

/** Berat in Berdu's form: `1kg` for whole kilograms, else `500g`. */
export const weightText = (grams: number) => grams > 0 && grams % 1000 === 0 ? `${grams / 1000}kg` : `${grams}g`
const options = (groups: Group[], opts: Opts): Cell[] => [0, 1, 2].map((i) => {
  const ref = opts[i]
  return ref === null || ref === undefined ? '' : groups[i]?.options.find((o) => o.ref === ref)?.name ?? ''
})

function newProductsTable(products: Product[], origin: string): Table {
  const header = ['Nama', 'Harga', 'Harga Coret', 'Kode Stok (SKU)', 'Stok', 'Deskripsi', 'Berat', 'Tags', 'Gambar 1', 'Gambar 2', 'Gambar 3', 'Gambar 4',
    'Gambar 5', 'Gambar 6', 'Grup Variasi 1', 'Opsi Variasi 1', 'Grup Variasi 2', 'Opsi Variasi 2', 'Grup Variasi 3', 'Opsi Variasi 3']
  return { header, rows: products.map((p) => {
    const price = p.priceRules.find((r) => r.opts.every((o) => o === null) && r.minQty <= 1) ?? p.priceRules[0]
    const images = Array.from({ length: 6 }, (_, i) => p.images[i] ? `${origin}/media/${p.images[i]}` : '')
    const variations = [0, 1, 2].flatMap((i) => p.groups[i] ? [p.groups[i]!.name, p.groups[i]!.options.map((o) => o.name).join(',')] : ['', ''])
    return [p.name, price?.price ?? null, price?.compareAt ?? null, p.stockRules[0]?.sku ?? '', p.trackStock ? p.stockRules.reduce((s, r) => s + r.stock, 0) : null,
      p.description, weightText(p.weightRules[0]?.grams ?? 0), p.tags.join(', '), ...images, ...variations]
  }) }
}

function ruleTable(products: Product[], kind: 'prices' | 'stocks' | 'weights', resellerGroups: Map<number, string>): Table {
  const base = ['ID', 'Nama', 'Opsi 1', 'Opsi 2', 'Opsi 3']
  if (kind === 'prices') return { header: [...base, 'Harga', 'Harga Coret', 'Jumlah Minimal', 'Reseller', 'Harga Modal'], rows: products.flatMap((p) => [
    ...p.priceRules.map((r): Cell[] => [p.code, p.name, ...options(p.groups, r.opts), r.price, r.compareAt, r.minQty, '', r.cost]),
    ...p.resellerRules.map((r): Cell[] => [p.code, p.name, ...options(p.groups, r.opts), r.price, null, r.minQty, resellerGroups.get(r.groupId) ?? '', null]),
  ]) }
  if (kind === 'stocks') return { header: [...base, 'Stok', 'Kode Stok (SKU)'], rows: products.flatMap((p) =>
    p.stockRules.map((r): Cell[] => [p.code, p.name, ...options(p.groups, r.opts), r.stock, r.sku])) }
  return { header: [...base, 'Berat'], rows: products.flatMap((p) => p.weightRules.map((r): Cell[] => [p.code, p.name, ...options(p.groups, r.opts), weightText(r.grams)])) }
}

function customersTable(sql: SqlStorage): Table {
  const rows = sql.exec<{ first_name: string; last_name: string; phone: string; email: string; tags: string }>(
    'SELECT first_name, last_name, phone, email, tags FROM shopkit_customers ORDER BY id').toArray()
  return { header: ['Nama Depan', 'Nama Belakang', 'Telepon', 'Email', 'Tags'],
    rows: rows.map((c) => [c.first_name, c.last_name, c.phone, c.email, (JSON.parse(c.tags) as string[]).join(', ')]) }
}

/** The Pre Order column: empty for ready stock. */
const preorderCell = (preorder: OrderPreOrder | null) => (preorder ? orderReadyLabel(preorder) : '')

function ordersTable(sql: SqlStorage, filter: ExportFilter): Table {
  const timeZone = getSetting(sql, 'shopkit.timezone')
  const where = [TABS[filter.tab] ?? '1']
  const args: number[] = []
  if (filter.from) { where.push('o.created_at >= ?'); args.push(dayStart(filter.from, timeZone)) }
  if (filter.to) { where.push('o.created_at < ?'); args.push(dayStart(filter.to, timeZone) + 86_400_000) }
  if (filter.label !== null) { where.push(hasLabelSql('o.id')); args.push(filter.label) }
  if (filter.preorder) where.push(hasPreorderSql('o.id'))
  type Row = { id: number; number: string; created_at: number; payment_status: PaymentStatus; shipping_status: string; payment_method: PaymentMethod
    balance_used: number; balance_state: 'none' | 'held' | 'returned'; balance_full: number
    name: string; email: string; phone: string; address: string; region_label: string; postal_code: string; pickup: number; shipping_name: string
    subtotal: number; discount: number; shipping_cost: number | null; unique_code: number; total: number | null; refund_amount: number | null; refund_balance: number; refund_money: number; items_refund: number | null; items_refund_balance: number; items_refund_money: number
    note: string; staff_note: string; dropship_name: string | null; customer: string | null; items: string | null; qty: number | null; resi: string | null; labels: string | null
    paid_at: number | null; preorder_days: number | null; preorder_date: string | null }
  const rows = sql.exec<Row>(`SELECT o.*, c.code AS customer,
      (SELECT group_concat(i.qty || ' × ' || i.name || CASE WHEN i.variant <> '' THEN ' (' || i.variant || ')' ELSE '' END || CASE WHEN i.refund_amount IS NOT NULL THEN ' [dibatalkan toko]' ELSE '' END, '; ') FROM shopkit_order_items i WHERE i.order_id = o.id) AS items,
      (SELECT sum(i.qty) FROM shopkit_order_items i WHERE i.order_id = o.id AND i.refund_amount IS NULL) AS qty,
      (SELECT sum(i.refund_amount) FROM shopkit_order_items i WHERE i.order_id = o.id) AS items_refund,
      (SELECT coalesce(sum(i.refund_balance), 0) FROM shopkit_order_items i WHERE i.order_id = o.id) AS items_refund_balance,
      (SELECT coalesce(sum(i.refund_money), 0) FROM shopkit_order_items i WHERE i.order_id = o.id) AS items_refund_money,
      (SELECT max(i.preorder_days) FROM shopkit_order_items i WHERE i.order_id = o.id) AS preorder_days,
      (SELECT max(i.preorder_date) FROM shopkit_order_items i WHERE i.order_id = o.id) AS preorder_date,
      (SELECT group_concat(s.resi, ', ') FROM shopkit_shipments s WHERE s.order_id = o.id AND s.resi <> '') AS resi,
      (SELECT group_concat(ls.name || ': ' || st.name, '; ') FROM json_each(${orderLabelsSql('o.id')}) j JOIN shopkit_label_statuses st ON st.id = j.value
        JOIN shopkit_label_sets ls ON ls.id = st.set_id) AS labels
    FROM shopkit_orders o LEFT JOIN shopkit_customers c ON c.id = o.customer_id WHERE ${where.map((w) => `(${w})`).join(' AND ')} ORDER BY o.id DESC LIMIT 50000`, ...args).toArray()
  const time = timeFormat(timeZone)
  const includeBalance = getSetting(sql, 'shopkit.balance') === true || rows.some((o) => o.balance_used > 0)
  return {
    header: ['Nomor', 'Waktu Order', 'Status Pembayaran', 'Status Pengiriman', 'Metode', 'Nama', 'Email', 'Telepon', 'Alamat', 'Kecamatan, Kota, Provinsi',
      'Kode Pos', 'Kurir', 'Resi', 'Barang', 'Jumlah Barang', 'Pre Order', 'Subtotal', 'Diskon', 'Ongkir', 'Kode Unik', 'Total', 'Refund', 'Dropshipper', 'Catatan',
      'Catatan Staf', 'Kode Pelanggan', 'Label', ...(includeBalance ? ['Saldo Dipakai', 'Sisa Bayar', 'Refund Saldo', 'Refund Uang'] : [])],
    rows: rows.map((o) => [o.number, time.format(new Date(o.created_at)), ADMIN_PAYMENT_LABELS[o.payment_status], SHIPPING_STATUS_LABELS[o.shipping_status as keyof typeof SHIPPING_STATUS_LABELS] ?? o.shipping_status,
      DISPLAY_PAYMENT_METHOD_LABELS[effectivePaymentMethod(o.payment_method, o.balance_full)], o.name, o.email, o.phone, o.pickup ? '' : o.address, o.pickup ? 'Ambil di Toko' : o.region_label, o.pickup ? '' : o.postal_code,
      o.shipping_name, o.resi ?? '', o.items ?? '', o.qty ?? 0, preorderCell(readyOf(o.preorder_days, o.preorder_date, o.paid_at, timeZone)), o.subtotal, o.discount, o.shipping_cost, o.unique_code, o.total, o.refund_amount === null && o.items_refund === null ? null : (o.refund_amount ?? 0) + (o.items_refund ?? 0), o.dropship_name ?? '',
      o.note, o.staff_note, o.customer ?? '', o.labels ?? '',
      ...(includeBalance ? [
        o.balance_used,
        amountToPayOf(o.payment_status, o.total, o.balance_used, o.balance_state, o.shipping_status),
        o.refund_balance + o.items_refund_balance,
        (o.refund_balance > 0 || o.refund_money > 0 ? o.refund_money : (o.refund_amount ?? 0)) + o.items_refund_money,
      ] : [])]),
  }
}

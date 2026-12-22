// Export tables: orders, products in Berdu's import shapes (Produk Baru, Update Harga, Update Stok, Update Berat), and
// customers (Pelanggan import shape). The routes turn a table into CSV or XLSX (table-file.ts).
import { getSetting } from '@/features/settings/server'
import type { Product } from './contract'
import { dayStart } from './report'
import { ADMIN_PAYMENT_LABELS, SHIPPING_STATUS_LABELS, type PaymentStatus } from './order'
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from './payment'
import { hasLabelSql, orderLabelsSql } from './labels'
import { hasPreorderSql, readyOf } from './preorder'
import { orderReadyLabel } from './format'
import type { OrderPreOrder } from './order'
import { TABS } from './order-admin'
import type { Group, Opts } from './pricing'
import { getProduct } from './products'
import type { Cell, Table } from './table-file'

export type ExportKind = 'orders' | 'products' | 'prices' | 'stocks' | 'weights' | 'customers'
export const EXPORT_KINDS: Record<ExportKind, string> = {
  orders: 'Order', products: 'Produk Baru', prices: 'Update Harga', stocks: 'Update Stok', weights: 'Update Berat', customers: 'Pelanggan',
}
/** Orders: the order list's tab and period (store dates). */
export type ExportFilter = { tab: string; from: string; to: string; label: number | null; preorder?: boolean }

const timeFormat = (timeZone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' })

export function exportTable(sql: SqlStorage, kind: ExportKind, origin: string, filter: ExportFilter): Table {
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
    name: string; email: string; phone: string; address: string; region_label: string; postal_code: string; pickup: number; shipping_name: string
    subtotal: number; discount: number; shipping_cost: number | null; unique_code: number; total: number | null; refund_amount: number | null; items_refund: number | null
    note: string; staff_note: string; dropship_name: string | null; customer: string | null; items: string | null; qty: number | null; resi: string | null; labels: string | null
    paid_at: number | null; preorder_days: number | null; preorder_date: string | null }
  const rows = sql.exec<Row>(`SELECT o.*, c.code AS customer,
      (SELECT group_concat(i.qty || ' × ' || i.name || CASE WHEN i.variant <> '' THEN ' (' || i.variant || ')' ELSE '' END || CASE WHEN i.refund_amount IS NOT NULL THEN ' [dibatalkan toko]' ELSE '' END, '; ') FROM shopkit_order_items i WHERE i.order_id = o.id) AS items,
      (SELECT sum(i.qty) FROM shopkit_order_items i WHERE i.order_id = o.id AND i.refund_amount IS NULL) AS qty,
      (SELECT sum(i.refund_amount) FROM shopkit_order_items i WHERE i.order_id = o.id) AS items_refund,
      (SELECT max(i.preorder_days) FROM shopkit_order_items i WHERE i.order_id = o.id) AS preorder_days,
      (SELECT max(i.preorder_date) FROM shopkit_order_items i WHERE i.order_id = o.id) AS preorder_date,
      (SELECT group_concat(s.resi, ', ') FROM shopkit_shipments s WHERE s.order_id = o.id AND s.resi <> '') AS resi,
      (SELECT group_concat(ls.name || ': ' || st.name, '; ') FROM json_each(${orderLabelsSql('o.id')}) j JOIN shopkit_label_statuses st ON st.id = j.value
        JOIN shopkit_label_sets ls ON ls.id = st.set_id) AS labels
    FROM shopkit_orders o LEFT JOIN shopkit_customers c ON c.id = o.customer_id WHERE ${where.map((w) => `(${w})`).join(' AND ')} ORDER BY o.id DESC LIMIT 50000`, ...args).toArray()
  const time = timeFormat(timeZone)
  return {
    header: ['Nomor', 'Waktu Order', 'Status Pembayaran', 'Status Pengiriman', 'Metode', 'Nama', 'Email', 'Telepon', 'Alamat', 'Kecamatan, Kota, Provinsi',
      'Kode Pos', 'Kurir', 'Resi', 'Barang', 'Jumlah Barang', 'Pre Order', 'Subtotal', 'Diskon', 'Ongkir', 'Kode Unik', 'Total', 'Refund', 'Dropshipper', 'Catatan',
      'Catatan Staf', 'Kode Pelanggan', 'Label'],
    rows: rows.map((o) => [o.number, time.format(new Date(o.created_at)), ADMIN_PAYMENT_LABELS[o.payment_status], SHIPPING_STATUS_LABELS[o.shipping_status as keyof typeof SHIPPING_STATUS_LABELS] ?? o.shipping_status,
      PAYMENT_METHOD_LABELS[o.payment_method], o.name, o.email, o.phone, o.pickup ? '' : o.address, o.pickup ? 'Ambil di Toko' : o.region_label, o.pickup ? '' : o.postal_code,
      o.shipping_name, o.resi ?? '', o.items ?? '', o.qty ?? 0, preorderCell(readyOf(o.preorder_days, o.preorder_date, o.paid_at, timeZone)), o.subtotal, o.discount, o.shipping_cost, o.unique_code, o.total, o.refund_amount === null && o.items_refund === null ? null : (o.refund_amount ?? 0) + (o.items_refund ?? 0), o.dropship_name ?? '',
      o.note, o.staff_note, o.customer ?? '', o.labels ?? '']),
  }
}

// Checkout input, the order a buyer sees, and order status labels. Pure: shared by the checkout island, the routes,
// and the Durable Object.
import { isAddress } from '@/features/mail/contract'
import { COUPON_INPUT_MAX, parseAffiliateClicks, type AffiliateClick, type OrderAffiliateView } from './affiliate-contract'
import type { OrderReview } from './review'
import type { CartInputLine, PricedCart, PricedLine } from './cart-pricing'
import type { DiscountResult, DiscountType } from './discounts'
import { parseCartLines } from './cart-pricing'
import type { FieldErrors, PreOrder } from './contract'
import { isCheckoutPayment, isPaymentMethod, type DisplayPaymentMethod, type PaymentMethod, type UniqueCodeMode } from './payment'
import type { ShippingOption } from './shipping'
import type { TrackingLink } from './tracking-link'
import type { OrderLabel } from './label'
import type { TrackingMode } from './tracking'

export type PaymentStatus = 'unpaid' | 'confirmable' | 'processing' | 'cod' | 'failed' | 'paid' | 'rejected' | 'cancelled' | 'expired'
  | 'refund_requested' | 'refunded' | 'refund_rejected' | 'awaiting_shipping_cost'
export type ShippingStatus = 'unshipped' | 'packed' | 'partial' | 'shipped' | 'delivered' | 'none' | 'return_sent' | 'return_received'

/** Payment statuses whose orders are paid and not refunded or requesting a refund (Terbayar and Refund Ditolak). */
export const PAID_ACTIVE_STATUSES: readonly PaymentStatus[] = ['paid', 'refund_rejected']
export const PAID_ACTIVE_SQL = `('paid', 'refund_rejected')`
export const isPaidActive = (status: string): boolean => (PAID_ACTIVE_STATUSES as readonly string[]).includes(status)

/** Payment statuses whose orders may be packed and sent (Terbayar, Refund Ditolak, and Bayar di Tempat). */
export const SHIPPABLE_PAYMENT_STATUSES: readonly PaymentStatus[] = [...PAID_ACTIVE_STATUSES, 'cod']
export const SHIPPABLE_PAYMENT_SQL = `('paid', 'refund_rejected', 'cod')`
export const canSendPayment = (status: string): boolean => (SHIPPABLE_PAYMENT_STATUSES as readonly string[]).includes(status)

/** Labels exactly as Berdu shows them to buyers. */
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Belum Dibayar', confirmable: 'Bisa Dikonfirmasi', processing: 'Sedang Diproses', cod: 'Bayar di Tempat', failed: 'Gagal', paid: 'Terbayar',
  rejected: 'Ditolak', cancelled: 'Dibatalkan', expired: 'Expired', refund_requested: 'Minta Refund', refunded: 'Telah direfund', refund_rejected: 'Refund Ditolak',
  awaiting_shipping_cost: 'Menunggu Ongkir',
}
export const SHIPPING_STATUS_LABELS: Record<ShippingStatus, string> = {
  unshipped: 'Belum Dikirim', packed: 'Sudah Dipacking', partial: 'Terkirim Sebagian', shipped: 'Semua Terkirim', delivered: 'Semua Sampai',
  none: 'Tidak Perlu', return_sent: 'Retur Dikirim', return_received: 'Retur Diterima',
}
/** Staff see a buyer's refund request as "Ingin Refund" (Berdu's admin). */
export const ADMIN_PAYMENT_LABELS: Record<PaymentStatus, string> = { ...PAYMENT_STATUS_LABELS, refund_requested: 'Ingin Refund' }

/** Order list tabs (Berdu's), as `?tab=`. Their conditions live in order-admin.ts. */
export const ORDER_TABS = [
  { value: '', label: 'Semua' }, { value: 'active', label: 'Aktif' }, { value: 'unshipped', label: 'Belum Dikirim' }, { value: 'packed', label: 'Sudah Dipacking' },
  { value: 'shipped', label: 'Terkirim' }, { value: 'unpaid', label: 'Belum Dibayar' }, { value: 'paid', label: 'Terbayar' }, { value: 'refunded', label: 'Telah direfund' },
  { value: 'succeeded', label: 'Berhasil' }, { value: 'failed', label: 'Gagal' }, { value: 'done', label: 'Selesai' },
] as const

/** A row of the staff order list. */
export type OrderSummary = {
  id: number; number: string; name: string; email: string; phone: string; total: number | null; payment_status: PaymentStatus; shipping_status: ShippingStatus
  payment_method: DisplayPaymentMethod; shipping_cost: number | null; item_count: number; created_at: number
  balance_used?: number; balance_state?: 'none' | 'held' | 'returned'; balance_full?: number
  /** Label status ids, one per set (Order Custom Labels); none where a set has no default and nobody chose. */
  labels: number[]
  /** Some item is pre-order. */
  preorder: boolean
}

export type OrderEvent = { type: string; detail: string; actor: string | null; at: number }
export type ShipmentView = { id: number; courier: string; resi: string; track: TrackingLink | null; items: { position: number; qty: number }[]; actor: string | null; at: number }
export type AdminOrderItem = {
  /** The item's place in the order; shipments name items by it. */
  position: number; shipped: number
  productCode: string | null; name: string; variant: string; sku: string; image: string | null; qty: number; price: number; compareAt: number | null
  cost: number | null; grams: number; subtotal: number
  /** The bundle the item was bought in. */
  bundle: string | null
  /** Pre Order estimate the item was sold with; null for ready stock. */
  preorder: PreOrder | null
  /** Paid from a PO List. */
  po: boolean
  /** Given back while the rest of the order stands: the store did not make it. It is not shipped. */
  refund: { amount: number; note: string; balance?: number; money?: number } | null
}
/**
 * A pre-order's expected ready date (YYYY-MM-DD, store time zone): the latest of its items' dates and of payment +
 * days. Null until paid when an item counts days; `days` is then the longest processing time.
 */
export type OrderPreOrder = { ready: string | null; days: number | null }
/** The staff order detail. */
export type AdminOrder = {
  /** The PO List period it was made from: its goods are not the shop's stock. */
  po: { code: string; name: string } | null
  number: string; invoiceUrl: string; createdAt: number; expiresAt: number | null; paidAt: number | null
  paymentStatus: PaymentStatus; shippingStatus: ShippingStatus; stockStatus: 'reduced' | 'not_reduced'; paymentMethod: DisplayPaymentMethod
  balanceUsed?: number; balanceState?: 'none' | 'held' | 'returned'; balanceFull?: boolean; amountDue?: number | null
  buyer: { name: string; email: string; phone: string; newsletter: boolean }
  customer: { code: string; name: string; type: 'login' | 'guest' | 'manual' } | null
  dropshipper: { name: string; phone: string } | null
  address: { district: string; line: string; region: string; postalCode: string } | null
  shipping: { name: string; estimate: string; cost: number | null; grams: number; pickup: boolean }
  note: string; staffNote: string; refundReason: string | null
  /** Refund Order (`amount`) or Tolak Refund (`amount` null), with staff's reason. */
  refund: { amount: number | null; note: string; balance?: number; money?: number } | null
  items: AdminOrderItem[]; subtotal: number; discount: number; discounts: OrderDiscount[]; uniqueCode: number; total: number | null
  /** Laba: (harga − modal) × qty over items with a modal price, minus the discount. */
  profit: { total: number; missingCost: number }
  payments: (PaymentReportView & { at: number })[]
  shipments: ShipmentView[]
  return: ReturnView | null
  labels: OrderLabel[]
  /** Null without digital items; otherwise when the Produk Digital email was last sent (null: not yet, until paid). */
  digital: { sentAt: number | null } | null
  /** Null without pre-order items. */
  preorder: OrderPreOrder | null
  /** Present only when the order belongs to an affiliate AND staff have `affiliate.view` (stripped by `orderFor` otherwise). */
  affiliate?: OrderAffiliateView
  events: OrderEvent[]
  printed: Record<PrintKind, boolean>
}

/** Edit Order (while unpaid and not sent): the whole form. Items keep their place (`position`) or name a product. */
export type OrderEditItem = { position: number; qty: number; price: number } | { code: string; combo: number[]; qty: number; price: number | null }
export type OrderEdit = {
  items: OrderEditItem[]
  name: string; phone: string; email: string
  pickup: boolean; district: string; address: string; postalCode: string
  shippingName: string; shippingCost: number | null; shippingEstimate: string
  dropshipper: { name: string; phone: string } | null
}

const QTY_MAX = 100_000
const PRICE_MAX = 10_000_000_000

/** Null for a wrong shape (400); `errors` by field for bad values (422). */
export function parseOrderEdit(value: unknown, opts?: { allowLooseEmail?: boolean }): { value: OrderEdit } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.items) || v.items.length > 100 || typeof v.pickup !== 'boolean') return null
  for (const key of ['name', 'phone', 'email', 'district', 'address', 'postalCode', 'shippingName', 'shippingEstimate']) if (typeof v[key] !== 'string') return null
  const errors: Record<string, string> = {}
  const items: OrderEditItem[] = []
  for (const raw of v.items as unknown[]) {
    const item = (raw ?? {}) as Record<string, unknown>
    const qty = item.qty, price = item.price
    if (!Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > QTY_MAX) { errors.items = 'Jumlah barang harus 1 atau lebih.'; continue }
    const priceOk = (p: unknown) => Number.isInteger(p) && (p as number) >= 0 && (p as number) <= PRICE_MAX
    if (typeof item.position === 'number') {
      if (!Number.isInteger(item.position) || !priceOk(price)) return null
      items.push({ position: item.position, qty: qty as number, price: price as number })
    } else if (typeof item.code === 'string' && Array.isArray(item.combo) && item.combo.every((n) => Number.isInteger(n))) {
      if (price !== null && !priceOk(price)) return null
      items.push({ code: item.code, combo: item.combo as number[], qty: qty as number, price: price as number | null })
    } else return null
  }
  if (!errors.items && !items.length) errors.items = 'Order harus berisi paling sedikit satu barang.'
  const s = (key: string) => (v[key] as string).trim()
  if (!s('name') || s('name').length > BUYER_LIMITS.name) errors.name = 'Isi nama pembeli.'
  if (!validPhone(s('phone'))) errors.phone = 'Isi nomor telepon yang benar.'
  const emailOk = opts?.allowLooseEmail ? looseEmail : isAddress
  if (s('email').length > BUYER_LIMITS.email || (s('email') && !emailOk(s('email')))) errors.email = 'Isi email yang benar.'
  if (!v.pickup) {
    if (!/^\d{2}\.\d{2}\.\d{2}$/.test(s('district'))) errors.district = 'Pilih kecamatan.'
    if (!s('address') || s('address').length > BUYER_LIMITS.address) errors.address = 'Isi alamat.'
    if (s('postalCode') && !/^\d{5}$/.test(s('postalCode'))) errors.postalCode = 'Kode pos 5 angka.'
    if (!s('shippingName') || s('shippingName').length > SHIPMENT_LIMITS.courier) errors.shippingName = 'Isi nama kurir.'
  }
  const cost = v.shippingCost
  if (cost !== null && (!Number.isInteger(cost) || (cost as number) < 0 || (cost as number) > 100_000_000)) errors.shippingCost = 'Isi ongkos kirim yang benar.'
  let dropshipper: OrderEdit['dropshipper'] = null
  if (v.dropshipper !== null && v.dropshipper !== undefined) {
    const d = v.dropshipper as Record<string, unknown>
    if (typeof d.name !== 'string' || typeof d.phone !== 'string') return null
    if (!d.name.trim() || d.name.trim().length > BUYER_LIMITS.name || !validPhone(d.phone.trim())) errors.dropshipper = 'Isi nama dan telepon dropshipper.'
    dropshipper = { name: d.name.trim(), phone: d.phone.trim() }
  }
  if (Object.keys(errors).length) return { errors }
  return { value: {
    items, name: s('name'), phone: s('phone'), email: s('email').toLowerCase(), pickup: v.pickup as boolean,
    district: v.pickup ? '' : s('district'), address: v.pickup ? '' : s('address'), postalCode: v.pickup ? '' : s('postalCode'),
    shippingName: v.pickup ? 'Ambil di Toko' : s('shippingName'), shippingCost: v.pickup ? 0 : cost as number | null, shippingEstimate: s('shippingEstimate').slice(0, 60), dropshipper,
  } }
}

/** Print documents (Berdu's): Invoice, Packing Slip, Thermal Invoice. */
export type PrintKind = 'invoice' | 'slip' | 'thermal'
export const PRINT_LABELS: Record<PrintKind, string> = { invoice: 'Invoice', slip: 'Packing Slip', thermal: 'Thermal Invoice' }
export const isPrintKind = (value: unknown): value is PrintKind => value === 'invoice' || value === 'slip' || value === 'thermal'
/** Orders per print page or mark request. */
export const PRINT_MAX = 100

export const STAFF_NOTE_MAX = 2000

/** Payment actions on the order detail (Berdu's): what the route accepts. */
export type PaymentAction =
  | { action: 'paid' } | { action: 'reject_report' } | { action: 'expire' } | { action: 'reject'; reason: string }
  | { action: 'method'; method: PaymentMethod } | { action: 'total'; total: number } | { action: 'shipping_cost'; cost: number }
  | { action: 'refund'; mode: RefundMode; amount: number | null; reason: string } | { action: 'reject_refund'; reason: string } | { action: 'cancel_refund' }
  | { action: 'refund_item'; position: number; amount: number; reason: string } | { action: 'cancel_refund_item'; position: number }

/** Refund Order's Nilai: Total, Total Dikurangi Ongkir, or Nilai Khusus (`amount`). */
export type RefundMode = 'total' | 'minus_shipping' | 'custom'
export const REFUND_MODE_LABELS: Record<RefundMode, string> = { total: 'Total', minus_shipping: 'Total Dikurangi Ongkir', custom: 'Nilai Khusus' }

export const REJECT_REASON_MAX = 500

/** Shipping actions on the order detail and the Kirim Barang page. `items: null` is Kirim Semua (what is left). */
export type ShippingAction =
  | { action: 'pack' } | { action: 'delivered' } | { action: 'cancel_shipment' }
  | { action: 'ship'; courier: string; resi: string; items: { position: number; qty: number }[] | null }
  | { action: 'resi'; shipmentId: number; courier: string; resi: string }
  | { action: 'return'; courier: string; resi: string; note: string; items: { position: number; qty: number }[] | null }
  | { action: 'return_received'; restock: boolean }

/** Retur Barang (`items` by position), and when it came back. */
export type ReturnView = {
  courier: string; resi: string; track: TrackingLink | null; note: string; items: { position: number; qty: number }[]; actor: string | null; at: number
  receivedAt: number | null; restocked: boolean
}

export const SHIPMENT_LIMITS = { courier: 60, resi: 60, note: 500 } as const

export function parseShippingAction(value: unknown): { value: ShippingAction } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const labels = (): { courier: string; resi: string } | FieldErrors | null => {
    if (typeof v.courier !== 'string' || typeof v.resi !== 'string') return null
    const courier = v.courier.trim(), resi = v.resi.trim()
    const errors: Record<string, string> = {}
    if (!courier || courier.length > SHIPMENT_LIMITS.courier) errors.courier = 'Isi nama kurir.'
    if (resi.length > SHIPMENT_LIMITS.resi) errors.resi = `Nomor resi paling banyak ${SHIPMENT_LIMITS.resi} karakter.`
    return Object.keys(errors).length ? { errors } : { courier, resi }
  }
  // `null` is "all"; `errors` when none is picked; undefined for a wrong shape.
  const pickedItems = (empty: string): { position: number; qty: number }[] | null | FieldErrors | undefined => {
    if (v.items === null) return null
    if (!Array.isArray(v.items) || v.items.length > 100) return undefined
    const items: { position: number; qty: number }[] = []
    for (const item of v.items as unknown[]) {
      const { position, qty } = (item ?? {}) as Record<string, unknown>
      if (!Number.isInteger(position) || !Number.isInteger(qty) || (position as number) < 0) return undefined
      if ((qty as number) > 0) items.push({ position: position as number, qty: qty as number })
    }
    return items.length ? items : { errors: { items: empty } }
  }
  switch (v.action) {
    case 'pack': case 'delivered': case 'cancel_shipment': return { value: { action: v.action } }
    case 'ship': case 'return': {
      const items = pickedItems(v.action === 'ship' ? 'Pilih barang yang dikirim.' : 'Pilih barang yang diretur.')
      if (items === undefined) return null
      if (items && 'errors' in items) return items
      const parsed = labels()
      if (!parsed || 'errors' in parsed) return parsed
      if (v.action === 'ship') return { value: { action: 'ship', ...parsed, items } }
      if (typeof v.note !== 'string') return null
      const note = v.note.trim()
      if (note.length > SHIPMENT_LIMITS.note) return { errors: { note: `Catatan paling banyak ${SHIPMENT_LIMITS.note} karakter.` } }
      return { value: { action: 'return', ...parsed, note, items } }
    }
    case 'return_received': return typeof v.restock === 'boolean' ? { value: { action: 'return_received', restock: v.restock } } : null
    case 'resi': {
      if (!Number.isInteger(v.shipmentId)) return null
      const parsed = labels()
      if (!parsed || 'errors' in parsed) return parsed
      return { value: { action: 'resi', shipmentId: v.shipmentId as number, ...parsed } }
    }
    default: return null
  }
}

/** Null for an unknown action or a wrong shape (400); `errors` for a bad value (422). */
export function parsePaymentAction(value: unknown): { value: PaymentAction } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  switch (v.action) {
    case 'paid': case 'reject_report': case 'expire': return { value: { action: v.action } }
    case 'reject': {
      if (typeof v.reason !== 'string') return null
      const reason = v.reason.trim()
      return reason.length < 3 || reason.length > REJECT_REASON_MAX ? { errors: { reason: `Tulis alasan penolakan (3 sampai ${REJECT_REASON_MAX} karakter).` } } : { value: { action: 'reject', reason } }
    }
    case 'method': return isPaymentMethod(v.method) ? { value: { action: 'method', method: v.method } } : null
    case 'total': return !Number.isInteger(v.total) ? { errors: { total: 'Isi total yang benar.' } }
      : (v.total as number) < 0 || (v.total as number) > 10_000_000_000 ? { errors: { total: 'Isi total yang benar.' } } : { value: { action: 'total', total: v.total as number } }
    case 'shipping_cost': return !Number.isInteger(v.cost) || (v.cost as number) < 0 || (v.cost as number) > 100_000_000
      ? { errors: { cost: 'Isi ongkos kirim yang benar.' } } : { value: { action: 'shipping_cost', cost: v.cost as number } }
    case 'refund': {
      const mode = v.mode as RefundMode
      if (!(mode in REFUND_MODE_LABELS) || typeof v.reason !== 'string') return null
      const errors: Record<string, string> = {}
      const reason = v.reason.trim()
      if (reason.length < 3 || reason.length > REJECT_REASON_MAX) errors.reason = `Tulis alasan refund (3 sampai ${REJECT_REASON_MAX} karakter).`
      const amount = mode === 'custom' ? v.amount : null
      if (mode === 'custom' && (!Number.isInteger(amount) || (amount as number) < 1 || (amount as number) > 10_000_000_000)) errors.amount = 'Isi nilai refund.'
      return Object.keys(errors).length ? { errors } : { value: { action: 'refund', mode, amount: amount as number | null, reason } }
    }
    case 'reject_refund': {
      if (typeof v.reason !== 'string') return null
      const reason = v.reason.trim()
      return reason.length < 3 || reason.length > REJECT_REASON_MAX ? { errors: { reason: `Tulis alasan penolakan (3 sampai ${REJECT_REASON_MAX} karakter).` } } : { value: { action: 'reject_refund', reason } }
    }
    case 'cancel_refund': return { value: { action: 'cancel_refund' } }
    case 'refund_item': {
      if (!Number.isInteger(v.position) || typeof v.reason !== 'string') return null
      const errors: Record<string, string> = {}
      const reason = v.reason.trim()
      if (reason.length < 3 || reason.length > REJECT_REASON_MAX) errors.reason = `Tulis alasan refund (3 sampai ${REJECT_REASON_MAX} karakter).`
      if (!Number.isInteger(v.amount) || (v.amount as number) < 0 || (v.amount as number) > 10_000_000_000) errors.amount = 'Isi nilai refund.'
      return Object.keys(errors).length ? { errors } : { value: { action: 'refund_item', position: v.position as number, amount: v.amount as number, reason } }
    }
    case 'cancel_refund_item': return Number.isInteger(v.position) ? { value: { action: 'cancel_refund_item', position: v.position as number } } : null
    default: return null
  }
}

/** What the buyer paid for one product, after its share of the discounts on products. */
export const itemPaid = (order: Pick<AdminOrder, 'subtotal' | 'discount' | 'discounts'>, item: Pick<AdminOrderItem, 'subtotal'>) => {
  const off = order.discount - order.discounts.filter((d) => d.shipping).reduce((sum, d) => sum + d.amount, 0)
  return order.subtotal > 0 ? Math.round(item.subtotal * (order.subtotal - off) / order.subtotal) : 0
}
/** Riwayat lines, by event type. */
export const ORDER_EVENT_LABELS: Record<string, string> = {
  created: 'Pesanan dibuat', payment_reported: 'Pembeli mengirim konfirmasi pembayaran', cancelled: 'Pesanan dibatalkan',
  refund_requested: 'Pembeli meminta refund', note: 'Catatan staf diubah', label: 'Label diubah', paid: 'Pembayaran diterima', report_rejected: 'Konfirmasi pembayaran ditolak (Belum Dibayar)',
  rejected: 'Order ditolak', expired: 'Ditandai expired', method: 'Metode pembayaran diubah', total: 'Total diubah', shipping_cost: 'Ongkos kirim diisi',
  packed: 'Telah dipacking', shipped: 'Barang dikirim', resi: 'Nomor resi diubah', shipment_cancelled: 'Pengiriman dibatalkan', delivered: 'Ditandai sampai',
  stock_reduced: 'Stok dikurangi', stock_restored: 'Stok dikembalikan', edited: 'Order diedit',
  return_sent: 'Retur dikirim', return_received: 'Retur diterima',
  refunded: 'Order direfund', refund_rejected: 'Permintaan refund ditolak', refund_cancelled: 'Refund dibatalkan', item_refunded: 'Produk dibatalkan toko dan direfund', item_refund_cancelled: 'Refund produk dibatalkan', digital_sent: 'Produk digital dikirim',
  online_failed: 'Halaman pembayaran online gagal dibuka', online_mismatch: 'Pembayaran online tidak sesuai total', online_late: 'Dibayar online setelah order dibatalkan',
  online_extra: 'Pembayaran online diterima lagi: kembalikan ke pembeli',
  online_unchecked: 'Status pembayaran online belum bisa dicek ke Duitku: cek di dashboard Duitku',
  online_oversold: 'Dibayar online setelah expired: stok jadi minus',
  balance_returned: 'Saldo dikembalikan',
  balance_reclaimed: 'Saldo dipakai ulang',
}

/** Buyers say "Menunggu Konfirmasi" for a reported transfer (Berdu's invoice page). */
export const BUYER_PAYMENT_LABELS: Partial<Record<PaymentStatus, string>> = { confirmable: 'Menunggu Konfirmasi' }

export type Buyer = {
  email: string; name: string; phone: string
  district: string; address: string; postalCode: string
  dropshipper: { name: string; phone: string } | null
  note: string; newsletter: boolean
}

/** `shipping`: `courier:<id>` or `pickup`. `expectedTotal`: subtotal minus discounts plus shipping the buyer saw, before kode unik. */
export type CheckoutInput = Buyer & { lines: CartInputLine[]; shipping: string; payment: DisplayPaymentMethod; expectedTotal: number; coupon: string
  /** Whether the buyer ticked "Gunakan saldo" for a partial balance payment. */
  useBalance?: boolean
  /** Exact balance the buyer saw at checkout (required when using balance). */
  seenBalance?: number
  /** Optional idempotency key so a retried checkout never creates a second order or takes balance twice. */
  checkoutKey?: string
  /** The browser's Checkout Tertinggal token: ordering removes that record. */
  abandoned?: string
  /** Paying from this PO List period instead of the cart. */
  po?: string
  /** Untrusted recent affiliate link clicks from the browser (at most 3, silently sanitized). */
  affiliateClicks?: AffiliateClick[] }
/** The checkout's choices so far, for the preview's discounts. */
export type CheckoutChoice = { shipping: string | null; payment: DisplayPaymentMethod | null; coupon: string; email: string; po?: string; useBalance?: boolean }

export type CheckoutBalancePreview = {
  available: number
  allowPartial: boolean
  canUseFull: boolean
  applied: number
  due: number | null
  error: string | null
}

export type CheckoutPreview = {
  cart: PricedCart
  /** False while the store cannot send this cart to anyone: no region data, or no courier and no Ambil di Toko. */
  delivers: boolean
  /** The store emails this order's invoice (and its files, when all are digital). */
  emailed: boolean
  /** Empty without a valid kecamatan. */
  options: ShippingOption[]
  payments: { transfer: boolean; online: boolean; cod: boolean; codNote: string; uniqueCode: UniqueCodeMode }
  /** Present only while Saldo Pelanggan is on and caller is a real signed-in customer session. */
  balance: CheckoutBalancePreview | null
  /** For the chosen shipping and payment; `gifts` are the free products, priced 0. */
  discounts: DiscountResult
  gifts: PricedLine[]
  /** Coupons this cart meets, to pick from. */
  coupons: { code: string; name: string; type: DiscountType }[]
}
/** A discount an order kept, as shown on the invoice and the order detail. */
export type OrderDiscount = { name: string; code: string; amount: number; shipping: boolean }

export type OrderCreated = { number: string; secret: string; url: string }

export type StoreInvoiceItem = { name: string; variant: string; bundle: string | null; image: string | null; slug: string | null; qty: number; price: number; subtotal: number; preorder: PreOrder | null; refund: number | null }
export type StoreInvoice = {
  number: string; createdAt: number; expiresAt: number | null
  /** The store emails invoices; without that this page's address is all the buyer has. */
  emailed: boolean
  paymentStatus: PaymentStatus; shippingStatus: ShippingStatus
  email: string; name: string; phone: string; address: string; regionLabel: string; postalCode: string
  dropshipper: { name: string; phone: string } | null; note: string
  shippingName: string; shippingEstimate: string; pickup: boolean
  paymentMethod: DisplayPaymentMethod
  balanceUsed?: number; balanceState?: 'none' | 'held' | 'returned'; balanceFull?: boolean; amountDue?: number | null
  items: StoreInvoiceItem[]
  /** Null without pre-order items. */
  preorder: OrderPreOrder | null
  subtotal: number; discount: number; discounts: OrderDiscount[]; shippingCost: number | null; uniqueCode: number; total: number | null; grams: number
  accounts: { id: number; bank: string; name: string; number: string }[]; instructions: string; codNote: string
  /** The buyer's latest payment report. */
  payment: PaymentReportView | null
  refundReason: string | null
  /** The value refunded, once Telah direfund. */
  refunded: number | null
  refundedBalance?: number
  refundedMoney?: number
  shipments: { courier: string; resi: string; at: number; track: TrackingLink | null }[]
  /** What the buyer may do now. */
  can: { pay: boolean; report: boolean; cancel: boolean; refund: boolean }
  /**
   * The order's digital products: null without any. Until it is paid only `ready: false`; then each product's
   * downloads (`url` is this site's download path or the link) and note. `emailed`: the store emails them too.
   */
  digital: { ready: boolean; emailed: boolean; products: { name: string; note: string; files: { kind: 'file' | 'link'; name: string; url: string; size: number | null }[] }[] } | null
  /** Beri Ulasan: the products the buyer reviewed or may review now. */
  reviews: OrderReview[]
  /** The store's tracking mode while this order may still count as a purchase; null otherwise (tracking.ts). */
  count: TrackingMode | null
}

export type PaymentReport = { transferDate: string; accountId: number; fromBank: string; fromName: string; amount: number }
export type PaymentReportView = { transferDate: string; toBank: string; toName: string; toNumber: string; fromBank: string; fromName: string; amount: number; proof: string | null; status: 'pending' | 'accepted' | 'rejected' }

/** Checks a Konfirmasi Pembayaran form (multipart text fields). The account is checked against the store's. */
export function parsePaymentReport(fields: Record<string, unknown>, now = Date.now()): { value: PaymentReport } | FieldErrors {
  const errors: Record<string, string> = {}
  const transferDate = text(fields.transferDate)
  const day = /^\d{4}-\d{2}-\d{2}$/.test(transferDate) ? Date.parse(`${transferDate}T00:00:00Z`) : NaN
  // A day ahead of UTC covers every Indonesian time zone.
  if (!Number.isFinite(day) || day > now + 86_400_000 || day < now - 366 * 86_400_000) errors.transferDate = 'Isi tanggal transfer yang benar.'
  const accountId = Number(text(fields.accountId))
  if (!Number.isInteger(accountId) || accountId < 1) errors.accountId = 'Pilih rekening tujuan.'
  const fromBank = text(fields.fromBank)
  if (!fromBank || fromBank.length > 40) errors.fromBank = 'Isi bank asal.'
  const fromName = text(fields.fromName)
  if (!fromName || fromName.length > 80) errors.fromName = 'Isi nama pemilik rekening.'
  const amount = Number(text(fields.amount).replace(/[.\s]/g, ''))
  if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000_000) errors.amount = 'Isi jumlah yang ditransfer.'
  if (Object.keys(errors).length) return { errors }
  return { value: { transferDate, accountId, fromBank, fromName, amount } }
}

export const REFUND_REASON_MAX = 500

export const BUYER_LIMITS = { email: 120, name: 80, phone: 20, address: 300, note: 300 } as const
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
export const looseEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
export const validPhone = (phone: string) => /^\+?[\d\s-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 9 && phone.replace(/\D/g, '').length <= 15

/** Checks the form's shape. The kecamatan, postal code, courier, and method are checked against the store's data. */
export function parseCheckout(value: unknown, opts?: { allowLooseEmail?: boolean }): { value: CheckoutInput } | FieldErrors | null {
  if (!isRecord(value)) return null
  const lines = parseCartLines(value)
  if (!lines || !Number.isInteger(value.expectedTotal)) return null
  const L = BUYER_LIMITS
  const errors: Record<string, string> = {}
  const email = text(value.email).toLowerCase()
  const emailOk = opts?.allowLooseEmail ? looseEmail : isAddress
  if (!emailOk(email) || email.length > L.email) errors.email = 'Isi email yang benar.'
  const name = text(value.name)
  if (!name || name.length > L.name) errors.name = 'Isi nama penerima.'
  const phone = text(value.phone)
  if (!validPhone(phone)) errors.phone = 'Isi nomor telepon/WhatsApp yang benar.'
  // An all-digital order (`shipping: 'digital'`) has nowhere to go: no address is asked or kept.
  const digital = value.shipping === 'digital'
  const district = digital ? '' : text(value.district)
  if (!digital && !/^\d{2}\.\d{2}\.\d{2}$/.test(district)) errors.district = 'Pilih kecamatan dari daftar.'
  const address = digital ? '' : text(value.address)
  if (!digital && (address.length < 5 || address.length > L.address)) errors.address = 'Isi alamat lengkap (nama jalan, nomor rumah, RT/RW).'
  const postalCode = digital ? '' : text(value.postalCode)
  if (postalCode && !/^\d{5}$/.test(postalCode)) errors.postalCode = 'Pilih kode pos dari daftar.'
  const note = text(value.note)
  if (note.length > L.note) errors.note = `Catatan maks. ${L.note} karakter.`
  let dropshipper: Buyer['dropshipper'] = null
  if (!digital && isRecord(value.dropshipper)) {
    dropshipper = { name: text(value.dropshipper.name), phone: text(value.dropshipper.phone) }
    if (!dropshipper.name || dropshipper.name.length > L.name || !validPhone(dropshipper.phone)) errors.dropshipper = 'Isi nama dan nomor telepon dropshipper.'
  }
  const shipping = text(value.shipping)
  if (!/^(courier:\d+|pickup|digital)$/.test(shipping)) errors.shipping = 'Pilih metode pengiriman.'
  const payment = isCheckoutPayment(value.payment) ? value.payment : null
  if (!payment) errors.payment = 'Pilih metode pembayaran.'
  const coupon = text(value.coupon).slice(0, COUPON_INPUT_MAX)
  const affiliateClicks = parseAffiliateClicks(value.affiliateClicks)
  const useBalance = value.useBalance === true
  const seenBalance = typeof value.seenBalance === 'number' && Number.isInteger(value.seenBalance) && value.seenBalance >= 0 ? value.seenBalance : undefined
  const checkoutKey = typeof value.checkoutKey === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value.checkoutKey) ? value.checkoutKey : undefined
  if (Object.keys(errors).length) return { errors }
  return { value: { email, name, phone, district, address, postalCode, dropshipper, note, newsletter: value.newsletter === true, lines, shipping, payment: payment!, expectedTotal: value.expectedTotal as number, coupon,
    ...(affiliateClicks.length ? { affiliateClicks } : {}),
    ...(useBalance ? { useBalance: true } : {}),
    ...(seenBalance !== undefined ? { seenBalance } : {}),
    ...(checkoutKey !== undefined ? { checkoutKey } : {}),
    abandoned: typeof value.abandoned === 'string' && /^[0-9a-f]{32}$/.test(value.abandoned) ? value.abandoned : undefined,
    po: typeof value.po === 'string' ? value.po.slice(0, 20) : undefined } }
}

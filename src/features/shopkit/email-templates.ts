// Template Email (pure): the emails the store sends, Berdu's list, with default texts. A template saved by staff
// replaces its default; deleting it brings the default back. Bodies are plain text with `{{ variables }}`.
import type { FieldErrors } from './contract'

export type EmailKey =
  | 'customer_welcome' | 'customer_reset' | 'customer_reseller_approved' | 'customer_reseller_rejected'
  | 'order_invoice' | 'order_paid' | 'order_shipped' | 'order_rejected' | 'order_refunded' | 'order_refund_rejected' | 'order_expiring' | 'order_unpaid' | 'order_digital' | 'cart_abandoned'
  | 'po_locked' | 'po_payment' | 'po_reminder' | 'po_cancelled'
  | 'points_expiring' | 'redemption_approved' | 'redemption_rejected' | 'redemption_done'
  | 'balance_added' | 'balance_expiring'
  | 'affiliate_approved' | 'affiliate_rejected' | 'affiliate_paid'
  | 'staff_new_order' | 'staff_payment_report' | 'staff_online_paid' | 'staff_reseller_application' | 'staff_redemption_new' | 'staff_affiliate_application'
export type EmailGroup = 'Pelanggan' | 'Order' | 'PO List' | 'Poin' | 'Saldo' | 'Afiliasi' | 'Staf'
/** `customer` templates get customer variables (and `reset_password_link`), `cart` ones a Checkout Tertinggal's, `po` ones a partner's list, `points` ones points/rewards, `balance` ones customer balance, `affiliate` ones affiliates; the others an order's. */
export type EmailDefinition = {
  key: EmailKey; group: EmailGroup; label: string; description: string; to: 'buyer' | 'staff'; vars: 'order' | 'customer' | 'cart' | 'po' | 'points' | 'balance' | 'affiliate'
  subject: string; body: string
  /** Sent even when turned off: Reset Password is how a buyer gets back in. */
  required?: boolean
  /** Off until staff enable it explicitly. */
  defaultOff?: boolean
}
export type EmailTemplateView = Omit<EmailDefinition, 'required'> & { required: boolean; enabled: boolean; custom: boolean }
export type EmailTemplateInput = { subject: string; body: string; enabled: boolean }
export const EMAIL_LIMITS = { subject: 200, body: 20_000 } as const

const sign = '\n\nSalam,\n{{ store_name }}'
const summary = `Pesanan:
{{ products_with_total }}

Subtotal: {{ products_total }}
Ongkos kirim ({{ shipping_method }}): {{ shipping_cost }}
Total: {{ order_price }}`

export const EMAIL_TEMPLATES: EmailDefinition[] = [
  { key: 'customer_welcome', group: 'Pelanggan', label: 'Selamat Sudah Mendaftar', description: 'Setelah pembeli membuat akun.', to: 'buyer', vars: 'customer',
    subject: 'Selamat datang di {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nTerima kasih sudah mendaftar. Lewat akunmu kamu bisa melihat riwayat pesanan dan menyimpan alamat pengiriman:\n{{ account_link }}${sign}` },
  { key: 'customer_reset', group: 'Pelanggan', label: 'Reset Password', description: 'Saat pembeli meminta Lupa Password. Selalu dikirim.', to: 'buyer', vars: 'customer', required: true,
    subject: 'Atur password akun {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nBuka tautan ini untuk membuat password baru (berlaku 60 menit):\n{{ reset_password_link }}\n\nAbaikan email ini bila kamu tidak memintanya.${sign}` },
  { key: 'customer_reseller_approved', group: 'Pelanggan', label: 'Reseller Disetujui', description: 'Saat staf menyetujui pendaftaran reseller.', to: 'buyer', vars: 'customer',
    subject: 'Selamat, kamu sekarang reseller {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nPendaftaran resellermu sudah kami setujui. Kamu masuk grup {{ reseller_group }}: masuk ke akunmu untuk melihat harga reseller di setiap produk.\n{{ account_link }}${sign}` },
  { key: 'customer_reseller_rejected', group: 'Pelanggan', label: 'Reseller Ditolak', description: 'Saat staf menolak pendaftaran reseller.', to: 'buyer', vars: 'customer',
    subject: 'Pendaftaran reseller {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nTerima kasih sudah mendaftar sebagai reseller. Mohon maaf, pendaftaranmu belum bisa kami terima.\nAlasan: {{ reject_reason }}\n\nKamu bisa mendaftar lagi kapan saja:\n{{ signup_link }}${sign}` },
  { key: 'order_invoice', group: 'Order', label: 'Invoice', description: 'Setelah pembeli membuat pesanan.', to: 'buyer', vars: 'order',
    subject: 'Invoice pesanan #{{ order_id }}',
    body: `Halo {{ customer_name }},\n\nTerima kasih, pesanan #{{ order_id }} sudah kami terima ({{ order_date }} pukul {{ order_time }}).\n\n${summary}\n\nPembayaran: {{ payment_method }}. Lihat invoice dan cara membayar di:\n{{ order_link }}${sign}` },
  { key: 'order_paid', group: 'Order', label: 'Pembayaran Terkonfirmasi', description: 'Saat staf menandai order terbayar, atau pembayaran online diterima.', to: 'buyer', vars: 'order',
    subject: 'Pembayaran pesanan #{{ order_id }} sudah kami terima',
    body: `Halo {{ customer_name }},\n\nPembayaran pesanan #{{ order_id }} sebesar {{ order_price }} sudah kami terima. Pesananmu segera kami proses.\n\nStatus pesanan: {{ order_link }}${sign}` },
  { key: 'order_digital', group: 'Order', label: 'Produk Digital', description: 'Saat order berisi produk digital terbayar, dan saat staf mengirim ulang.', to: 'buyer', vars: 'order',
    subject: 'Produk digital pesanan #{{ order_id }}',
    body: `Halo {{ customer_name }},\n\nTerima kasih, pembayaran pesanan #{{ order_id }} sudah kami terima. Berikut produk digitalmu:\n\n{{ digital_products }}\n\nSemua file dan link juga bisa dibuka kapan saja di halaman invoice:\n{{ order_link }}${sign}` },
  { key: 'order_shipped', group: 'Order', label: 'Order Dikirim', description: 'Saat staf mengirim barang.', to: 'buyer', vars: 'order',
    subject: 'Pesanan #{{ order_id }} sudah dikirim',
    body: `Halo {{ customer_name }},\n\nPesanan #{{ order_id }} sudah dikirim lewat {{ tracking_code_courier }}.\nNomor resi: {{ tracking_code }}\n{{ tracking_link }}\n\nDikirim ke:\n{{ shipping_address }}, {{ shipping_district }}, {{ shipping_city }}, {{ shipping_province }} {{ shipping_zipcode }}\n\nStatus pesanan: {{ order_link }}${sign}` },
  { key: 'order_rejected', group: 'Order', label: 'Order Ditolak', description: 'Saat staf menolak order.', to: 'buyer', vars: 'order',
    subject: 'Pesanan #{{ order_id }} dibatalkan',
    body: `Halo {{ customer_name }},\n\nMohon maaf, pesanan #{{ order_id }} tidak bisa kami proses dan sudah dibatalkan. Hubungi kami bila ada pertanyaan.${sign}` },
  { key: 'order_refunded', group: 'Order', label: 'Order Sudah Direfund', description: 'Saat staf merefund order.', to: 'buyer', vars: 'order',
    subject: 'Refund pesanan #{{ order_id }}',
    body: `Halo {{ customer_name }},\n\nPesanan #{{ order_id }} sudah kami refund sebesar {{ refund_total }}.\nKeterangan: {{ refund_reason }}${sign}` },
  { key: 'order_refund_rejected', group: 'Order', label: 'Order Refund Ditolak', description: 'Saat staf menolak permintaan refund.', to: 'buyer', vars: 'order',
    subject: 'Permintaan refund pesanan #{{ order_id }}',
    body: `Halo {{ customer_name }},\n\nMohon maaf, permintaan refund untuk pesanan #{{ order_id }} tidak bisa kami setujui.\nAlasan: {{ refund_reason }}\n\nHubungi kami bila ada pertanyaan.${sign}` },
  { key: 'order_expiring', group: 'Order', label: 'Order Akan Expired', description: 'Sebelum batas waktu bayar habis (Peringatan Expired di Pengaturan General).', to: 'buyer', vars: 'order',
    subject: 'Pesanan #{{ order_id }} segera kedaluwarsa',
    body: `Halo {{ customer_name }},\n\nPesanan #{{ order_id }} sebesar {{ order_price }} belum dibayar dan akan dibatalkan otomatis bila belum dibayar sebelum batas waktunya.\n\nBayar atau konfirmasi pembayaran di:\n{{ confirm_payment_link }}${sign}` },
  { key: 'order_unpaid', group: 'Order', label: 'Peringatan Belum Dibayar', description: 'Pengingat untuk order yang belum dibayar (Kirim Pengingat di Pengaturan General).', to: 'buyer', vars: 'order',
    subject: 'Pengingat pembayaran pesanan #{{ order_id }}',
    body: `Halo {{ customer_name }},\n\nKami masih menunggu pembayaran pesanan #{{ order_id }} sebesar {{ order_price }}.\n\n{{ products }}\n\nBayar atau konfirmasi pembayaran di:\n{{ confirm_payment_link }}${sign}` },
  { key: 'cart_abandoned', group: 'Order', label: 'Checkout Tertinggal', description: 'Sekali, setelah pembeli mengisi checkout tetapi tidak jadi memesan (atur waktunya di Order > Tertinggal).', to: 'buyer', vars: 'cart',
    subject: 'Pesananmu belum selesai di {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nKamu belum menyelesaikan pesanan ini:\n{{ products }}\n\nSubtotal: {{ products_total }}\n\nLanjutkan checkout dari keranjangmu yang tersimpan:\n{{ recover_link }}\n\nAbaikan email ini bila sudah tidak berminat.${sign}` },
  { key: 'po_locked', group: 'PO List', label: 'List Dikunci', description: 'Saat pengisian ditutup, ke setiap reseller yang mengisi.', to: 'buyer', vars: 'po',
    subject: 'List Komitmenmu untuk {{ po_name }} sudah dikunci',
    body: `Halo {{ customer_name }},\n\nPengisian {{ po_name }} sudah ditutup. List Komitmenmu ({{ po_total }} barang):\n{{ po_items }}\n\nToko mulai menyiapkan barangnya. Kami kabari lagi saat pembayaran dibuka.\n\nLihat daftarnya di:\n{{ po_link }}${sign}` },
  { key: 'po_payment', group: 'PO List', label: 'Pembayaran Dibuka', description: 'Saat staf membuka pembayaran, ke reseller yang komitmennya belum dibayar.', to: 'buyer', vars: 'po',
    subject: 'Pembayaran {{ po_name }} sudah dibuka',
    body: `Halo {{ customer_name }},\n\nBarang {{ po_name }} hampir siap. Bayar List Komitmenmu paling lambat {{ pay_until }}:\n{{ po_left_items }}\n\nKamu bisa membayar sekaligus atau dalam beberapa pesanan ke alamat berbeda:\n{{ po_link }}${sign}` },
  { key: 'po_reminder', group: 'PO List', label: 'Pengingat Bayar', description: 'Tiga hari dan satu hari sebelum batas bayar, ke reseller yang belum lunas.', to: 'buyer', vars: 'po',
    subject: 'Pengingat: bayar {{ po_name }} paling lambat {{ pay_until }}',
    body: `Halo {{ customer_name }},\n\nMasih ada {{ po_left }} barang dari List Komitmenmu di {{ po_name }} yang belum dibayar:\n{{ po_left_items }}\n\nBayar paling lambat {{ pay_until }} di:\n{{ po_link }}\n\nAbaikan email ini bila kamu baru saja membayar.${sign}` },
  { key: 'po_cancelled', group: 'PO List', label: 'PO Dibatalkan', description: 'Saat staf membatalkan satu produk atau seluruh periode, ke reseller yang mengisinya.', to: 'buyer', vars: 'po',
    subject: '{{ po_name }}: {{ cancelled_products }} dibatalkan',
    body: `Halo {{ customer_name }},\n\nMohon maaf, toko membatalkan ini dari {{ po_name }}: {{ cancelled_products }}.\nAlasan: {{ cancel_reason }}\n\nKamu tidak perlu membayarnya, dan yang sudah kamu bayar dikembalikan. Pesanan yang belum dibayar dan berisi barang ini ikut dibatalkan. Lihat komitmenmu sekarang di:\n{{ po_link }}${sign}` },
  { key: 'staff_new_order', group: 'Staf', label: 'Order Baru', description: 'Ke staf setiap ada pesanan baru.', to: 'staff', vars: 'order',
    subject: 'Order baru #{{ order_id }} dari {{ customer_name }}',
    body: `Order baru #{{ order_id }} ({{ order_date }} {{ order_time }}).\n\nPembeli: {{ customer_name }} · {{ phone }} · {{ customer_email }}\nPembayaran: {{ payment_method }}\n\n${summary}\n\nCatatan: {{ customer_notes }}` },
  { key: 'staff_payment_report', group: 'Staf', label: 'Konfirmasi Pembayaran', description: 'Ke staf saat pembeli mengirim konfirmasi pembayaran.', to: 'staff', vars: 'order',
    subject: 'Konfirmasi pembayaran #{{ order_id }}',
    body: `{{ customer_name }} mengirim konfirmasi pembayaran untuk order #{{ order_id }} ({{ order_price }}). Cek transfernya lalu tandai terbayar.` },
  { key: 'staff_online_paid', group: 'Staf', label: 'Dibayar Online', description: 'Ke staf saat pembayaran online (Duitku) diterima.', to: 'staff', vars: 'order',
    subject: 'Pembayaran online #{{ order_id }}',
    body: `Pembayaran online untuk order #{{ order_id }} dari {{ customer_name }} sudah diterima.\n\nTotal order: {{ order_price }}\nStatus sekarang: {{ payment_status }}\n\n${summary}` },
  { key: 'staff_reseller_application', group: 'Staf', label: 'Pendaftaran Reseller', description: 'Ke staf saat pelanggan mendaftar jadi reseller.', to: 'staff', vars: 'customer',
    subject: 'Pendaftaran reseller dari {{ customer_name }}',
    body: `{{ customer_name }} ({{ customer_email }}) mendaftar jadi reseller. Periksa lalu setujui atau tolak:\n{{ application_link }}` },
  { key: 'points_expiring', group: 'Poin', label: 'Poin Akan Hangus', description: 'Sekali, 30 hari sebelum berlaku sampai, ke pelanggan yang masih punya poin.', to: 'buyer', vars: 'points',
    subject: 'Poinmu di {{ store_name }} akan hangus pada {{ usable_until }}',
    body: `Halo {{ customer_name }},\n\nKamu masih punya {{ points_amount }} poin yang berlaku sampai {{ usable_until }}.\n{{ redeem_note }}\nLihat poinmu di:\n{{ points_link }}${sign}` },
  { key: 'redemption_approved', group: 'Poin', label: 'Penukaran Disetujui', description: 'Saat staf menyetujui permintaan penukaran hadiah.', to: 'buyer', vars: 'points',
    subject: 'Penukaran {{ redemption_code }} disetujui',
    body: `Halo {{ customer_name }},\n\nPermintaan penukaranmu ({{ redemption_code }}) untuk {{ reward_qty }} x {{ reward_name }} ({{ points_total }} poin) sudah disetujui dan sedang diproses.\n\nLihat statusnya di:\n{{ points_link }}${sign}` },
  { key: 'redemption_rejected', group: 'Poin', label: 'Penukaran Ditolak', description: 'Saat staf menolak permintaan penukaran hadiah.', to: 'buyer', vars: 'points',
    subject: 'Penukaran {{ redemption_code }} ditolak',
    body: `Halo {{ customer_name }},\n\nMohon maaf, permintaan penukaranmu ({{ redemption_code }}) untuk {{ reward_qty }} x {{ reward_name }} tidak bisa kami proses.\nAlasan: {{ reject_reason }}\n\nPoin sebesar {{ points_total }} sudah dikembalikan.\n\nLihat statusnya di:\n{{ points_link }}${sign}` },
  { key: 'redemption_done', group: 'Poin', label: 'Penukaran Selesai', description: 'Saat staf menandai penukaran hadiah selesai dikirim/ditransfer.', to: 'buyer', vars: 'points',
    subject: 'Penukaran {{ redemption_code }} selesai',
    body: `Halo {{ customer_name }},\n\nPenukaranmu ({{ redemption_code }}) untuk {{ reward_qty }} x {{ reward_name }} sudah selesai.\nCatatan: {{ delivery_note }}\n\nLihat statusnya di:\n{{ points_link }}${sign}` },
  { key: 'balance_added', group: 'Saldo', label: 'Saldo Bertambah', description: 'Saat saldo pelanggan bertambah dari toko (bukan pengembalian pesanan). Awalnya mati.', to: 'buyer', vars: 'balance', defaultOff: true,
    subject: 'Saldo kamu di {{ store_name }} bertambah {{ balance_amount }}',
    body: `Halo {{ customer_name }},\n\nSaldo akunmu bertambah {{ balance_amount }}.\nKeterangan: {{ balance_reason }}\nSaldo sekarang: {{ balance_after }}\n\nLihat riwayat saldomu di:\n{{ balance_link }}${sign}` },
  { key: 'balance_expiring', group: 'Saldo', label: 'Saldo Akan Hangus', description: 'Sekali per masa berlaku, sekitar 30 hari sebelum saldo kedaluwarsa (bukan di hari saldo masuk).', to: 'buyer', vars: 'balance',
    subject: 'Saldo kamu di {{ store_name }} berlaku sampai {{ balance_valid_until }}',
    body: `Halo {{ customer_name }},\n\nKamu masih punya saldo sebesar {{ balance_amount }} yang berlaku sampai {{ balance_valid_until }}.\nSaldo baru yang masuk akan memperpanjang masa berlaku.\n\nLihat saldomu di:\n{{ balance_link }}${sign}` },
  { key: 'staff_redemption_new', group: 'Staf', label: 'Penukaran Hadiah Baru', description: 'Ke staf saat pelanggan mengajukan penukaran hadiah.', to: 'staff', vars: 'points',
    subject: 'Penukaran hadiah baru {{ redemption_code }}',
    body: `{{ customer_name }} mengajukan penukaran {{ redemption_code }}: {{ reward_qty }} x {{ reward_name }} ({{ points_total }} poin). Periksa di menu Penukaran Hadiah:\n{{ redemption_link }}` },
  { key: 'affiliate_approved', group: 'Afiliasi', label: 'Afiliasi Disetujui', description: 'Saat staf menyetujui pendaftaran afiliasi.', to: 'buyer', vars: 'affiliate',
    subject: 'Pendaftaran afiliasi {{ store_name }} disetujui',
    body: `Halo {{ customer_name }},\n\nSelamat, pendaftaran afiliasimu sudah kami setujui. Kode afiliasimu: {{ affiliate_code }}.\nLihat detailnya di:\n{{ affiliate_link }}${sign}` },
  { key: 'affiliate_rejected', group: 'Afiliasi', label: 'Afiliasi Ditolak', description: 'Saat staf menolak pendaftaran afiliasi.', to: 'buyer', vars: 'affiliate',
    subject: 'Pendaftaran afiliasi {{ store_name }}',
    body: `Halo {{ customer_name }},\n\nMohon maaf, pendaftaran afiliasimu belum bisa kami terima.\nAlasan: {{ reject_reason }}\n\nKamu bisa mendaftar lagi di:\n{{ signup_link }}${sign}` },
  { key: 'affiliate_paid', group: 'Afiliasi', label: 'Komisi Dicairkan', description: 'Saat staf mencairkan komisi afiliasi (transfer bank atau Saldo).', to: 'buyer', vars: 'affiliate',
    subject: 'Komisi afiliasi {{ store_name }} sudah dicairkan',
    body: `Halo {{ customer_name }},\n\nKomisi afiliasimu untuk periode {{ payout_months }} sudah dicairkan pada {{ payout_date }}.\n{{ payout_amount_lines }}\nTujuan pencairan: {{ payout_target }}\n\nLihat riwayat lengkapnya di:\n{{ affiliate_link }}${sign}` },
  { key: 'staff_affiliate_application', group: 'Staf', label: 'Pendaftaran Afiliasi Baru', description: 'Ke staf saat pelanggan mendaftar menjadi afiliasi.', to: 'staff', vars: 'affiliate',
    subject: 'Pendaftaran afiliasi baru dari {{ customer_name }}',
    body: `{{ customer_name }} ({{ customer_email }}) mendaftar menjadi afiliasi dengan kode {{ affiliate_code }}. Periksa di menu Pelanggan > Afiliasi:\n{{ application_link }}` },
]

/** Variables a template of this kind can use, for the editor's list. */
export const ORDER_VARIABLES = [
  'customer_name', 'customer_email', 'phone', 'order_id', 'order_date', 'order_time', 'order_link', 'confirm_payment_link', 'review_link', 'order_price',
  'balance_used', 'amount_due',
  'payment_method', 'payment_status', 'processing_fee', 'products', 'products_with_total', 'products_total', 'products_minus_discounts',
  'product_1_name', 'product_1_variation', 'product_1_count', 'product_1_price', 'product_1_total', 'discounts', 'discounts_total',
  'discount_shipping_total', 'shipping_cost', 'shipping_method', 'shipping_status', 'shipping_firstname', 'shipping_lastname', 'shipping_phone',
  'shipping_province', 'shipping_city', 'shipping_district', 'shipping_address', 'shipping_zipcode', 'tracking_code', 'tracking_code_courier', 'tracking_link',
  'customer_notes', 'staff_name', 'weight', 'refund_total', 'refund_reason', 'digital_products', 'store_name',
] as const
/** `review_link` only while the store takes reviews. */
export const orderVariableNames = (reviews: boolean) => ORDER_VARIABLES.filter((name) => reviews || name !== 'review_link')
export const CART_VARIABLES = ['customer_name', 'customer_email', 'products', 'products_total', 'recover_link', 'store_name'] as const
export const PO_VARIABLES = ['customer_name', 'customer_email', 'po_name', 'po_link', 'po_items', 'po_total', 'po_left', 'po_left_items', 'pay_until', 'ready_on', 'cancelled_products', 'cancel_reason', 'account_link', 'store_name'] as const
export const CUSTOMER_VARIABLES = ['customer_name', 'customer_email', 'account_link', 'reset_password_link', 'reseller_group', 'reject_reason', 'signup_link', 'application_link', 'store_name'] as const
export const POINTS_VARIABLES = ['customer_name', 'customer_email', 'points_amount', 'usable_until', 'redeem_note', 'points_link', 'redemption_code', 'redemption_link', 'reward_name', 'reward_qty', 'points_total', 'reject_reason', 'delivery_note', 'store_name'] as const
export const BALANCE_VARIABLES = ['customer_name', 'customer_email', 'balance_amount', 'balance_after', 'balance_valid_until', 'balance_reason', 'balance_link', 'store_name'] as const
export const AFFILIATE_VARIABLES = ['customer_name', 'customer_email', 'affiliate_code', 'affiliate_link', 'reject_reason', 'signup_link', 'application_link', 'payout_months', 'payout_date', 'payout_amount_lines', 'payout_target', 'store_name'] as const

export const emailDefinition = (key: string) => EMAIL_TEMPLATES.find((t) => t.key === key) ?? null

export function parseEmailTemplate(value: unknown): { value: EmailTemplateInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.subject !== 'string' || typeof v.body !== 'string') return null
  const subject = v.subject.trim(), body = v.body.replace(/\r\n/g, '\n').trim()
  const errors: Record<string, string> = {}
  if (!subject || subject.length > EMAIL_LIMITS.subject) errors.subject = `Isi subjek (maks. ${EMAIL_LIMITS.subject} karakter).`
  if (!body || body.length > EMAIL_LIMITS.body) errors.body = `Isi email (maks. ${EMAIL_LIMITS.body.toLocaleString('id-ID')} karakter).`
  if (Object.keys(errors).length) return { errors }
  return { value: { subject, body, enabled: v.enabled !== false } }
}

/** Riwayat Email: one row of the outbox. `kind` from its ref: to staff, to a buyer, a test, or another feature's mail. */
export type EmailLogRow = {
  id: number; to: string; subject: string; status: 'pending' | 'sending' | 'sent' | 'failed'; kind: 'staff' | 'buyer' | 'test' | 'other'
  template: string | null; order: string | null; attempts: number; createdAt: number; sentAt: number | null
}
export type EmailLogDetail = EmailLogRow & { text: string; lastError: string | null }

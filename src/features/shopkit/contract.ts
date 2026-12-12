// Types, options, and input parsing shared by Shopkit's routes, server code, and pages. Pure: settings.ts and the
// browser import it too.
import { INVOICE_FORMATS, type InvoiceFormat } from './invoice'

export { INVOICE_FORMATS, type InvoiceFormat }

type Option = { value: string; label: string }

export const TIMEZONES: Option[] = [
  { value: 'Asia/Jakarta', label: '(GMT+07:00) WIB, Asia/Jakarta' },
  { value: 'Asia/Makassar', label: '(GMT+08:00) WITA, Asia/Makassar' },
  { value: 'Asia/Jayapura', label: '(GMT+09:00) WIT, Asia/Jayapura' },
]

export const OUT_OF_STOCK: Option[] = [
  { value: 'keep', label: 'Pertahankan produk' },
  { value: 'hide', label: 'Sembunyikan produk' },
]

/** "Kurangi stok ketika", in Berdu's order. */
export const REDUCE_STOCK_ON: Option[] = [
  { value: 'shipment', label: 'Pengiriman Order' },
  { value: 'buyer_confirm', label: 'Konfirmasi Pembayaran (oleh Pembeli)' },
  { value: 'staff_confirm', label: 'Konfirmasi Pembayaran (oleh Staf Admin)' },
  { value: 'checkout', label: 'Checkout' },
]

const HOUR = 60
const DAY = 24 * HOUR
const duration = (minutes: number) => minutes % DAY === 0 ? `${minutes / DAY} hari` : `${minutes / HOUR} jam`
const minutes = (list: number[]): Option[] => list.map((m) => ({ value: String(m), label: duration(m) }))
const before = (list: number[]): Option[] => list.map((m) => ({ value: String(m), label: `${duration(m)} sebelumnya` }))

/** Values are minutes; `never` turns the feature off. */
export const EXPIRE_AFTER: Option[] = [{ value: 'never', label: 'Tidak akan expired' },
  ...minutes([2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 8 * HOUR, 12 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 7 * DAY, 14 * DAY, 21 * DAY, 30 * DAY])]
export const EXPIRY_WARNING: Option[] = [{ value: 'never', label: 'Tidak dikirim' },
  ...before([HOUR, 2 * HOUR, 3 * HOUR, 5 * HOUR, 6 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 7 * DAY, 14 * DAY, 21 * DAY, 28 * DAY])]
export const UNPAID_REMINDER: Option[] = [{ value: 'never', label: 'Tidak dikirim' },
  ...minutes([HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, 18 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 6 * DAY, 7 * DAY, 10 * DAY, 14 * DAY, 21 * DAY, 28 * DAY, 35 * DAY, 42 * DAY])]

export const INVOICE_FORMAT_OPTIONS: Option[] = INVOICE_FORMATS.map((value) => ({ value, label: value }))

/** Pengaturan > General. `storeName` is the starter's `site.title`; the rest are `shopkit.*` settings. */
export type GeneralSettings = {
  storeName: string
  timezone: string
  storeAddress: string
  storePostalCode: string
  storePhone: string
  allowBackorder: boolean
  outOfStock: string
  reduceStockOn: string
  expireAfter: string
  expiryWarning: string
  invoicePrefix: string
  invoiceFormat: InvoiceFormat
  invoiceStart: number
  unpaidReminder: string
}

/** Each field of the General page and the setting it is stored in. */
export const GENERAL_KEYS = {
  storeName: 'site.title',
  timezone: 'shopkit.timezone',
  storeAddress: 'shopkit.storeAddress',
  storePostalCode: 'shopkit.storePostalCode',
  storePhone: 'shopkit.storePhone',
  allowBackorder: 'shopkit.allowBackorder',
  outOfStock: 'shopkit.outOfStock',
  reduceStockOn: 'shopkit.reduceStockOn',
  expireAfter: 'shopkit.expireAfter',
  expiryWarning: 'shopkit.expiryWarning',
  invoicePrefix: 'shopkit.invoicePrefix',
  invoiceFormat: 'shopkit.invoiceFormat',
  invoiceStart: 'shopkit.invoiceStart',
  unpaidReminder: 'shopkit.unpaidReminder',
} as const satisfies Record<keyof GeneralSettings, string>

/** Answer of a save that failed validation: messages by field. */
export type FieldErrors = { errors: Record<string, string> }

/** Image keys in R2 (random, never reused). */
export const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png)$/

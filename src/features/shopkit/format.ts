// Display formats shared by the admin and the storefront. Pure.
import type { PreOrder } from './contract'
import type { OrderPreOrder } from './order'

const number = new Intl.NumberFormat('id-ID')

/** "Rp85.000". */
export const rupiah = (value: number) => `Rp${number.format(value)}`

/** "Rp254" or "−Rp254" (leading Unicode minus, matching invoices). */
export const signedRupiah = (value: number) => (value < 0 ? `−${rupiah(-value)}` : rupiah(value))

/** "Rp85.000 – Rp90.000", or one price when both ends agree; "–" without a price. */
export function priceRange(min: number | null, max: number | null) {
  if (min === null || max === null) return '–'
  return min === max ? rupiah(min) : `${rupiah(min)} – ${rupiah(max)}`
}

/** "1.250" for 1250. */
export const formatNumber = (value: number) => number.format(value)

/** A wa.me link for an Indonesian phone number (08… or +62…), or null when it has too few digits. */
export function whatsappLink(phone: string, text?: string): string | null {
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  if (digits.length < 9) return null
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

/** The buyer's wording of an estimate: "Siap 7 hari setelah dibayar" or "Perkiraan siap 31 Jan 2027". */
export function preorderLabel(preorder: PreOrder): string {
  if (preorder.days !== undefined) return `Siap ${preorder.days} hari setelah dibayar`
  return `Perkiraan siap ${dateLabel(preorder.date)}`
}

/** An order's: "Perkiraan siap 15 Jan 2027", or "Siap 14 hari setelah dibayar" until it is paid. */
export const orderReadyLabel = (preorder: OrderPreOrder) =>
  preorder.ready !== null ? `Perkiraan siap ${dateLabel(preorder.ready)}` : `Siap ${preorder.days} hari setelah dibayar`

/** "19 Jan 2027, 23.59" in the store's time zone. */
export const poTime = (ms: number, timeZone: string) => new Intl.DateTimeFormat('id-ID', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms)

/** "31 Jan 2027" for a YYYY-MM-DD date. */
export const dateLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** What the smallest order of a product with Jumlah Minimal costs; the product feed names this price. */
export const minimumTotal = (minQty: number, price: number) => `Minimal beli ${minQty}: ${rupiah(price * minQty)}`

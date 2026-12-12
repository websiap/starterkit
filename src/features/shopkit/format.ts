// Display formats shared by the admin and the storefront. Pure.

const number = new Intl.NumberFormat('id-ID')

/** "Rp85.000". */
export const rupiah = (value: number) => `Rp${number.format(value)}`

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

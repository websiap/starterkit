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

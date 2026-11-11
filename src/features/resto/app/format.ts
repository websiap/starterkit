const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
/** Rupiah amount for display, for example "Rp 8.000". */
export const rupiah = (amount: number) => idr.format(amount).replace(/ /g, ' ')

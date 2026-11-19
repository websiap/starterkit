// How documents with lines show quantities and percentages. Pure.
import { formatNumber } from '@/ui/number'

/** Quantities are thousandths (`1500` is 1,5). */
export const formatQuantity = (quantity: number) => formatNumber(quantity, { decimals: 3, trimZeros: true })

/** Percentages are hundredths of a percent (`1100` is 11%). */
export const formatPercent = (rate: number) => `${formatNumber(rate, { decimals: 2, trimZeros: true })}%`

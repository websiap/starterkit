// Order amounts. Integer rupiah throughout. Pure: shared by the Durable Object and the browser.
//
// Per line: base = unit price × quantity − discount. Taxes and fees attached to the ticket are added on top of the
// base: a percent rule takes that share of the base (rounded to the rupiah), a fixed rule its amount per unit. A line
// whose base is 0 (free, or fully discounted) stays free. Fees are not taxed.

export type TaxFeeKind = 'tax' | 'fee'
export type TaxFeeRule = { id: number; name: string; kind: TaxFeeKind; calculation: 'percent' | 'fixed'; rate: number }

export type PricedLine = { unit_price: number; quantity: number; discount?: number; charges?: TaxFeeRule[] }
export type Totals = { subtotal: number; discount: number; tax: number; fee: number; total: number }
export type LineCharge = { tax_fee_id: number; name: string; kind: TaxFeeKind; amount: number }
export type LineAmounts = { discount: number; tax: number; fee: number; charges: LineCharge[] }

/** What one rule adds to a line with this base and quantity. */
export const chargeOf = (rule: TaxFeeRule, base: number, quantity: number) =>
  base <= 0 ? 0 : rule.calculation === 'percent' ? Math.round((base * rule.rate) / 100) : Math.round(rule.rate) * quantity

export function priceLine(line: PricedLine): LineAmounts {
  const gross = line.unit_price * line.quantity
  const discount = Math.min(gross, Math.max(0, line.discount ?? 0))
  const base = gross - discount
  const charges = (line.charges ?? []).map((rule) => ({ tax_fee_id: rule.id, name: rule.name, kind: rule.kind, amount: chargeOf(rule, base, line.quantity) }))
    .filter((charge) => charge.amount > 0)
  const sum = (kind: TaxFeeKind) => charges.filter((c) => c.kind === kind).reduce((total, c) => total + c.amount, 0)
  return { discount, tax: sum('tax'), fee: sum('fee'), charges }
}

export function totals(lines: PricedLine[]): Totals {
  let subtotal = 0, discount = 0, tax = 0, fee = 0
  for (const line of lines) {
    const amounts = priceLine(line)
    subtotal += line.unit_price * line.quantity
    discount += amounts.discount; tax += amounts.tax; fee += amounts.fee
  }
  return { subtotal, discount, tax, fee, total: subtotal - discount + tax + fee }
}

/** One unit's price with its taxes and fees, for "harga termasuk pajak & biaya". */
export const unitWithCharges = (unitPrice: number, charges: TaxFeeRule[]) => unitPrice + charges.reduce((sum, rule) => sum + chargeOf(rule, unitPrice, 1), 0)

/** "11%" or "Rp2.500". */
export const describeRate = (rule: Pick<TaxFeeRule, 'calculation' | 'rate'>) =>
  rule.calculation === 'percent' ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(rule.rate)}%` : `Rp${new Intl.NumberFormat('id-ID').format(rule.rate)}`

export type PromoRule = { discount_type: 'none' | 'percent' | 'fixed'; discount_scope: 'per_ticket' | 'per_order'; amount: number; ticket_type_ids: number[] | null }

/**
 * Each line's discount under a promo. Percent: that share of the line, rounded. Fixed per ticket: the amount per unit,
 * at most the unit price. Fixed per order: the amount once, spread over the lines it applies to by their value.
 */
export function promoDiscounts(lines: { ticket_type_id: number; unit_price: number; quantity: number }[], promo: PromoRule | null): number[] {
  const applies = (id: number) => !!promo && (promo.ticket_type_ids === null || promo.ticket_type_ids.includes(id))
  if (!promo || promo.discount_type === 'none') return lines.map(() => 0)
  if (promo.discount_type === 'percent') return lines.map((l) => applies(l.ticket_type_id) ? Math.round((l.unit_price * l.quantity * promo.amount) / 100) : 0)
  if (promo.discount_scope === 'per_ticket') return lines.map((l) => applies(l.ticket_type_id) ? Math.min(l.unit_price, promo.amount) * l.quantity : 0)
  const value = lines.reduce((sum, l) => sum + (applies(l.ticket_type_id) ? l.unit_price * l.quantity : 0), 0)
  let left = Math.min(promo.amount, value)
  const last = lines.findLastIndex((l) => applies(l.ticket_type_id) && l.unit_price > 0)
  return lines.map((l, i) => {
    if (!applies(l.ticket_type_id) || value === 0) return 0
    const share = i === last ? left : Math.floor((Math.min(promo.amount, value) * l.unit_price * l.quantity) / value)
    left -= share
    return share
  })
}

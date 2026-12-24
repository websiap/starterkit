import type { ChargeRates, Charges, Discount, ServiceType } from './contract'

// The one place a bill's total is computed (SPEC "Charges, discounts, and refunds"): the server settles with it and the
// screens preview with it. Every amount is a whole rupiah; rates are in basis points (1000 = 10%).

const discountAmount = (subtotal: number, d: Discount) => Math.min(subtotal, d.kind === 'PERCENT' ? Math.round((subtotal * d.value) / 100) : d.value)

export function computeCharges(subtotal: number, serviceType: ServiceType, rates: ChargeRates, discount: Discount | null): Charges {
  const off = discount ? discountAmount(subtotal, discount) : 0
  const net = subtotal - off
  const service = serviceType === 'DINE_IN' ? Math.round((net * rates.serviceBps) / 10_000) : 0
  const tax = Math.round(((net + service) * rates.taxBps) / 10_000)
  const exact = net + service + tax
  const stepped = rates.rounding ? Math.round(exact / rates.rounding) * rates.rounding : exact
  const total = exact > 0 && stepped === 0 ? exact : stepped
  return { subtotal, discount: off, service, tax, rounding: total - exact, total }
}

/** Whether a discount is more than a cashier may give: `limitPct` percent of the subtotal. */
export const overLimit = (subtotal: number, discount: Discount, limitPct: number): boolean =>
  discount.kind === 'PERCENT' ? discount.value > limitPct : discountAmount(subtotal, discount) * 100 > subtotal * limitPct

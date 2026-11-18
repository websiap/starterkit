// Order amounts. Integer rupiah throughout; taxes, fees, and discounts join in phase 7 (docs/event/PLAN.md).

export type PricedLine = { unit_price: number; quantity: number }
export type Totals = { subtotal: number; discount: number; tax: number; fee: number; total: number }

export function totals(lines: PricedLine[]): Totals {
  const subtotal = lines.reduce((sum, line) => sum + line.unit_price * line.quantity, 0)
  return { subtotal, discount: 0, tax: 0, fee: 0, total: subtotal }
}

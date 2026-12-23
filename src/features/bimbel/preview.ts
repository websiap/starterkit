import type { BilledBefore, Discount, FeeItem, FeePrice } from './contract'
import { draft, firstMonths, groupByDue, isUpfront, monthKey, periodsIn, schedule, spreadDiscount, type Draft, type Period } from './periods'

// What registering or enrolling a student will do, computed in the browser before it is saved. It runs the same schedule
// functions as the server (`checkEnrollment`), so it differs only when somebody changed a price in between.

/** The price for a grade in a month: the newest row that started by then. Same rule as `priceFor` on the server. */
export const listPrice = (prices: FeePrice[], grade: number, month: string): number | null => prices
  .filter(price => price.validFrom <= `${month}-01` && price.gradeMin <= grade && grade <= price.gradeMax)
  .sort((a, b) => b.validFrom.localeCompare(a.validFrom) || b.id - a.id)[0]?.amount ?? null

export type EnrollPreview = {
  /** Issued at once. */
  invoices: { dueOn: string; lines: Draft[] }[]
  /** One-time fees and the DP, after the discount: what `payNow` pays. */
  upfront: number
  /** One-time fees before the discount: the most a discount can take off. */
  oneTime: number
  /** Instalments that follow in later months. */
  later: Period[]
  /** Names of fees without a price for the grade: not billed yet. */
  unpriced: string[]
}

/** `discount`: the one-off one on the one-time fees. `picked`: the ones attached to a fee from the start month on. */
export function previewEnroll(items: FeeItem[], grade: number, startOn: string, discount: number, today: string, rounding: number, picked: { itemId: number; discount: Discount }[] = []): EnrollPreview {
  const fees = items.map(item => ({
    ...item, amount: listPrice(item.prices, grade, monthKey(startOn)),
    discounts: picked.filter(({ itemId }) => itemId === item.id).map(({ discount: { kind, value } }) => ({ kind, value, validFrom: monthKey(startOn), validTo: null })),
  }))
  const priced = fees.filter(fee => fee.amount !== null)
  const drafts = priced.flatMap(fee => firstMonths(startOn, today).flatMap(month => periodsIn(fee, startOn, month, rounding)).map(period => draft({ ...period, amount: period.amount! }, today)))
  spreadDiscount(drafts, discount)
  const issued = new Set(drafts.map(line => line.description))
  return {
    invoices: groupByDue(drafts),
    upfront: drafts.filter(line => isUpfront(line.key)).reduce((sum, line) => sum + line.amount - line.discount, 0),
    oneTime: drafts.filter(line => line.key === 'once').reduce((sum, line) => sum + line.amount, 0),
    later: priced.flatMap(fee => fee.planType === 'installment' ? schedule(fee, startOn, rounding, fee.params.count + (fee.params.dp > 0 ? 1 : 0)) : []).filter(period => !issued.has(period.description)),
    unpriced: fees.filter(fee => fee.amount === null).map(fee => fee.name),
  }
}

/** What enrolling again would bill a second time: a month from the start on, a one-time fee, or an instalment plan. */
export const billedAgain = (items: Pick<FeeItem, 'id'>[], startOn: string, billed: BilledBefore[]): BilledBefore[] => billed
  .filter(line => items.some(item => item.id === line.feeItemId) && (line.through === null || line.through >= monthKey(startOn)))

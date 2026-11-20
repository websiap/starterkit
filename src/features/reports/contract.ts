// Shared by client and server: no React, Hono, or database imports.
import { isDate, type FieldError } from '@/features/ledger/contract'
import { parseComparison, type Comparison, type Period } from './periods'
import type { StatementSection } from './statement'

/** `?from=&to=&compare=&hide=1` of a statement: the period, the comparison option, and whether to leave out zero rows. */
export type StatementQuery = { period: Period; comparison: Comparison; hideZero: boolean }

export function parseStatementQuery(search: URLSearchParams): StatementQuery | FieldError {
  const from = search.get('from')
  const to = search.get('to')
  if (!isDate(from)) return { error: 'Tanggal awal tidak valid.', field: 'from' }
  if (!isDate(to)) return { error: 'Tanggal akhir tidak valid.', field: 'to' }
  if (from > to) return { error: 'Tanggal awal setelah tanggal akhir.', field: 'from' }
  if (Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 10) return { error: 'Periode maks. 10 tahun.', field: 'from' }
  return { period: { from, to }, comparison: parseComparison(search.get('compare')), hideZero: search.get('hide') === '1' }
}

/**
 * Every statement column holds the same position in each row's `totals`. `periods` are the columns' date ranges (a
 * balance sheet column's `from` is the start of its fiscal year, so it opens the general ledger at its closing
 * balance); with `total` the last number of every row is the sum of the columns before it (monthly profit and loss).
 */
export type StatementColumns = { periods: Period[]; total: boolean }

/** A line of the statement that is not an account: its numbers are computed (gross profit, Laba Tahun Berjalan …). */
export type ComputedLine = { key: string; label: string; totals: number[] }

export type ProfitLoss = StatementColumns & {
  comparison: Comparison
  income: StatementSection
  costOfSales: StatementSection
  expense: StatementSection
  otherIncome: StatementSection
  otherExpense: StatementSection
  grossProfit: number[]
  operatingProfit: number[]
  netProfit: number[]
}

export type BalanceSheet = StatementColumns & {
  comparison: Comparison
  currentAsset: StatementSection
  fixedAsset: StatementSection
  otherAsset: StatementSection
  currentLiability: StatementSection
  longTermLiability: StatementSection
  /** Includes Laba Ditahan (the retained earnings account with earlier years' profit added) and `currentEarnings`. */
  equity: StatementSection
  /** Laba Tahun Berjalan: one number per column; also the last row of `equity`. */
  currentEarnings: number[]
  totalAssets: number[]
  totalLiabilities: number[]
  totalEquity: number[]
  /** Assets less liabilities and equity: zero in every column. */
  difference: number[]
}

/** The id of the computed row Laba Tahun Berjalan in `BalanceSheet.equity.rows`. */
export const CURRENT_EARNINGS_ID = 0

/** One account's effect on cash in each column: an increase of an asset (other than cash) is negative, of a liability or equity positive. */
export type CashLine = { id: number; code: string; name: string; totals: number[] }

/**
 * Arus kas, indirect method. Operating: net profit and the change of current assets (other than cash and bank) and
 * current liabilities; investing: fixed and other non-current assets; financing: long-term liabilities and equity.
 * Cash is the accounts of type cash and bank.
 */
export type CashFlow = StatementColumns & {
  comparison: Comparison
  netProfit: number[]
  operating: CashLine[]
  investing: CashLine[]
  financing: CashLine[]
  operatingTotal: number[]
  investingTotal: number[]
  financingTotal: number[]
  netChange: number[]
  openingCash: number[]
  closingCash: number[]
  /** The closing cash less the cash and bank balances at the column's end: zero in every column. */
  difference: number[]
}

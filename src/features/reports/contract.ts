// Shared by client and server: no React, Hono, or database imports.
import { isDate, type FieldError, type ReportPeriod } from '@/features/ledger/contract'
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

// ---- Sales and purchases analysis, tax summary (F6 S4) ----

/** Which documents a sales or purchases analysis reads: invoices and receipts less credit notes, bills and expenses less vendor credits. */
export type AnalysisSide = 'sales' | 'purchases'

/** Per customer or vendor: the amount before PPN, after the document discount, less credits. `contactId` null: documents with no contact (a cash sale, an expense). */
export type ContactAnalysis = ReportPeriod & {
  side: AnalysisSide
  rows: { contactId: number | null; name: string; /** Invoices, receipts, bills, and expenses (credits are not counted). */ documents: number; amount: number }[]
  total: number
}

/** Per item: quantity in thousandths, the amount and the average price per unit (null when the quantity nets to zero). `itemId` null: lines without an item. */
export type ItemAnalysis = ReportPeriod & {
  side: AnalysisSide
  rows: { itemId: number | null; code: string | null; name: string; unit: string | null; quantity: number; amount: number; average: number | null }[]
  total: number
}

/** One document's DPP and PPN at one rate; credits are negative. */
export type TaxDocument = { rate: number; direction: 'output' | 'input'; source_type: string; source_id: number; number: string; date: string; party: string; base: number; tax: number }

/**
 * Ringkasan pajak (PPN only): per rate the DPP and PPN of sales (output) and purchases (input), by document date, and
 * what the ledger holds for the same documents on the PPN accounts (`ledger*`: the difference is zero).
 */
export type TaxSummary = ReportPeriod & {
  rows: { rate: number; name: string; outputBase: number; outputTax: number; inputBase: number; inputTax: number; /** Output less input: positive is owed to the tax office. */ net: number }[]
  documents: TaxDocument[]
  totals: { outputBase: number; outputTax: number; inputBase: number; inputTax: number; net: number }
  ledgerOutput: number
  ledgerInput: number
  differenceOutput: number
  differenceInput: number
}

// ---- Dashboard (F6 S6) ----

export type DueItem = { id: number; number: string; contact_name: string; due_date: string; balance: number }

/** What the home page adds to the plugins' own cards: profit, twelve months, what falls due soon, what was posted last. */
export type Dashboard = {
  today: string
  /** Net profit of the calendar month holding `today` and of the month before (credits positive), with their dates. */
  profit: { thisMonth: number; lastMonth: number; thisPeriod: Period; lastPeriod: Period }
  /** The twelve months up to this one, oldest first. Income is every income account; expense is cost of sales, expenses, and other expenses. */
  months: { month: string; income: number; expense: number }[]
  /** Open invoices and bills due from today to seven days ahead, at most five each, with how many there are. */
  dueSoon: { invoices: DueItem[]; invoiceCount: number; bills: DueItem[]; billCount: number }
  /** The ten sources posted last (an edit posts again), newest first; `amount` is the debit total. */
  recent: { source_type: string; source_id: number; number: string | null; date: string; posted_at: string; amount: number }[]
}

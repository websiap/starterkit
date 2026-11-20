// The profit and loss and the balance sheet (F6 S2). Runs inside the Durable Object.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP, type Refusal } from '@/features/ledger/contract'
import type { BalanceSheet, CashFlow, CashLine, ProfitLoss, StatementQuery } from './contract'
import { CURRENT_EARNINGS_ID } from './contract'
import { balancesByAccount, earnings, fiscalStartMonth, netProfit } from './engine'
import { columnsFor, fiscalYearStart, type Period } from './periods'
import { addTotals, statementSections, subtractTotals, type StatementAccount } from './statement'

type AccountRow = { id: number; code: string; name: string; type: string; parent_id: number | null; active: number; system_key: string | null }

const booksReady = (sql: SqlStorage) => sql.exec('SELECT 1 FROM ledger_books WHERE id = 1').toArray().length > 0
const accountRows = (sql: SqlStorage) => sql.exec<AccountRow>('SELECT id, code, name, type, parent_id, active, system_key FROM accounts').toArray()
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

/**
 * Income less expense for each column of the period (and of its comparison). Amounts are the movement within each
 * column; monthly mode adds a Total column. An inactive account with nothing in any column is left out.
 */
export function profitLoss(sql: SqlStorage, { period, comparison, hideZero }: StatementQuery): ProfitLoss | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const periods = columnsFor(period, comparison, fiscalStartMonth(sql))
  const total = comparison === 'monthly'
  const balances = balancesByAccount(sql, periods)
  const accounts: StatementAccount[] = []
  for (const row of accountRows(sql)) {
    const root = accountType(row.type)?.root
    if (root !== 'income' && root !== 'expense') continue
    const movement = balances.get(row.id)?.movement ?? periods.map(() => 0)
    const values = total ? [...movement, sum(movement)] : movement
    if (row.active !== 1 && values.every((value) => value === 0)) continue
    accounts.push({ id: row.id, code: row.code, name: row.name, type: row.type, parent_id: row.parent_id, values })
  }
  const columns = periods.length + (total ? 1 : 0)
  const [income, costOfSales, expense, otherIncome, otherExpense] = statementSections(accounts, ['income', 'cost_of_sales', 'expense', 'other_income', 'other_expense'], columns, hideZero) as [
    ProfitLoss['income'], ProfitLoss['costOfSales'], ProfitLoss['expense'], ProfitLoss['otherIncome'], ProfitLoss['otherExpense']]
  const grossProfit = subtractTotals(income.totals, costOfSales.totals)
  const operatingProfit = subtractTotals(grossProfit, expense.totals)
  const netProfit = subtractTotals(addTotals(operatingProfit, otherIncome.totals), otherExpense.totals)
  return { periods, total, comparison, income, costOfSales, expense, otherIncome, otherExpense, grossProfit, operatingProfit, netProfit }
}

/**
 * Assets, liabilities, and equity at the end of each column. There are no closing entries: Laba Ditahan is the
 * retained earnings account plus the profit of every fiscal year before the column's, Laba Tahun Berjalan the profit
 * of the column's fiscal year to its end (engine.ts `earnings`). A column's `from` is the start of that fiscal year.
 */
export function balanceSheet(sql: SqlStorage, { period, comparison, hideZero }: StatementQuery): BalanceSheet | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const start = fiscalStartMonth(sql)
  const periods: Period[] = columnsFor(period, comparison, start).map(({ to }) => ({ from: fiscalYearStart(to, start), to }))
  const balances = balancesByAccount(sql, periods)
  const results = periods.map(({ to }) => earnings(sql, to, start))
  const accounts: StatementAccount[] = []
  let retainedFound = false
  for (const row of accountRows(sql)) {
    const root = accountType(row.type)?.root
    if (root !== 'asset' && root !== 'liability' && root !== 'equity') continue
    const values = [...(balances.get(row.id)?.balance ?? periods.map(() => 0))]
    if (row.system_key === 'retained_earnings') {
      retainedFound = true
      results.forEach((result, index) => { values[index] = values[index]! - result.prior })
    }
    if (row.active !== 1 && values.every((value) => value === 0)) continue
    accounts.push({ id: row.id, code: row.code, name: row.name, type: row.type, parent_id: row.parent_id, values })
  }
  // The template always has the retained earnings account; without it the earlier years' profit would be lost.
  if (!retainedFound) accounts.push({ id: -1, code: '', name: 'Laba Ditahan', type: 'equity', parent_id: null, values: results.map((result) => 0 - result.prior) })

  const columns = periods.length
  const [currentAsset, fixedAsset, otherAsset, currentLiability, longTermLiability, equity] = statementSections(accounts,
    ['current_asset', 'fixed_asset', 'other_asset', 'current_liability', 'long_term_liability', 'equity'], columns, hideZero) as [
    BalanceSheet['currentAsset'], BalanceSheet['fixedAsset'], BalanceSheet['otherAsset'], BalanceSheet['currentLiability'], BalanceSheet['longTermLiability'], BalanceSheet['equity']]
  const currentEarnings = results.map((result) => result.current)
  if (!hideZero || currentEarnings.some((value) => value !== 0)) equity.rows.push({ id: CURRENT_EARNINGS_ID, code: '', name: 'Laba Tahun Berjalan', depth: 0, totals: currentEarnings })
  equity.totals = addTotals(equity.totals, currentEarnings)

  const totalAssets = addTotals(currentAsset.totals, fixedAsset.totals, otherAsset.totals)
  const totalLiabilities = addTotals(currentLiability.totals, longTermLiability.totals)
  const difference = subtractTotals(totalAssets, addTotals(totalLiabilities, equity.totals))
  return { periods, total: false, comparison, currentAsset, fixedAsset, otherAsset, currentLiability, longTermLiability, equity, currentEarnings, totalAssets, totalLiabilities, totalEquity: equity.totals, difference }
}

const CASH_TYPES = new Set(['cash', 'bank'])
/** Where an account's change goes in the cash flow, by its type (fixed, no per-account override). */
function cashActivity(type: string): 'cash' | 'operating' | 'investing' | 'financing' | null {
  if (CASH_TYPES.has(type)) return 'cash'
  switch (accountType(type)?.section) {
    case 'current_asset': case 'current_liability': return 'operating'
    case 'fixed_asset': case 'other_asset': return 'investing'
    case 'long_term_liability': case 'equity': return 'financing'
    default: return null
  }
}

/**
 * Cash flow of the period (and of its comparison; there is no monthly mode, it counts as no comparison). Every
 * account that is not income or expense moves cash by minus its movement, so the lines add up to the change of cash
 * and bank exactly; the closing cash is checked against their balances.
 */
export function cashFlow(sql: SqlStorage, { period, comparison }: StatementQuery): CashFlow | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const used: StatementQuery['comparison'] = comparison === 'monthly' ? 'none' : comparison
  const periods = columnsFor(period, used, fiscalStartMonth(sql))
  const balances = balancesByAccount(sql, periods)
  const lines = { operating: [] as CashLine[], investing: [] as CashLine[], financing: [] as CashLine[] }
  const openingCash = periods.map(() => 0)
  const cashBalance = periods.map(() => 0)
  for (const row of accountRows(sql).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))) {
    const activity = cashActivity(row.type)
    const entry = balances.get(row.id)
    if (!activity || !entry) continue
    if (activity === 'cash') {
      entry.balance.forEach((balance, index) => { openingCash[index]! += balance - entry.movement[index]!; cashBalance[index]! += balance })
      continue
    }
    const totals = entry.movement.map((movement) => 0 - movement + 0)
    if (totals.every((value) => value === 0)) continue
    lines[activity].push({ id: row.id, code: row.code, name: row.name, totals })
  }
  const net = periods.map(({ from, to }) => netProfit(sql, from, to))
  const total = (list: CashLine[]) => addTotals(periods.map(() => 0), ...list.map((line) => line.totals))
  const investingTotal = total(lines.investing)
  const financingTotal = total(lines.financing)
  const operatingTotal = addTotals(net, total(lines.operating))
  const netChange = addTotals(operatingTotal, investingTotal, financingTotal)
  const closingCash = addTotals(openingCash, netChange)
  return {
    periods, total: false, comparison: used, netProfit: net, ...lines, operatingTotal, investingTotal, financingTotal, netChange, openingCash, closingCash,
    difference: subtractTotals(closingCash, cashBalance),
  }
}

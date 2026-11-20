import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal } from '../ledger/contract'
import type { BalanceSheet, ProfitLoss } from './contract'

let cookie: string
let cash: Account
let bank: Account
let expense: Account
let income: Account
let capital: Account
let retained: Account

const get = async <T>(path: string) => {
  const response = await call(path, { cookie })
  expect(response.status, path).toBe(200)
  return response.json<T>()
}
const post = async (date: string, lines: [Account, number, number][]) => {
  const response = await call('/api/ledger/journals', { method: 'POST', cookie, body: { date, status: 'posted', lines: lines.map(([account, debit, credit]) => ({ accountId: account.id, debit, credit })) } })
  expect(response.status).toBe(201)
  return (await response.json<{ journal: Journal }>()).journal
}
const pl = (from: string, to: string, extra = '') => get<ProfitLoss>(`/api/reports/profit-loss?from=${from}&to=${to}${extra}`)
const bs = (to: string, extra = '', from = `${to.slice(0, 7)}-01`) => get<BalanceSheet>(`/api/reports/balance-sheet?from=${from}&to=${to}${extra}`)
const rowOf = (section: { rows: { id: number; totals: number[] }[] }, account: Account) => section.rows.find((row) => row.id === account.id)

// The fiscal year starts in July (2025-07-01 to 2026-06-30, then 2026-07-01 on); there are no closing entries.
beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2025-01-01', fiscalStartMonth: 7, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  bank = list.find((a) => a.type === 'bank')!
  expense = list.find((a) => a.type === 'expense')!
  income = list.find((a) => a.type === 'income')!
  capital = list.find((a) => a.type === 'equity' && !a.system_key)!
  retained = list.find((a) => a.system_key === 'retained_earnings')!
  await post('2025-08-10', [[cash, 5_000, 0], [capital, 0, 5_000]])
  await post('2025-09-03', [[cash, 2_000, 0], [income, 0, 2_000]])
  await post('2025-10-20', [[expense, 700, 0], [cash, 0, 700]])
  await post('2026-03-05', [[expense, 100, 0], [bank, 0, 100]])
  await post('2026-07-15', [[cash, 300, 0], [income, 0, 300]])
  await post('2026-07-20', [[cash, 50, 0], [retained, 0, 50]])
})

describe('profit and loss', () => {
  it('shows income, expense, and net profit of a fiscal year', async () => {
    const report = await pl('2025-07-01', '2026-06-30')
    expect(report.periods).toEqual([{ from: '2025-07-01', to: '2026-06-30' }])
    expect(report.total).toBe(false)
    expect(rowOf(report.income, income)!.totals).toEqual([2_000])
    expect(rowOf(report.expense, expense)!.totals).toEqual([800])
    expect(report.income.totals).toEqual([2_000])
    expect(report.grossProfit).toEqual([2_000])
    expect(report.operatingProfit).toEqual([1_200])
    expect(report.netProfit).toEqual([1_200])
  })

  it('counts only movements inside the period', async () => {
    const report = await pl('2026-03-01', '2026-03-31')
    expect(report.income.totals).toEqual([0])
    expect(report.expense.totals).toEqual([100])
    expect(report.netProfit).toEqual([-100])
  })

  it('adds the previous period or the same period last year as a second column', async () => {
    const previous = await pl('2026-01-01', '2026-03-31', '&compare=previous')
    expect(previous.periods).toEqual([{ from: '2026-01-01', to: '2026-03-31' }, { from: '2025-10-01', to: '2025-12-31' }])
    expect(previous.expense.totals).toEqual([100, 700])
    expect(previous.netProfit).toEqual([-100, -700])
    const lastYear = await pl('2025-09-01', '2025-09-30', '&compare=last_year')
    expect(lastYear.periods[1]).toEqual({ from: '2024-09-01', to: '2024-09-30' })
    expect(lastYear.netProfit).toEqual([2_000, 0])
  })

  it('shows the twelve months of the fiscal year and a Total column in monthly mode', async () => {
    const report = await pl('2026-03-01', '2026-03-31', '&compare=monthly')
    expect(report.total).toBe(true)
    expect(report.periods).toHaveLength(12)
    expect(report.periods[0]).toEqual({ from: '2025-07-01', to: '2025-07-31' })
    expect(report.periods[11]).toEqual({ from: '2026-06-01', to: '2026-06-30' })
    const incomeRow = rowOf(report.income, income)!
    expect(incomeRow.totals).toHaveLength(13)
    expect(incomeRow.totals[2]).toBe(2_000)
    expect(incomeRow.totals[12]).toBe(2_000)
    expect(rowOf(report.expense, expense)!.totals).toEqual([0, 0, 0, 700, 0, 0, 0, 0, 100, 0, 0, 0, 800])
    expect(report.netProfit[12]).toBe(1_200)
    expect(report.netProfit.slice(0, 12).reduce((a, b) => a + b, 0)).toBe(1_200)
  })

  it('leaves out zero rows on request', async () => {
    const all = await pl('2026-03-01', '2026-03-31')
    const hidden = await pl('2026-03-01', '2026-03-31', '&hide=1')
    expect(hidden.income.rows).toEqual([])
    expect(hidden.expense.rows.map((row) => row.id)).toEqual([expense.id])
    expect(all.income.rows.length).toBeGreaterThan(0)
  })

  it('refuses a bad period', async () => {
    expect((await call('/api/reports/profit-loss?from=2026-03-31&to=2026-03-01', { cookie })).status).toBe(400)
    expect((await call('/api/reports/profit-loss?from=2026-03-01', { cookie })).status).toBe(400)
  })
})

describe('balance sheet', () => {
  it('balances with Laba Tahun Berjalan computed inside the fiscal year', async () => {
    const report = await bs('2026-03-31')
    expect(rowOf(report.currentAsset, cash)!.totals).toEqual([6_300])
    expect(rowOf(report.currentAsset, bank)!.totals).toEqual([-100])
    expect(report.totalAssets).toEqual([6_200])
    expect(rowOf(report.equity, capital)!.totals).toEqual([5_000])
    expect(rowOf(report.equity, retained)!.totals).toEqual([0])
    expect(report.currentEarnings).toEqual([1_200])
    expect(report.equity.rows.at(-1)).toMatchObject({ name: 'Laba Tahun Berjalan', totals: [1_200] })
    expect(report.totalEquity).toEqual([6_200])
    expect(report.totalLiabilities).toEqual([0])
    expect(report.difference).toEqual([0])
    expect(report.periods).toEqual([{ from: '2025-07-01', to: '2026-03-31' }])
  })

  it('moves the profit of a finished year into Laba Ditahan', async () => {
    const report = await bs('2026-08-01')
    expect(rowOf(report.equity, retained)!.totals).toEqual([1_250])
    expect(report.currentEarnings).toEqual([300])
    expect(report.totalAssets).toEqual([6_550])
    expect(report.totalEquity).toEqual([6_550])
    expect(report.difference).toEqual([0])
  })

  it('balances at any date, with no closing entries (AC-F6-01)', async () => {
    for (const date of ['2025-01-01', '2025-08-10', '2025-09-30', '2025-12-31', '2026-06-30', '2026-07-01', '2026-07-31', '2026-12-31', '2027-07-01']) {
      expect((await bs(date)).difference, date).toEqual([0])
    }
  })

  it('follows a correction to a past year at once', async () => {
    await post('2025-11-01', [[expense, 200, 0], [cash, 0, 200]])
    const report = await bs('2026-08-01')
    expect(rowOf(report.equity, retained)!.totals).toEqual([1_050])
    expect(report.difference).toEqual([0])
  })

  it('agrees with the profit and loss: the year profit is the change in Laba Tahun Berjalan (AC-F6-02)', async () => {
    const profit = (await pl('2025-07-01', '2026-06-30')).netProfit[0]!
    const before = (await bs('2025-06-30')).currentEarnings[0]!
    const after = (await bs('2026-06-30')).currentEarnings[0]!
    expect(profit).toBe(1_200)
    expect(after - before).toBe(profit)
    expect((await bs('2026-06-30')).periods[0]!.from).toBe('2025-07-01')
  })

  it('compares with the end date of the previous period, and last year', async () => {
    const previous = await bs('2026-03-31', '&compare=previous')
    expect(previous.periods.map((period) => period.to)).toEqual(['2026-03-31', '2026-02-28'])
    expect(previous.currentEarnings).toEqual([1_200, 1_300])
    expect(previous.totalAssets).toEqual([6_200, 6_300])
    expect(previous.difference).toEqual([0, 0])
    const lastYear = await bs('2026-03-31', '&compare=last_year')
    expect(lastYear.periods.map((period) => period.to)).toEqual(['2026-03-31', '2025-03-31'])
    expect(lastYear.totalAssets).toEqual([6_200, 0])
  })

  it('shows each month end of the fiscal year in monthly mode, with no Total', async () => {
    const report = await bs('2026-03-31', '&compare=monthly')
    expect(report.total).toBe(false)
    expect(report.periods.map((period) => period.to).slice(0, 3)).toEqual(['2025-07-31', '2025-08-31', '2025-09-30'])
    expect(report.periods).toHaveLength(12)
    expect(report.difference).toEqual(Array(12).fill(0))
    expect(report.currentEarnings).toEqual([0, 0, 2_000, 1_300, 1_300, 1_300, 1_300, 1_300, 1_200, 1_200, 1_200, 1_200])
    expect(rowOf(report.currentAsset, cash)!.totals.slice(0, 4)).toEqual([0, 5_000, 7_000, 6_300])
  })

  it('leaves out zero rows on request, keeping Laba Tahun Berjalan when it has a value', async () => {
    const report = await bs('2026-03-31', '&hide=1')
    expect(report.currentAsset.rows.map((row) => row.id).sort()).toEqual([cash.id, bank.id].sort())
    expect(report.equity.rows.map((row) => row.name)).toContain('Laba Tahun Berjalan')
    expect(report.fixedAsset.rows).toEqual([])
    expect((await bs('2025-01-01', '&hide=1')).equity.rows).toEqual([])
  })
})

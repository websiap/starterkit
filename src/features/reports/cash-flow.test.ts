import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal, TrialBalance } from '../ledger/contract'
import type { CashFlow } from './contract'

let cookie: string
let cash: Account
let bank: Account
let expense: Account
let income: Account
let capital: Account
let prive: Account
let prepaid: Account
let equipment: Account
let payable: Account
let loan: Account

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
const flow = (from: string, to: string, extra = '') => get<CashFlow>(`/api/reports/cash-flow?from=${from}&to=${to}${extra}`)
const line = (list: CashFlow['operating'], account: Account) => list.find((item) => item.id === account.id)?.totals

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2025-01-01', fiscalStartMonth: 7, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const made = await call('/api/ledger/accounts', { method: 'POST', cookie, body: { code: '2-20000', name: 'Pinjaman Bank', type: 'long-term-liability', parentId: null, description: '' } })
  expect(made.status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  bank = list.find((a) => a.type === 'bank')!
  expense = list.find((a) => a.type === 'expense')!
  income = list.find((a) => a.type === 'income')!
  capital = list.find((a) => a.code === '3-10000')!
  prive = list.find((a) => a.code === '3-10100')!
  prepaid = list.find((a) => a.type === 'other-current-asset' && !a.system_key)!
  equipment = list.find((a) => a.type === 'fixed-asset')!
  payable = list.find((a) => a.type === 'other-current-liability')!
  loan = list.find((a) => a.type === 'long-term-liability')!
  await post('2025-08-10', [[cash, 10_000, 0], [capital, 0, 10_000]])
  await post('2025-09-03', [[cash, 3_000, 0], [income, 0, 3_000]])
  await post('2025-09-10', [[equipment, 4_000, 0], [cash, 0, 4_000]])
  await post('2025-10-01', [[prepaid, 600, 0], [cash, 0, 600]])
  await post('2025-10-20', [[expense, 700, 0], [cash, 0, 700]])
  await post('2025-11-05', [[cash, 500, 0], [payable, 0, 500]])
  await post('2025-12-01', [[bank, 2_000, 0], [loan, 0, 2_000]])
  await post('2026-01-15', [[prive, 300, 0], [cash, 0, 300]])
})

describe('cash flow', () => {
  it('starts from net profit and adds operating, investing, and financing', async () => {
    const report = await flow('2025-07-01', '2025-12-31')
    expect(report.netProfit).toEqual([2_300])
    expect(line(report.operating, prepaid)).toEqual([-600])
    expect(line(report.operating, payable)).toEqual([500])
    expect(report.operatingTotal).toEqual([2_200])
    expect(line(report.investing, equipment)).toEqual([-4_000])
    expect(report.investingTotal).toEqual([-4_000])
    expect(line(report.financing, capital)).toEqual([10_000])
    expect(line(report.financing, loan)).toEqual([2_000])
    expect(report.financingTotal).toEqual([12_000])
    expect(report.netChange).toEqual([10_200])
    expect(report.openingCash).toEqual([0])
    expect(report.closingCash).toEqual([10_200])
    expect(report.difference).toEqual([0])
  })

  it('leaves out accounts that did not move, and counts only the period', async () => {
    const report = await flow('2026-01-01', '2026-01-31')
    expect(report.netProfit).toEqual([0])
    expect(report.operating).toEqual([])
    expect(report.investing).toEqual([])
    expect(report.financing.map((item) => item.id)).toEqual([prive.id])
    expect(line(report.financing, prive)).toEqual([-300])
    expect(report.netChange).toEqual([-300])
    expect(report.openingCash).toEqual([10_200])
    expect(report.closingCash).toEqual([9_900])
  })

  it('has its closing cash equal to the cash and bank balances at the end date, for any period (AC-F6-03)', async () => {
    const ranges: [string, string][] = [['2025-07-01', '2026-06-30'], ['2025-10-15', '2025-11-30'], ['2025-09-03', '2025-09-03'], ['2025-01-01', '2025-06-30'], ['2026-02-01', '2026-02-28'], ['2025-12-02', '2026-01-14']]
    for (const [from, to] of ranges) {
      const report = await flow(from, to)
      const trial = await get<TrialBalance>(`/api/ledger/reports/trial-balance?from=${from}&to=${to}`)
      const onHand = trial.rows.filter((row) => row.type === 'cash' || row.type === 'bank')
      expect(report.closingCash[0], `${from}..${to}`).toBe(onHand.reduce((total, row) => total + row.closing, 0))
      expect(report.openingCash[0], `${from}..${to}`).toBe(onHand.reduce((total, row) => total + row.opening, 0))
      expect(report.difference).toEqual([0])
    }
  })

  it('compares with the previous period and the same period last year', async () => {
    const previous = await flow('2026-01-01', '2026-01-31', '&compare=previous')
    expect(previous.periods).toEqual([{ from: '2026-01-01', to: '2026-01-31' }, { from: '2025-12-01', to: '2025-12-31' }])
    expect(previous.netChange).toEqual([-300, 2_000])
    expect(previous.openingCash).toEqual([10_200, 8_200])
    expect(previous.closingCash).toEqual([9_900, 10_200])
    expect(previous.difference).toEqual([0, 0])
    const lastYear = await flow('2025-09-01', '2025-09-30', '&compare=last_year')
    expect(lastYear.periods[1]).toEqual({ from: '2024-09-01', to: '2024-09-30' })
    // September 2025: profit 3,000 less the equipment bought for 4,000.
    expect(lastYear.netChange).toEqual([-1_000, 0])
    expect(lastYear.openingCash).toEqual([10_000, 0])
    expect(lastYear.closingCash).toEqual([9_000, 0])
  })

  it('has no monthly mode: it counts as no comparison', async () => {
    const report = await flow('2025-07-01', '2025-12-31', '&compare=monthly')
    expect(report.comparison).toBe('none')
    expect(report.periods).toHaveLength(1)
  })

  it('refuses a bad period', async () => {
    expect((await call('/api/reports/cash-flow?from=2026-02-01&to=2026-01-01', { cookie })).status).toBe(400)
  })
})

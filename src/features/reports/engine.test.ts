import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal } from '../ledger/contract'
import { postEntries } from '../ledger/posting'
import { balancesByAccount, earnings, fiscalStartMonth, netProfit } from './engine'
import plugin from './plugin'

const db = () => env.DB.get(env.DB.idFromName('main'))
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => test(state.storage.sql))

let cookie: string
let cash: Account
let bank: Account
let expense: Account
let income: Account
let capital: Account
let retained: Account

const post = async (date: string, lines: [Account, number, number][]) => {
  const response = await call('/api/ledger/journals', { method: 'POST', cookie, body: { date, status: 'posted', lines: lines.map(([account, debit, credit]) => ({ accountId: account.id, debit, credit })) } })
  expect(response.status).toBe(201)
  return (await response.json<{ journal: Journal }>()).journal
}

// A fiscal year that starts in July: 2025-07-01 to 2026-06-30, then 2026-07-01 on.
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

describe('balancesByAccount', () => {
  it('gives the movement in each column and the balance at its end', () => inDb((sql) => {
    const columns = [{ from: '2025-09-01', to: '2025-09-30' }, { from: '2025-10-01', to: '2025-10-31' }]
    const balances = balancesByAccount(sql, columns)
    expect(balances.get(cash.id)).toEqual({ movement: [2_000, -700], balance: [7_000, 6_300] })
    expect(balances.get(income.id)).toEqual({ movement: [-2_000, 0], balance: [-2_000, -2_000] })
    expect(balances.get(expense.id)).toEqual({ movement: [0, 700], balance: [0, 700] })
    expect(balances.has(bank.id)).toBe(false)
  }))

  it('reads each column on its own, in any order, and counts entries on the boundary days', () => inDb((sql) => {
    const balances = balancesByAccount(sql, [{ from: '2025-10-20', to: '2025-10-20' }, { from: '2025-08-01', to: '2025-08-10' }])
    expect(balances.get(cash.id)).toEqual({ movement: [-700, 5_000], balance: [6_300, 5_000] })
    expect(balances.get(capital.id)).toEqual({ movement: [0, -5_000], balance: [-5_000, -5_000] })
  }))

  it('balances: every column sums to zero over all accounts', () => inDb((sql) => {
    const columns = [{ from: '2025-07-01', to: '2025-12-31' }, { from: '2026-01-01', to: '2026-06-30' }, { from: '2026-07-01', to: '2026-07-31' }]
    const all = [...balancesByAccount(sql, columns).values()]
    for (let column = 0; column < columns.length; column++) {
      expect(all.reduce((sum, entry) => sum + entry.movement[column]!, 0)).toBe(0)
      expect(all.reduce((sum, entry) => sum + entry.balance[column]!, 0)).toBe(0)
    }
  }))
})

describe('earnings', () => {
  it('computes the current year earnings from the fiscal year start, with no retained earnings yet', () => inDb((sql) => {
    expect(fiscalStartMonth(sql)).toBe(7)
    expect(earnings(sql, '2026-03-31', 7)).toEqual({ yearStart: '2025-07-01', retained: 0, prior: 0, current: 1_200 })
    expect(earnings(sql, '2025-09-30', 7)).toEqual({ yearStart: '2025-07-01', retained: 0, prior: 0, current: 2_000 })
  }))

  it('moves the profit of a finished year to retained earnings, plus the retained account balance', () => inDb((sql) => {
    expect(earnings(sql, '2026-08-01', 7)).toEqual({ yearStart: '2026-07-01', retained: 1_250, prior: 1_200, current: 300 })
    // The day before the new year starts, the old year is still the current one (the 50 is dated later).
    expect(earnings(sql, '2026-06-30', 7)).toEqual({ yearStart: '2025-07-01', retained: 0, prior: 0, current: 1_200 })
  }))

  it('follows a correction to a past year at once', async () => {
    await post('2025-11-01', [[expense, 200, 0], [cash, 0, 200]])
    await inDb((sql) => {
      expect(earnings(sql, '2026-08-01', 7)).toMatchObject({ retained: 1_050, current: 300 })
      expect(earnings(sql, '2026-03-31', 7)).toMatchObject({ current: 1_000 })
    })
  })

  it('uses calendar years when the fiscal year starts in January', () => inDb((sql) => {
    expect(earnings(sql, '2026-03-31', 1)).toEqual({ yearStart: '2026-01-01', retained: 1_300, prior: 1_300, current: -100 })
  }))

  it('sums net profit over any range', () => inDb((sql) => {
    expect(netProfit(sql, '2025-09-01', '2025-09-30')).toBe(2_000)
    expect(netProfit(sql, null, '2025-12-31')).toBe(1_300)
    expect(netProfit(sql, '2025-10-01', '2026-03-31')).toBe(-800)
  }))
})

describe('posted_at', () => {
  const entryTimes = (sql: SqlStorage, type: string, id: number) => sql.exec<{ posted_at: string | null }>('SELECT posted_at FROM ledger_entries WHERE source_type = ? AND source_id = ?', type, id).toArray().map((row) => row.posted_at)

  it('is set by postEntries and moves forward when the source is posted again', () => inDb((sql) => {
    const times = entryTimes(sql, 'journal', 1)
    expect(times).toHaveLength(2)
    expect(times[0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
    expect(new Set(times).size).toBe(1)
    sql.exec(`UPDATE ledger_entries SET posted_at = '2020-01-01T00:00:00.000Z'`)
    postEntries(sql, { type: 'journal', id: 1, date: '2025-08-10', currency: 'IDR', rate: '1' },
      [{ accountId: cash.id, debit: 5_000, credit: 0 }, { accountId: capital.id, debit: 0, credit: 5_000 }])
    expect(entryTimes(sql, 'journal', 1)[0]! > '2020-01-01T00:00:00.000Z').toBe(true)
    expect(entryTimes(sql, 'journal', 2)[0]).toBe('2020-01-01T00:00:00.000Z')
  }))

  it('is filled for older rows from their source, and left empty when the source is gone', () => inDb((sql) => {
    postEntries(sql, { type: 'bank_transaction', id: 999, date: '2025-08-11', currency: 'IDR', rate: '1' },
      [{ accountId: cash.id, debit: 10, credit: 0 }, { accountId: capital.id, debit: 0, credit: 10 }])
    sql.exec(`UPDATE journals SET updated_at = '2024-05-06T07:08:09.000Z' WHERE id = 1`)
    sql.exec('UPDATE ledger_entries SET posted_at = NULL')
    sql.exec(plugin.migrations![0]!.sql)
    expect(entryTimes(sql, 'journal', 1)).toEqual(['2024-05-06T07:08:09.000Z', '2024-05-06T07:08:09.000Z'])
    expect(entryTimes(sql, 'journal', 2)[0]).toBe(sql.exec<{ updated_at: string }>('SELECT updated_at FROM journals WHERE id = 2').one().updated_at)
    expect(entryTimes(sql, 'bank_transaction', 999)).toEqual([null, null])
  }))

  it('does not overwrite a row that already has a time', () => inDb((sql) => {
    sql.exec(`UPDATE ledger_entries SET posted_at = '2030-01-01T00:00:00.000Z' WHERE source_id = 1`)
    sql.exec(plugin.migrations![0]!.sql)
    expect(entryTimes(sql, 'journal', 1)[0]).toBe('2030-01-01T00:00:00.000Z')
  }))
})

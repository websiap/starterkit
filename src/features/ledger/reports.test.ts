import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, GeneralLedger, Journal, JournalReport, TrialBalance } from './contract'
import { postEntries } from './posting'

let cookie: string
let cash: Account
let bank: Account
let expense: Account
let income: Account
let capital: Account

const get = async <T>(path: string) => {
  const response = await call(path, { cookie })
  expect(response.status, path).toBe(200)
  return response.json<T>()
}
const post = async (date: string, lines: [Account, number, number][], status = 'posted') => {
  const response = await call('/api/ledger/journals', { method: 'POST', cookie, body: { date, status, lines: lines.map(([account, debit, credit]) => ({ accountId: account.id, debit, credit })) } })
  expect(response.status).toBe(201)
  return (await response.json<{ journal: Journal }>()).journal
}
const tb = (from: string, to: string, zero = false) => get<TrialBalance>(`/api/ledger/reports/trial-balance?from=${from}&to=${to}${zero ? '&zero=1' : ''}`)
const sum = (rows: TrialBalance['rows'], key: 'debit' | 'credit' | 'opening' | 'closing') => rows.reduce((total, row) => total + row[key], 0)

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  bank = list.find((a) => a.type === 'bank')!
  expense = list.find((a) => a.type === 'expense')!
  income = list.find((a) => a.type === 'income')!
  capital = list.find((a) => a.type === 'equity' && !a.system_key)!
  await call('/api/ledger/opening-balances', { method: 'PUT', cookie, body: { version: null, lines: [{ accountId: bank.id, debit: 10_000 }] } })
  await post('2026-01-10', [[cash, 5_000, 0], [capital, 0, 5_000]])
  await post('2026-02-03', [[cash, 2_000, 0], [income, 0, 2_000]])
  await post('2026-02-20', [[expense, 700, 0], [cash, 0, 700]])
  await post('2026-03-05', [[expense, 100, 0], [bank, 0, 100]])
  await post('2026-02-25', [[expense, 999, 0], [cash, 0, 1]], 'draft')
})

describe('trial balance', () => {
  it('has opening, movements, and closing per account; debits equal credits; drafts and empty accounts are left out', async () => {
    const report = await tb('2026-02-01', '2026-02-28')
    const row = (account: Account) => report.rows.find((r) => r.account_id === account.id)
    expect(row(cash)).toMatchObject({ opening: 5_000, debit: 2_000, credit: 700, closing: 6_300 })
    expect(row(bank)).toMatchObject({ opening: 10_000, debit: 0, credit: 0, closing: 10_000 })
    expect(row(expense)).toMatchObject({ opening: 0, debit: 700, credit: 0, closing: 700 })
    expect(sum(report.rows, 'debit')).toBe(sum(report.rows, 'credit'))
    expect(sum(report.rows, 'opening')).toBe(0)
    expect(sum(report.rows, 'closing')).toBe(0)
    expect(report.rows.every((r) => r.opening || r.debit || r.credit || r.closing)).toBe(true)
    expect((await tb('2026-02-01', '2026-02-28', true)).rows.length).toBeGreaterThan(report.rows.length)
  })

  it('AC-F1-02: before and after editing a journal it differs exactly by the change', async () => {
    const journal = await post('2026-02-21', [[expense, 300, 0], [cash, 0, 300]])
    const before = await tb('2026-01-01', '2026-12-31')
    await call(`/api/ledger/journals/${journal.id}`, { method: 'PUT', cookie, body: { date: '2026-02-21', status: 'posted', version: 1,
      lines: [{ accountId: expense.id, debit: 450, credit: 0 }, { accountId: bank.id, debit: 0, credit: 450 }] } })
    const after = await tb('2026-01-01', '2026-12-31')
    const change = (account: Account) => (after.rows.find((r) => r.account_id === account.id)?.closing ?? 0) - (before.rows.find((r) => r.account_id === account.id)?.closing ?? 0)
    expect([change(expense), change(cash), change(bank)]).toEqual([150, 300, -450])
    expect(sum(after.rows, 'debit')).toBe(sum(after.rows, 'credit'))
  })

  it('refuses a missing or reversed period', async () => {
    expect((await call('/api/ledger/reports/trial-balance?from=2026-02-01', { cookie })).status).toBe(400)
    expect((await call('/api/ledger/reports/trial-balance?from=2026-03-01&to=2026-02-01', { cookie })).status).toBe(400)
  })
})

describe('general ledger', () => {
  it("AC-F1-06: each account's closing equals its trial balance closing, and the running balance ends there", async () => {
    const period = 'from=2026-02-01&to=2026-03-31'
    const ledger = await get<GeneralLedger>(`/api/ledger/reports/general-ledger?${period}`)
    const balance = await get<TrialBalance>(`/api/ledger/reports/trial-balance?${period}`)
    expect(ledger.accounts.map((a) => a.account_id).sort()).toEqual(balance.rows.map((r) => r.account_id).sort())
    for (const account of ledger.accounts) {
      const row = balance.rows.find((r) => r.account_id === account.account_id)!
      expect(account.closing).toBe(row.closing)
      expect(account.lines.at(-1)?.balance ?? account.opening).toBe(account.closing)
      expect(account.opening + account.lines.reduce((total, line) => total + line.debit - line.credit, 0)).toBe(account.closing)
    }
    const cashLedger = ledger.accounts.find((a) => a.account_id === cash.id)!
    expect(cashLedger.lines.map((l) => [l.date, l.number, l.debit, l.credit, l.balance])).toEqual([['2026-02-03', 'JU-00002', 2_000, 0, 7_000], ['2026-02-20', 'JU-00003', 0, 700, 6_300]])
  })

  it('shows one account, even with nothing in the period', async () => {
    const one = await get<GeneralLedger>(`/api/ledger/reports/general-ledger?from=2026-03-01&to=2026-03-31&account=${cash.id}`)
    expect(one.accounts).toEqual([expect.objectContaining({ account_id: cash.id, opening: 6_300, closing: 6_300, lines: [] })])
    const opening = await get<GeneralLedger>(`/api/ledger/reports/general-ledger?from=2026-01-01&to=2026-01-31&account=${bank.id}`)
    expect(opening.accounts[0]!.lines.map((l) => [l.source_type, l.number])).toEqual([['opening', 'SALDO-AWAL']])
  })
})

describe('general ledger filters', () => {
  const gl = (query: string) => get<GeneralLedger>(`/api/ledger/reports/general-ledger?${query}`)
  const FEB = 'from=2026-02-01&to=2026-02-28'
  const closing = (ledger: GeneralLedger, account: Account) => ledger.accounts.find((a) => a.account_id === account.id)

  it('lists the chosen accounts only, in code order, even with nothing in them', async () => {
    const ledger = await gl(`${FEB}&account=${bank.id},${cash.id},${capital.id}`)
    expect(ledger.accounts.map((a) => a.account_id)).toEqual([cash, bank, capital].sort((a, b) => a.code.localeCompare(b.code)).map((a) => a.id))
    expect(closing(ledger, cash)).toMatchObject({ opening: 5_000, debit: 2_000, credit: 700, closing: 6_300 })
    expect(closing(ledger, bank)).toMatchObject({ opening: 10_000, closing: 10_000, lines: [] })
  })

  it('limits to source types, and the balances count only those entries', async () => {
    const opening = await gl(`${FEB}&source=opening`)
    // The opening balance journal also holds its balancing line on the opening equity account.
    expect(opening.accounts.map((a) => a.code)).toEqual(['1-10002', '3-30000'])
    expect(closing(opening, bank)).toMatchObject({ opening: 10_000, closing: 10_000 })
    const journals = await gl(`${FEB}&source=journal`)
    expect(closing(journals, bank)).toBeUndefined()
    // Cash before February came from journal JU-00001 only: 5,000; the running balance follows the filter.
    expect(closing(journals, cash)).toMatchObject({ opening: 5_000, closing: 6_300 })
    const both = await gl(`${FEB}&source=journal,opening`)
    const all = await gl(FEB)
    expect(both.accounts.map((a) => [a.account_id, a.closing])).toEqual(all.accounts.map((a) => [a.account_id, a.closing]))
    expect((await gl(`${FEB}&source=invoice`)).accounts).toEqual([])
  })

  it("limits to a contact: the entries that name it and everything else its documents posted", async () => {
    const made = await call('/api/contacts', { method: 'POST', cookie, body: { kind: 'customer', displayName: 'PT Langganan' } })
    expect(made.status).toBe(201)
    const customer = (await made.json<{ contact: { id: number } }>()).contact
    const other = (await (await call('/api/contacts', { method: 'POST', cookie, body: { kind: 'customer', displayName: 'CV Lain' } })).json<{ contact: { id: number } }>()).contact
    // Manual journals carry no contact on their lines; a document does (here posted straight through postEntries).
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => postEntries(state.storage.sql, { type: 'journal', id: 900, date: '2026-03-20', currency: 'IDR', rate: '1' },
      [{ accountId: expense.id, debit: 55, credit: 0, contactId: customer.id }, { accountId: cash.id, debit: 0, credit: 55 }]))
    const ledger = await gl(`from=2026-03-01&to=2026-03-31&contact=${customer.id}`)
    expect(ledger.accounts.map((a) => [a.account_id, a.opening, a.debit, a.credit, a.closing]).sort()).toEqual([[cash.id, 0, 0, 55, -55], [expense.id, 0, 55, 0, 55]].sort())
    expect(ledger.accounts.flatMap((a) => a.lines).length).toBe(2)
    expect((await gl(`from=2026-03-01&to=2026-03-31&contact=${other.id}`)).accounts).toEqual([])
    // Combined with accounts and source types.
    const narrow = await gl(`from=2026-03-01&to=2026-03-31&contact=${customer.id}&account=${cash.id}&source=journal`)
    expect(narrow.accounts.map((a) => [a.account_id, a.closing])).toEqual([[cash.id, -55]])
  })

  it('refuses a bad account, contact, or source', async () => {
    for (const query of ['account=abc', 'account=1,0', 'contact=x', 'source=Faktur!', `account=${Array.from({ length: 51 }, (_, i) => i + 1).join(',')}`]) {
      expect((await call(`/api/ledger/reports/general-ledger?${FEB}&${query}`, { cookie })).status, query).toBe(400)
    }
  })
})

describe('journal report', () => {
  it('lists each posted source in the period with its balanced entries', async () => {
    const report = await get<JournalReport>('/api/ledger/reports/journal?from=2026-02-01&to=2026-02-28')
    expect(report.sources.map((s) => [s.date, s.number])).toEqual([['2026-02-03', 'JU-00002'], ['2026-02-20', 'JU-00003']])
    for (const source of report.sources) expect(source.lines.reduce((t, l) => t + l.debit, 0)).toBe(source.lines.reduce((t, l) => t + l.credit, 0))
  })
})

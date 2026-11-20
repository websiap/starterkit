import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '../contacts/contract'
import type { Account } from '../ledger/contract'
import type { Dashboard } from './contract'
import { dashboard } from './dashboard'

let cookie: string
let accounts: Account[]
const account = (code: string) => accounts.find((a) => a.code === code)!
const ok = async <T = Record<string, unknown>>(path: string, body: unknown) => { const response = await call(path, { method: 'POST', cookie, body }); expect(response.status, `${path} ${JSON.stringify(body)}`).toBe(201); return response.json<T>() }
// Noon in Jakarta on 15 March 2026: "today" is that date in the books' time zone.
const NOW = new Date('2026-03-15T05:00:00Z')
const read = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => dashboard(state.storage.sql, NOW)) as Promise<Dashboard>
const journal = (date: string, debit: Account, credit: Account, amount: number) => ok('/api/ledger/journals', { date, status: 'posted', lines: [{ accountId: debit.id, debit: amount, credit: 0 }, { accountId: credit.id, debit: 0, credit: amount }] })

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2025-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
})

describe('dashboard', () => {
  it('has profit this month against last month, and twelve months of income and expense up to this one', async () => {
    const cash = account('1-10001')
    await journal('2025-03-10', cash, account('4-10000'), 999) // outside: before the twelve months
    await journal('2025-04-10', cash, account('4-10000'), 1_000)
    await journal('2026-02-05', cash, account('4-10000'), 5_000)
    await journal('2026-02-20', account('6-10100'), cash, 1_200)
    await journal('2026-03-02', cash, account('4-20000'), 800) // other income counts as income
    await journal('2026-03-09', account('5-10000'), cash, 300) // cost of sales
    await journal('2026-03-28', account('7-10200'), cash, 100) // other expense, later this month
    await journal('2026-04-01', cash, account('4-10000'), 77) // next month: not shown
    const result = await read()
    expect(result.today).toBe('2026-03-15')
    expect(result.profit).toEqual({ thisMonth: 800 - 300 - 100, lastMonth: 5_000 - 1_200, thisPeriod: { from: '2026-03-01', to: '2026-03-31' }, lastPeriod: { from: '2026-02-01', to: '2026-02-28' } })
    expect(result.months).toHaveLength(12)
    expect(result.months[0]).toEqual({ month: '2025-04', income: 1_000, expense: 0 })
    expect(result.months[10]).toEqual({ month: '2026-02', income: 5_000, expense: 1_200 })
    expect(result.months[11]).toEqual({ month: '2026-03', income: 800, expense: 400 })
    expect(result.months.slice(1, 10).every((month) => month.income === 0 && month.expense === 0)).toBe(true)
  })

  it('lists open invoices and bills due in the next seven days, five at most, and counts them', async () => {
    const customer = (await ok<{ contact: Contact }>('/api/contacts', { kind: 'customer', displayName: 'PT Pelanggan' })).contact
    const vendor = (await ok<{ contact: Contact }>('/api/contacts', { kind: 'vendor', displayName: 'PT Pemasok' })).contact
    const invoice = (date: string, dueDate: string, price: number, status = 'posted') => ok<{ invoice: { id: number } }>('/api/invoices', { contactId: customer.id, date, dueDate, status,
      lines: [{ accountId: account('4-10000').id, description: 'Jasa', quantity: 1000, unitPrice: price }] })
    await invoice('2026-03-01', '2026-03-10', 111) // overdue: not here
    await invoice('2026-03-01', '2026-03-15', 222) // due today
    await invoice('2026-03-01', '2026-03-22', 333) // the last day
    await invoice('2026-03-01', '2026-03-23', 444) // too far
    await invoice('2026-03-01', '2026-03-18', 555, 'draft') // a draft is not open
    for (const day of ['16', '17', '18', '19']) await invoice('2026-03-02', `2026-03-${day}`, 1_000 + Number(day))
    const billed = await ok<{ bill: { id: number } }>('/api/bills', { contactId: vendor.id, date: '2026-03-02', dueDate: '2026-03-20', status: 'posted', lines: [{ accountId: account('6-10500').id, description: 'Bahan', quantity: 1000, unitPrice: 700 }] })
    const result = await read()
    // Six invoices fall due from 15 to 22 March (15, 16, 17, 18, 19, 22); the five earliest are listed.
    expect(result.dueSoon.invoiceCount).toBe(6)
    expect(result.dueSoon.invoices.map((item) => [item.due_date, item.balance])).toEqual([['2026-03-15', 222], ['2026-03-16', 1_016], ['2026-03-17', 1_017], ['2026-03-18', 1_018], ['2026-03-19', 1_019]])
    expect(result.dueSoon.invoices[0]).toMatchObject({ contact_name: 'PT Pelanggan' })
    expect(result.dueSoon.billCount).toBe(1)
    expect(result.dueSoon.bills).toEqual([{ id: billed.bill.id, number: expect.any(String), contact_name: 'PT Pemasok', due_date: '2026-03-20', balance: 700 }])
  })

  it('lists the ten sources posted last, newest first, an edit counting as posted again', async () => {
    const cash = account('1-10001')
    const first = await ok<{ journal: { id: number; number: string; version: number } }>('/api/ledger/journals', { date: '2026-01-05', status: 'posted', lines: [{ accountId: cash.id, debit: 50, credit: 0 }, { accountId: account('4-10000').id, debit: 0, credit: 50 }] })
    for (let day = 10; day < 21; day++) await journal(`2026-02-${day}`, cash, account('4-10000'), day)
    expect((await read()).recent).toHaveLength(10)
    // Editing the first journal posts it again: it is the newest.
    const edit = await call(`/api/ledger/journals/${first.journal.id}`, { method: 'PUT', cookie, body: { version: first.journal.version, date: '2026-01-05', status: 'posted', lines: [{ accountId: cash.id, debit: 60, credit: 0 }, { accountId: account('4-10000').id, debit: 0, credit: 60 }] } })
    expect(edit.status).toBe(200)
    const result = await read()
    expect(result.recent).toHaveLength(10)
    expect(result.recent[0]).toMatchObject({ source_type: 'journal', source_id: first.journal.id, number: first.journal.number, date: '2026-01-05', amount: 60 })
    expect(new Set(result.recent.map((item) => `${item.source_type}:${item.source_id}`)).size).toBe(10)
    const times = result.recent.map((item) => item.posted_at)
    expect([...times].sort().reverse()).toEqual(times)
  })

  it('is served at /api/reports/dashboard', async () => {
    const response = await call('/api/reports/dashboard', { cookie })
    expect(response.status).toBe(200)
    expect(await response.json<Dashboard>()).toMatchObject({ months: expect.any(Array), recent: expect.any(Array) })
    expect((await call('/api/reports/dashboard')).status).toBe(401)
  })
})

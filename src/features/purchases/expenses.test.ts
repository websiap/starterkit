import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { ListPage } from '@/features/list/contract'
import { parseExpense, type Expense, type ExpenseSummary } from './contract'

type Body = { error?: string; field?: string; expense?: Expense; deleted?: boolean }

let cookie: string
let accounts: Account[]
let taxes: TaxRate[]
let cash: Account
let bank: Account
let supplies: Account
let shipping: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: supplies.id, description: 'Listrik', amount: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ date: '2026-02-12', paymentAccountId: cash.id, lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/expenses', 'POST', form(over))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=expense&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const newVendor = async (displayName = 'PT Listrik') => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName })).body.contact

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  cash = accounts.find((a) => a.type === 'cash')!
  bank = accounts.find((a) => a.type === 'bank')!
  supplies = account('6-10000')
  shipping = account('6-11000')
})

describe('recording an expense', () => {
  it('numbers it, debits the cost account, and credits the cash account', async () => {
    const { status, body } = await create({ reference: 'STRUK-1' })
    expect(status).toBe(201)
    const expense = body.expense!
    expect(expense).toMatchObject({ number: 'BY-00001', total: 100_000, subtotal: 100_000, tax_total: 0, reference: 'STRUK-1', contact_id: null, contact_name: null, version: 1, currency_code: 'IDR', payment_account_name: `${cash.code} ${cash.name}` })
    expect(expense.lines).toEqual([expect.objectContaining({ line_no: 1, description: 'Listrik', account_code: '6-10000', amount: 100_000 })])
    expect((await entriesOf(expense.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 0, 100_000], ['6-10000', 100_000, 0]])
  })

  it('posts inclusive PPN to PPN Masukan and the net to its account, balanced (AC-F4-03)', async () => {
    const { body } = await create({ pricesIncludeTax: true, lines: [line({ amount: 111_000, taxRateId: tax('PPN11').id })] })
    const expense = body.expense!
    expect(expense).toMatchObject({ prices_include_tax: true, subtotal: 111_000, tax_total: 11_000, total: 111_000 })
    expect(expense.totals).toMatchObject({ netTotal: 100_000, taxTotal: 11_000, total: 111_000, groups: [{ rate: 1100, base: 100_000, tax: 11_000 }] })
    const entries = await entriesOf(expense.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 0, 111_000], ['6-10000', 100_000, 0], ['1-10300', 11_000, 0]])
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
  })

  it('adds the tax on top when prices are exclusive, with several lines, accounts, and rates', async () => {
    const { body } = await create({ paymentAccountId: bank.id, lines: [line({ amount: 100_000, taxRateId: tax('PPN11').id }), line({ accountId: shipping.id, description: 'Kirim', amount: 200_000, taxRateId: tax('PPN12').id }), line({ amount: 50_000 })] })
    const expense = body.expense!
    expect(expense).toMatchObject({ subtotal: 350_000, tax_total: 35_000, total: 385_000 })
    const entries = await entriesOf(expense.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([
      [bank.code, 0, 385_000], ['6-10000', 100_000, 0], ['6-11000', 200_000, 0], ['6-10000', 50_000, 0], ['1-10300', 11_000, 0], ['1-10300', 24_000, 0],
    ])
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
  })

  it('names a payee without owing anything, and leaves the payee\'s balance alone', async () => {
    const payee = await newVendor()
    const expense = (await create({ contactId: payee.id })).body.expense!
    expect(expense).toMatchObject({ contact_id: payee.id, contact_name: 'PT Listrik' })
    expect((await entriesOf(expense.id)).every((e) => e.account_code !== '2-10100')).toBe(true)
    expect((await send<Contact>(`/api/contacts/${payee.id}`)).body.balance).toBe(0)
    // A payee with an expense cannot be deleted, only deactivated.
    expect((await send<Contact>(`/api/contacts/${payee.id}`)).body.used).toBeGreaterThan(0)
  })

  it('takes a typed number once, and refuses a repeat', async () => {
    expect((await create({ number: 'KAS-OUT-1' })).body.expense).toMatchObject({ number: 'KAS-OUT-1' })
    expect(await create({ number: 'KAS-OUT-1' })).toMatchObject({ status: 400, body: { field: 'number' } })
  })
})

describe('what an expense refuses', () => {
  it('a payment account that is not cash or bank, a customer or inactive payee, a sales-only tax, an unknown account, and changes nothing', async () => {
    expect(await create({ paymentAccountId: supplies.id })).toMatchObject({ status: 400, body: { field: 'paymentAccountId' } })
    expect(await create({ paymentAccountId: 99999 })).toMatchObject({ status: 400, body: { field: 'paymentAccountId' } })
    const customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Pelanggan' })).body.contact
    expect(await create({ contactId: customer.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const idle = await newVendor('Tidur')
    expect((await send(`/api/contacts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await create({ contactId: idle.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const out = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Keluaran', code: 'KL', rate: 500, kind: 'output' })).body.taxRate
    expect(await create({ lines: [line({ taxRateId: out.id })] })).toMatchObject({ status: 400, body: { field: 'lines.0.taxRateId' } })
    expect(await create({ lines: [line(), line({ accountId: 99999 })] })).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
    const parent = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90000', name: 'Beban Induk', type: 'expense', parentId: null, description: '' })).body.account
    await send('/api/ledger/accounts', 'POST', { code: '6-90100', name: 'Beban Anak', type: 'expense', parentId: parent.id, description: '' })
    expect(await create({ lines: [line(), line({ accountId: parent.id })] })).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
    await inDb((sql) => {
      expect(sql.exec('SELECT count(*) AS n FROM expenses').one().n).toBe(0)
      expect(sql.exec('SELECT count(*) AS n FROM expense_lines').one().n).toBe(0)
    })
    expect((await create()).body.expense!.number).toBe('BY-00001')
  })

  it('an inactive cash account, a locked date, and a date before the books start', async () => {
    const idle = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-90000', name: 'Kas Kecil', type: 'cash', parentId: null, description: '' })).body.account
    expect((await send(`/api/ledger/accounts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await create({ paymentAccountId: idle.id })).toMatchObject({ status: 400, body: { field: 'paymentAccountId' } })
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-12', reason: '' })).status).toBe(200)
    expect(await create({ date: '2026-02-12' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await create({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
  })

  it('a form with no lines, an amount of zero, or the wrong shape', () => {
    const good = { date: '2026-02-12', paymentAccountId: 1, lines: [{ accountId: 2, description: 'x', amount: 10 }] }
    expect(parseExpense(good)).toMatchObject({ lines: [{ accountId: 2, description: 'x', amount: 10, taxRateId: null }], pricesIncludeTax: false, contactId: null })
    expect(parseExpense({ ...good, lines: [] })).toMatchObject({ field: 'lines' })
    expect(parseExpense({ ...good, lines: [{ accountId: 2, amount: 0 }] })).toMatchObject({ field: 'lines.0.amount' })
    expect(parseExpense({ ...good, lines: [{ accountId: 0, amount: 5 }] })).toMatchObject({ field: 'lines.0.accountId' })
    expect(parseExpense({ ...good, lines: [{ accountId: 2, amount: 1.5 }] })).toMatchObject({ field: 'lines.0.amount' })
    expect(parseExpense({ ...good, lines: [{ accountId: 2, amount: 5, taxRateId: 'x' }] })).toMatchObject({ field: 'lines.0.taxRateId' })
    expect(parseExpense({ ...good, date: '2026-13-40' })).toMatchObject({ field: 'date' })
    expect(parseExpense({ ...good, paymentAccountId: 'x' })).toMatchObject({ field: 'paymentAccountId' })
    expect(parseExpense({ ...good, pricesIncludeTax: 'ya' })).toMatchObject({ field: 'pricesIncludeTax' })
    expect(parseExpense({ ...good, lines: Array.from({ length: 501 }, () => good.lines[0]) })).toMatchObject({ field: 'lines' })
  })
})

describe('changing and listing expenses', () => {
  it('replaces the entries and lines on an edit, and refuses a stale version', async () => {
    const expense = (await create()).body.expense!
    const edited = (await send(`/api/expenses/${expense.id}`, 'PUT', form({ version: expense.version, paymentAccountId: bank.id, pricesIncludeTax: true, lines: [line({ amount: 55_500, taxRateId: tax('PPN11').id }), line({ accountId: shipping.id, amount: 20_000 })] }))).body.expense!
    expect(edited).toMatchObject({ number: expense.number, version: 2, total: 75_500, tax_total: 5_500 })
    expect(edited.lines).toHaveLength(2)
    expect((await entriesOf(expense.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[bank.code, 0, 75_500], ['6-10000', 50_000, 0], ['6-11000', 20_000, 0], ['1-10300', 5_500, 0]])
    expect(await send(`/api/expenses/${expense.id}`, 'PUT', form({ version: 1 }))).toMatchObject({ status: 409 })
    expect((await send(`/api/expenses/${expense.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/expenses/999', 'PUT', form({ version: 1 }))).status).toBe(404)
  })

  it('deletes with its lines and entries, also refusing a locked one', async () => {
    const expense = (await create()).body.expense!
    const later = (await create({ date: '2026-03-01' })).body.expense!
    expect((await send(`/api/expenses/${later.id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect((await send(`/api/expenses/${later.id}`)).status).toBe(404)
    expect(await entriesOf(later.id)).toEqual([])
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-20', reason: '' })).status).toBe(200)
    expect(await send(`/api/expenses/${expense.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await send('/api/expenses/abc', 'DELETE')).status).toBe(400)
  })

  it('lists by payee, text, dates, and sort', async () => {
    const payee = await newVendor()
    const a = (await create({ contactId: payee.id, reference: 'STRUK-A', date: '2026-02-01' })).body.expense!
    const b = (await create({ date: '2026-03-01', lines: [line({ amount: 30_000 })] })).body.expense!
    const c = (await create({ date: '2026-03-15', paymentAccountId: bank.id, lines: [line({ amount: 70_000 })] })).body.expense!
    const list = async (q: string) => (await send<ListPage<ExpenseSummary>>(`/api/expenses${q}`)).body
    expect((await list('')).items.map((x) => x.id)).toEqual([c.id, b.id, a.id])
    expect((await list(`?contact=${payee.id}`)).items.map((x) => x.id)).toEqual([a.id])
    expect((await list('?q=struk')).items.map((x) => x.id)).toEqual([a.id])
    expect((await list('?q=listrik')).items.map((x) => x.id)).toEqual([a.id])
    expect((await list('?from=2026-03-01&to=2026-03-31')).total).toBe(2)
    expect((await list('?sort=total')).items.map((x) => x.total)).toEqual([30_000, 70_000, 100_000])
    expect((await list('')).items.find((x) => x.id === c.id)).toMatchObject({ payment_account_name: `${bank.code} ${bank.name}` })
  })
})

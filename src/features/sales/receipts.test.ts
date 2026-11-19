import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, JournalReport, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { ListPage } from '@/features/list/contract'
import type { Receipt, ReceiptSummary } from './contract'

type Body = { error?: string; field?: string; receipt?: Receipt; deleted?: boolean }

let cookie: string
let customer: Contact
let service: Account
let cash: Account
let bank: Account
let taxes: TaxRate[]

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: service.id, description: 'Jasa konsultasi', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ date: '2026-02-10', depositAccountId: cash.id, lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/receipts', 'POST', form(over))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=sales_receipt&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  service = accounts.find((a) => a.code === '4-10000')!
  cash = accounts.find((a) => a.type === 'cash')!
  bank = accounts.find((a) => a.type === 'bank')!
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya' })).body.contact
})

describe('saving a sales receipt', () => {
  it('debits the cash account and credits income and tax, with no receivable and no customer on the entries', async () => {
    const { status, body } = await create({ contactId: customer.id, lines: [line({ taxRateId: tax('PPN11').id })], reference: 'KASIR-1' })
    expect(status).toBe(201)
    const receipt = body.receipt!
    expect(receipt).toMatchObject({ number: 'KW-00001', total: 111_000, contact_name: 'PT Maju Jaya', deposit_account_id: cash.id, reference: 'KASIR-1', version: 1, currency_code: 'IDR' })
    expect(receipt.totals).toMatchObject({ netTotal: 100_000, taxTotal: 11_000, total: 111_000, groups: [{ rate: 1100, base: 100_000, tax: 11_000 }] })
    expect((await entriesOf(receipt.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 111_000, 0], ['4-10000', 0, 100_000], ['2-10200', 0, 11_000]])
    await inDb((sql) => {
      expect(sql.exec("SELECT count(*) AS n FROM ledger_entries WHERE source_type = 'sales_receipt' AND contact_id IS NOT NULL").one().n).toBe(0)
      expect(sql.exec("SELECT count(*) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE e.source_type = 'sales_receipt' AND a.type = 'accounts-receivable'").one().n).toBe(0)
    })
    expect((await send<Contact>(`/api/contacts/${customer.id}`)).body.balance).toBe(0)
  })

  it('does not need a customer: a walk-in buyer', async () => {
    const receipt = (await create({ depositAccountId: bank.id })).body.receipt!
    expect(receipt).toMatchObject({ contact_id: null, contact_name: null, deposit_account_id: bank.id })
    expect((await entriesOf(receipt.id))[0]).toMatchObject({ account_code: bank.code, debit: 100_000 })
  })

  it('applies a document discount, inclusive prices, and an adjustment like an invoice, and balances (AC-01)', async () => {
    const receipt = (await create({ pricesIncludeTax: true, discountValue: 500, adjustment: -7, lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id }), line({ unitPrice: 224_000, taxRateId: tax('PPN12').id })] })).body.receipt!
    const entries = await entriesOf(receipt.id)
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
    expect(entries[0]).toMatchObject({ account_code: cash.code, debit: receipt.total })
    expect(entries.find((e) => e.account_code === '4-10200')).toMatchObject({ debit: receipt.discount_total })
    expect(entries.find((e) => e.account_code === '7-10100')).toMatchObject({ debit: 7 })
  })

  it('refuses what is wrong and says which field', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
    const unpaid = accounts_receivable()
    expect(await create({ contactId: vendor.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ depositAccountId: service.id })).toMatchObject({ body: { field: 'depositAccountId', error: 'Rekening penerima harus akun kas atau bank.' } })
    expect(await create({ depositAccountId: await unpaid })).toMatchObject({ body: { field: 'depositAccountId' } })
    expect(await create({ depositAccountId: 99_999 })).toMatchObject({ body: { field: 'depositAccountId' } })
    expect(await create({ lines: [line({ accountId: 999 })] })).toMatchObject({ body: { field: 'lines.0.accountId' } })
    expect(await create({ lines: [] })).toMatchObject({ status: 400, body: { field: 'lines' } })
    expect((await send<ListPage<ReceiptSummary>>('/api/receipts')).body.total).toBe(0)
  })

  it('rolls back everything and the number when posting refuses (AC-02)', async () => {
    await send(`/api/ledger/accounts/${cash.id}/active`, 'POST', { active: false })
    expect(await create()).toMatchObject({ status: 400, body: { field: 'depositAccountId' } })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM sales_receipt_lines').one().n).toBe(0))
    expect((await create({ depositAccountId: bank.id })).body.receipt!.number).toBe('KW-00001')
  })

  it('refuses dates before the books start and on or before the lock date, on create, edit, and delete (AC-05)', async () => {
    expect(await create({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    const receipt = (await create()).body.receipt!
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })
    expect(await create({ date: '2026-02-28' })).toMatchObject({ body: { field: 'date' } })
    expect(await send(`/api/receipts/${receipt.id}`, 'PUT', form({ version: 1, date: '2026-03-05' }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/receipts/${receipt.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await create({ date: '2026-03-01' })).status).toBe(201)
  })

  it('numbers in sequence, takes a typed number, and shows it in the journal report', async () => {
    const first = (await create()).body.receipt!
    expect((await create({ number: 'KW-00002' })).body.receipt!.number).toBe('KW-00002')
    expect((await create()).body.receipt!.number).toBe('KW-00003')
    expect(await create({ number: 'KW-00001' })).toMatchObject({ status: 400, body: { field: 'number' } })
    const report = (await send<JournalReport>('/api/ledger/reports/journal?from=2026-02-01&to=2026-02-28')).body
    expect(report.sources).toContainEqual(expect.objectContaining({ source_type: 'sales_receipt', source_id: first.id, number: 'KW-00001' }))
  })

  it('makes the customer and the items it names undeletable', async () => {
    const item = (await send<{ item: { id: number } }>('/api/items', 'POST', { kind: 'service', name: 'Konsultasi', sellable: true, purchasable: false, sellPrice: 100_000, sellAccountId: service.id })).body.item
    await create({ contactId: customer.id, lines: [line({ itemId: item.id })] })
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/items/${item.id}`, 'DELETE')).status).toBe(400)
  })
})

describe('editing, deleting, and listing', () => {
  it('re-posts when edited, refuses a stale version, and removes the entries when deleted', async () => {
    const receipt = (await create()).body.receipt!
    const edited = (await send(`/api/receipts/${receipt.id}`, 'PUT', form({ version: 1, depositAccountId: bank.id, lines: [line({ unitPrice: 250_000 })] }))).body.receipt!
    expect(edited).toMatchObject({ total: 250_000, version: 2, number: 'KW-00001', deposit_account_id: bank.id })
    expect((await entriesOf(receipt.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[bank.code, 250_000, 0], ['4-10000', 0, 250_000]])
    expect(await send(`/api/receipts/${receipt.id}`, 'PUT', form({ version: 1 }))).toMatchObject({ status: 409 })
    expect((await send(`/api/receipts/${receipt.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/receipts/999', 'PUT', form({ version: 1 }))).status).toBe(404)
    expect(await send(`/api/receipts/${receipt.id}`, 'DELETE')).toMatchObject({ status: 200, body: { deleted: true } })
    expect(await entriesOf(receipt.id)).toEqual([])
    expect((await send(`/api/receipts/${receipt.id}`)).status).toBe(404)
    expect((await send('/api/receipts/999', 'DELETE')).status).toBe(404)
    expect((await send('/api/receipts/abc')).status).toBe(400)
  })

  it('filters by customer, search, and dates', async () => {
    const other = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'CV Sentosa' })).body.contact
    await create({ date: '2026-01-10', reference: 'KASIR-7' })
    await create({ date: '2026-02-10', contactId: other.id })
    const numbers = async (query: string) => (await send<ListPage<ReceiptSummary>>(`/api/receipts${query}`)).body.items.map((r) => r.number)
    expect(await numbers('')).toEqual(['KW-00002', 'KW-00001'])
    expect(await numbers(`?contact=${other.id}`)).toEqual(['KW-00002'])
    expect(await numbers('?q=sentosa')).toEqual(['KW-00002'])
    expect(await numbers('?q=KASIR-7')).toEqual(['KW-00001'])
    expect(await numbers('?from=2026-02-01&to=2026-02-28')).toEqual(['KW-00002'])
    expect((await send<ListPage<ReceiptSummary>>('/api/receipts')).body.items[0]).toMatchObject({ contact_name: 'CV Sentosa', deposit_account_name: `${cash.code} ${cash.name}`, total: 100_000 })
  })
})

async function accounts_receivable() {
  return (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items.find((a) => a.type === 'accounts-receivable')!.id
}

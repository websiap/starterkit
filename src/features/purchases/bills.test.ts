import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { Item, TaxRate } from '@/features/items/contract'
import type { Contact } from '@/features/contacts/contract'
import type { Bill, BillCounts, BillSummary } from './contract'

type Body = { error?: string; field?: string; confirm?: boolean; bill?: Bill; deleted?: boolean }

let cookie: string
let accounts: Account[]
let taxes: TaxRate[]
let vendor: Contact
let supplies: Account
let shipping: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string; confirm?: boolean }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/bills', 'POST', form(over))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=bill&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const newVendor = async (over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Lain', ...over })).body.contact
const settle = (id: number, column: string, amount: number) => inDb((sql) => sql.exec(`UPDATE bills SET ${column} = ? WHERE id = ?`, amount, id))

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  supplies = account('6-10000')
  shipping = account('6-11000')
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'PT Sumber Makmur', paymentTermsDays: 14 })).body.contact
})

describe('saving a posted bill', () => {
  it('numbers it, sets the due date from the vendor terms, and posts it to the payable', async () => {
    const { status, body } = await create({ vendorReference: 'INV/2026/77', lines: [line({ taxRateId: tax('PPN11').id })] })
    expect(status).toBe(201)
    const bill = body.bill!
    expect(bill).toMatchObject({ number: 'TG-00001', vendor_reference: 'INV/2026/77', status: 'unpaid', date: '2026-02-10', due_date: '2026-02-24', subtotal: 100_000, tax_total: 11_000, total: 111_000, balance: 111_000, currency_code: 'IDR', exchange_rate: '1', version: 1 })
    expect(bill.lines).toEqual([expect.objectContaining({ line_no: 1, account_code: '6-10000', amount: 100_000, tax_rate: 1100, tax_name: 'PPN 11%' })])
    expect(bill.totals).toMatchObject({ netTotal: 100_000, taxTotal: 11_000, total: 111_000, groups: [{ rate: 1100, base: 100_000, tax: 11_000 }] })
    expect(bill.payments).toEqual([])

    const entries = await entriesOf(bill.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 0, 111_000], ['6-10000', 100_000, 0], ['1-10300', 11_000, 0]])
    // What we owe the vendor, from the entries.
    expect((await send<Contact>(`/api/contacts/${vendor.id}`)).body.balance).toBe(111_000)
  })

  it('takes a chosen due date and a typed number', async () => {
    expect((await create({ dueDate: '2026-03-31', number: 'TAGIHAN-A' })).body.bill).toMatchObject({ number: 'TAGIHAN-A', due_date: '2026-03-31' })
    expect((await create({ dueDate: '2026-02-09' })).body).toMatchObject({ field: 'dueDate' })
  })

  it('posts a 10% document discount to the discount account and PPN Masukan on the discounted bases, balanced (AC-F4-04)', async () => {
    const { body } = await create({ discountKind: 'percent', discountValue: 1000, lines: [line({ unitPrice: 100_000, taxRateId: tax('PPN11').id }), line({ accountId: shipping.id, unitPrice: 200_000, taxRateId: tax('PPN12').id })] })
    const bill = body.bill!
    expect(bill).toMatchObject({ subtotal: 300_000, discount_total: 30_000, tax_total: 31_500, total: 301_500 })
    const entries = await entriesOf(bill.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([
      ['2-10100', 0, 301_500], ['5-10100', 0, 30_000], ['6-10000', 100_000, 0], ['6-11000', 200_000, 0], ['1-10300', 9_900, 0], ['1-10300', 21_600, 0],
    ])
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
  })

  it('uses the discount account chosen on the purchases settings page', async () => {
    const chosen = account('6-11000')
    expect((await send('/api/admin/purchases/accounts', 'PUT', { discountAccountId: chosen.id })).status).toBe(200)
    const { body } = await create({ discountKind: 'amount', discountValue: 5_000 })
    expect((await entriesOf(body.bill!.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 0, 95_000], ['6-11000', 0, 5_000], ['6-10000', 100_000, 0]])
  })

  it('posts inclusive prices and an adjustment, balanced, with the rounding account', async () => {
    const { body } = await create({ pricesIncludeTax: true, adjustment: -7, lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id }), line({ accountId: shipping.id, unitPrice: 224_000, taxRateId: tax('PPN12').id })] })
    const bill = body.bill!
    const entries = await entriesOf(bill.id)
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
    expect(entries[0]).toMatchObject({ account_code: '2-10100', credit: bill.total })
    expect(entries.filter((e) => e.account_code === '1-10300').reduce((total, e) => total + e.debit, 0)).toBe(bill.tax_total)
    expect(entries.filter((e) => e.memo.startsWith('Penyesuaian'))).toHaveLength(1)
  })

  it('refuses a customer, an inactive vendor, a missing vendor, an output-only tax, and an item that is not for buying', async () => {
    const customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Pelanggan' })).body.contact
    expect(await create({ contactId: customer.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ contactId: 9999 })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const idle = await newVendor({ displayName: 'Pemasok Tidur' })
    expect((await send(`/api/contacts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await create({ contactId: idle.id })).toMatchObject({ status: 400, body: { field: 'contactId', error: 'Pemasok itu nonaktif.' } })
    const out = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Keluaran', code: 'KL', rate: 500, kind: 'output' })).body.taxRate
    expect(await create({ lines: [line({ taxRateId: out.id })] })).toMatchObject({ status: 400, body: { field: 'lines.0.taxRateId', error: 'Tarif pajak itu hanya untuk penjualan.' } })
    const sold = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa jual', sellable: true, purchasable: false, sellPrice: 1_000, sellAccountId: account('4-10000').id })).body.item
    expect(await create({ lines: [line({ itemId: sold.id })] })).toMatchObject({ status: 400, body: { field: 'lines.0.itemId', error: 'Barang itu nonaktif atau tidak dibeli.' } })
    const bought = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa beli', sellable: false, purchasable: true, costPrice: 1_000, costAccountId: supplies.id })).body.item
    expect((await create({ lines: [line({ itemId: bought.id })] })).status).toBe(201)
  })
})

describe('the vendor\'s own invoice number', () => {
  it('asks for confirmation when the same vendor already has it, and saves once confirmed (AC-F4-06)', async () => {
    const first = (await create({ vendorReference: 'INV-9' })).body.bill!
    const again = await create({ vendorReference: 'inv-9' })
    expect(again).toMatchObject({ status: 409, body: { field: 'vendorReference', confirm: true, error: `Pemasok ini sudah punya tagihan dengan nomor faktur inv-9 (${first.number}). Tetap simpan?` } })
    expect((await send<ListPage<BillSummary>>('/api/bills')).body.total).toBe(1)
    expect((await create({ vendorReference: 'inv-9', confirmDuplicate: true })).status).toBe(201)
    expect((await send<ListPage<BillSummary>>('/api/bills')).body.total).toBe(2)
  })

  it('does not ask for another vendor, an empty number, or the bill itself', async () => {
    const first = (await create({ vendorReference: 'INV-9' })).body.bill!
    const other = await newVendor()
    expect((await create({ contactId: other.id, vendorReference: 'INV-9' })).status).toBe(201)
    expect((await create({ vendorReference: '' })).status).toBe(201)
    expect((await create({ vendorReference: '' })).status).toBe(201)
    expect((await send(`/api/bills/${first.id}`, 'PUT', form({ vendorReference: 'INV-9', notes: 'diubah', version: first.version }))).status).toBe(200)
    expect((await create({ vendorReference: 'x'.repeat(101) })).body).toMatchObject({ field: 'vendorReference' })
  })

  it('asks again on an edit that moves it onto a number another bill has', async () => {
    await create({ vendorReference: 'A-1' })
    const second = (await create({ vendorReference: 'B-1' })).body.bill!
    expect(await send(`/api/bills/${second.id}`, 'PUT', form({ vendorReference: 'A-1', version: second.version }))).toMatchObject({ status: 409, body: { confirm: true } })
  })
})

describe('drafts, edits, and deletion', () => {
  it('saves a draft without entries, posts it later, and takes it back to a draft', async () => {
    const draft = (await create({ status: 'draft' })).body.bill!
    expect(draft).toMatchObject({ status: 'draft', number: 'TG-00001' })
    expect(await entriesOf(draft.id)).toEqual([])
    expect((await send<Contact>(`/api/contacts/${vendor.id}`)).body.balance).toBe(0)
    const posted = (await send(`/api/bills/${draft.id}`, 'PUT', form({ version: draft.version }))).body.bill!
    expect(posted).toMatchObject({ status: 'unpaid', version: 2, total: 100_000 })
    expect(await entriesOf(posted.id)).toHaveLength(2)
    const back = (await send(`/api/bills/${posted.id}`, 'PUT', form({ status: 'draft', version: posted.version }))).body.bill!
    expect(back.status).toBe('draft')
    expect(await entriesOf(back.id)).toEqual([])
  })

  it('replaces the entries and the lines on an edit, and refuses a stale version', async () => {
    const bill = (await create()).body.bill!
    const edited = (await send(`/api/bills/${bill.id}`, 'PUT', form({ version: bill.version, lines: [line({ unitPrice: 250_000 }), line({ accountId: shipping.id, unitPrice: 50_000 })] }))).body.bill!
    expect(edited).toMatchObject({ total: 300_000, version: 2, number: bill.number })
    expect(edited.lines).toHaveLength(2)
    expect((await entriesOf(bill.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 0, 300_000], ['6-10000', 250_000, 0], ['6-11000', 50_000, 0]])
    expect(await send(`/api/bills/${bill.id}`, 'PUT', form({ version: bill.version }))).toMatchObject({ status: 409 })
    expect((await send(`/api/bills/${bill.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/bills/999', 'PUT', form({ version: 1 }))).status).toBe(404)
  })

  it('keeps a bill with payments or credits from changing vendor, becoming a draft, dropping below what is settled, or being deleted', async () => {
    const bill = (await create()).body.bill!
    await settle(bill.id, 'paid_total', 40_000)
    const other = await newVendor()
    expect(await send(`/api/bills/${bill.id}`, 'PUT', form({ contactId: other.id, version: bill.version }))).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await send(`/api/bills/${bill.id}`, 'PUT', form({ status: 'draft', version: bill.version }))).toMatchObject({ status: 400, body: { field: 'status' } })
    expect(await send(`/api/bills/${bill.id}`, 'PUT', form({ version: bill.version, lines: [line({ unitPrice: 30_000 })] }))).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    expect(await send(`/api/bills/${bill.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect((await send(`/api/bills/${bill.id}`, 'PUT', form({ version: bill.version, lines: [line({ unitPrice: 40_000 })] }))).body.bill).toMatchObject({ total: 40_000, status: 'paid', balance: 0 })
  })

  it('deletes a bill with its lines and entries, and refuses a missing one', async () => {
    const bill = (await create()).body.bill!
    expect((await send(`/api/bills/${bill.id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect((await send(`/api/bills/${bill.id}`)).status).toBe(404)
    expect(await entriesOf(bill.id)).toEqual([])
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM bill_lines').one().n).toBe(0))
    expect((await send(`/api/bills/${bill.id}`, 'DELETE')).status).toBe(404)
    expect((await send('/api/bills/abc', 'DELETE')).status).toBe(400)
  })
})

describe('dates and rollback', () => {
  it('refuses a locked date, a date before the books start, and an edit of a locked bill, and changes nothing', async () => {
    const bill = (await create({ date: '2026-02-01' })).body.bill!
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-05', reason: '' })).status).toBe(200)
    expect(await create({ date: '2026-02-05' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await create({ date: '2025-12-31', status: 'draft' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/bills/${bill.id}`, 'PUT', form({ date: '2026-02-20', version: bill.version }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/bills/${bill.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await send<ListPage<BillSummary>>('/api/bills')).body.total).toBe(1)
    expect((await entriesOf(bill.id)).length).toBe(2)
  })

  it('undoes everything, the number too, when posting is refused', async () => {
    const parent = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90000', name: 'Beban Induk', type: 'expense', parentId: null, description: '' })).body.account
    await send('/api/ledger/accounts', 'POST', { code: '6-90100', name: 'Beban Anak', type: 'expense', parentId: parent.id, description: '' })
    expect(await create({ lines: [line(), line({ accountId: parent.id })] })).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
    await inDb((sql) => {
      expect(sql.exec('SELECT count(*) AS n FROM bills').one().n).toBe(0)
      expect(sql.exec('SELECT count(*) AS n FROM bill_lines').one().n).toBe(0)
    })
    expect((await create()).body.bill!.number).toBe('TG-00001')
  })

  it('needs a unique number', async () => {
    await create({ number: 'SAMA' })
    expect(await create({ number: 'SAMA' })).toMatchObject({ status: 400, body: { field: 'number' } })
  })
})

describe('the list', () => {
  it('filters by status, due date, vendor, text, and dates, with counts and balances', async () => {
    const other = await newVendor({ paymentTermsDays: 0 })
    const open = (await create({ date: '2026-02-01', dueDate: '2026-02-15', vendorReference: 'AAA-1' })).body.bill!
    const part = (await create({ date: '2026-02-02', dueDate: '2099-01-01', vendorReference: 'BBB-2' })).body.bill!
    const paid = (await create({ contactId: other.id, date: '2026-03-01', vendorReference: 'CCC-3' })).body.bill!
    await create({ status: 'draft', date: '2026-03-02' })
    await settle(part.id, 'paid_total', 30_000)
    await inDb((sql) => sql.exec("UPDATE bills SET status = 'partial' WHERE id = ?", part.id))
    await settle(paid.id, 'paid_total', 100_000)
    await inDb((sql) => sql.exec("UPDATE bills SET status = 'paid' WHERE id = ?", paid.id))
    const list = async (query: string) => (await send<ListPage<BillSummary>>(`/api/bills${query}`)).body
    expect((await list('')).total).toBe(4)
    expect((await list('?status=draft')).total).toBe(1)
    expect((await list('?status=unpaid,partial')).items.map((b) => b.number).sort()).toEqual([open.number, part.number].sort())
    expect((await list('?due=overdue')).items.map((b) => b.number)).toEqual([open.number])
    expect((await list(`?contact=${other.id}`)).items.map((b) => b.number)).toEqual([paid.number])
    expect((await list('?q=bbb')).items.map((b) => b.number)).toEqual([part.number])
    expect((await list('?q=sumber')).total).toBe(3)
    expect((await list('?from=2026-03-01&to=2026-03-01')).items.map((b) => b.number)).toEqual([paid.number])
    expect((await list('?sort=balance')).items.map((b) => b.balance)).toEqual([0, 70_000, 100_000, 100_000])
    expect((await send<BillCounts>('/api/bills/summary')).body).toEqual({ all: 4, draft: 1, open: 2, overdue: 1, paid: 1, openBalance: 170_000, overdueBalance: 100_000 })
  })
})

describe('what a bill line keeps in use', () => {
  it('keeps an account and a tax rate on a draft bill line from being deleted until the bill is gone', async () => {
    const created = await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-19999', name: 'Beban Lain Sementara', type: supplies.type })
    expect(created.status).toBe(201)
    const spare = created.body.account
    const rate = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Masukan Sementara', code: 'MS', rate: 500, kind: 'input' })).body.taxRate
    const draft = (await create({ status: 'draft', lines: [line({ accountId: spare.id, taxRateId: rate.id })] })).body.bill!
    expect((await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items.find((t) => t.id === rate.id)?.used).toBe(1)
    expect((await send(`/api/ledger/accounts/${spare.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/admin/tax-rates/${rate.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/bills/${draft.id}`, 'DELETE')).status).toBe(200)
    expect((await send(`/api/admin/tax-rates/${rate.id}`, 'DELETE')).status).toBe(200)
    expect((await send(`/api/ledger/accounts/${spare.id}`, 'DELETE')).status).toBe(200)
  })
})

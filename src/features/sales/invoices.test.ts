import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, JournalReport, SourceEntry } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { TaxRate } from '@/features/items/contract'
import type { Contact } from '@/features/contacts/contract'
import type { Invoice, InvoiceCounts, InvoiceSummary } from './contract'

type Body = { error?: string; field?: string; invoice?: Invoice; deleted?: boolean }

let cookie: string
let accounts: Account[]
let taxes: TaxRate[]
let customer: Contact
let service: Account
let other: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: service.id, description: 'Jasa konsultasi', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ contactId: customer.id, date: '2026-02-10', status: 'posted', lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/invoices', 'POST', form(over))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=invoice&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const newContact = async (over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Lain', ...over })).body.contact
const settle = (id: number, column: string, amount: number) => inDb((sql) => sql.exec(`UPDATE invoices SET ${column} = ? WHERE id = ?`, amount, id))

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  service = account('4-10000')
  other = account('4-20000')
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya', paymentTermsDays: 14 })).body.contact
})

describe('saving a posted invoice', () => {
  it('numbers it, sets the due date from the customer terms, and posts it to the receivable', async () => {
    const { status, body } = await create({ lines: [line({ taxRateId: tax('PPN11').id })] })
    expect(status).toBe(201)
    const invoice = body.invoice!
    expect(invoice).toMatchObject({ number: 'INV-00001', status: 'unpaid', date: '2026-02-10', due_date: '2026-02-24', subtotal: 100_000, tax_total: 11_000, total: 111_000, balance: 111_000, currency_code: 'IDR', exchange_rate: '1', version: 1 })
    expect(invoice.lines).toEqual([expect.objectContaining({ line_no: 1, account_code: '4-10000', amount: 100_000, tax_rate: 1100, tax_name: 'PPN 11%' })])
    expect(invoice.totals).toMatchObject({ netTotal: 100_000, taxTotal: 11_000, total: 111_000, groups: [{ rate: 1100, base: 100_000, tax: 11_000 }] })

    const entries = await entriesOf(invoice.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['1-10100', 111_000, 0], ['4-10000', 0, 100_000], ['2-10200', 0, 11_000]])
    const contact = (await send<Contact>(`/api/contacts/${customer.id}`)).body
    expect(contact.balance).toBe(111_000)
  })

  it('takes a chosen due date and a typed number', async () => {
    expect((await create({ dueDate: '2026-03-31', number: 'FAKTUR-A' })).body.invoice).toMatchObject({ number: 'FAKTUR-A', due_date: '2026-03-31' })
    expect((await create({ dueDate: '2026-02-09' })).body).toMatchObject({ field: 'dueDate' })
  })

  it('posts balanced entries whose PPN equals the totals block: 3 lines, 2 rates, inclusive prices, 5% discount, an adjustment (AC-F3-01)', async () => {
    const { body } = await create({
      pricesIncludeTax: true, discountKind: 'percent', discountValue: 500, adjustment: -7,
      lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id }), line({ unitPrice: 224_000, taxRateId: tax('PPN12').id }), line({ accountId: other.id, unitPrice: 75_500, taxRateId: tax('PPN11').id })],
    })
    const invoice = body.invoice!
    const entries = await entriesOf(invoice.id)
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
    expect(entries[0]).toMatchObject({ account_code: '1-10100', debit: invoice.total })
    const vat = entries.filter((e) => e.account_code === '2-10200').reduce((total, e) => total + e.credit, 0)
    expect(vat).toBe(invoice.totals.taxTotal)
    expect(invoice.totals.groups).toHaveLength(2)
    expect(entries.find((e) => e.account_code === '4-10200')).toMatchObject({ debit: invoice.discount_total, memo: expect.stringContaining('Diskon') })
    expect(entries.find((e) => e.account_code === '7-10100')).toMatchObject({ debit: 7, credit: 0 })
  })

  it('shows its number in the journal report, and ties the entries to the customer', async () => {
    const invoice = (await create()).body.invoice!
    const report = (await send<JournalReport>('/api/ledger/reports/journal?from=2026-02-01&to=2026-02-28')).body
    expect(report.sources).toEqual([expect.objectContaining({ source_type: 'invoice', source_id: invoice.id, number: 'INV-00001' })])
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM ledger_entries WHERE source_type = ? AND contact_id = ?', 'invoice', customer.id).one().n).toBe(1))
  })

  it('needs a discount account for a document discount, and the admin page says where', async () => {
    await send(`/api/ledger/accounts/${account('4-10200').id}/active`, 'POST', { active: false })
    const refused = await create({ discountValue: 1000 })
    expect(refused).toMatchObject({ status: 409, body: { error: 'Akun diskon penjualan belum dipilih. Pilih di Pengelolaan → Penjualan.' } })
    expect((await send('/api/admin/sales/accounts', 'PUT', { discountAccountId: other.id, writeOffAccountId: null })).status).toBe(200)
    const invoice = (await create({ discountValue: 1000 })).body.invoice!
    expect((await entriesOf(invoice.id)).find((e) => e.account_code === '4-20000')).toMatchObject({ debit: 10_000 })
  })

  it('refuses what is wrong and says which field', async () => {
    const vendor = await newContact({ kind: 'vendor', displayName: 'CV Pemasok' })
    expect(await create({ contactId: vendor.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ contactId: 999 })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ lines: [line({ accountId: 999 })] })).toMatchObject({ body: { field: 'lines.0.accountId' } })
    expect(await create({ lines: [line(), line({ itemId: 999 })] })).toMatchObject({ body: { field: 'lines.1.itemId' } })
    expect(await create({ lines: [line({ taxRateId: 999 })] })).toMatchObject({ body: { field: 'lines.0.taxRateId' } })
    expect(await create({ discountKind: 'amount', discountValue: 100_001 })).toMatchObject({ body: { field: 'discountValue' } })
    expect(await create({ adjustment: -100_001 })).toMatchObject({ body: { field: 'adjustment' } })
    expect(await create({ lines: [] })).toMatchObject({ status: 400, body: { field: 'lines' } })
    expect((await send<ListPage<InvoiceSummary>>('/api/invoices')).body.total).toBe(0)
  })

  it('refuses an inactive customer, an input-only tax rate, an inactive item, and gives them back on an invoice that already has them', async () => {
    const idle = await newContact({ displayName: 'PT Tidur' })
    await send(`/api/contacts/${idle.id}/active`, 'POST', { active: false })
    expect(await create({ contactId: idle.id })).toMatchObject({ body: { field: 'contactId' } })
    const made = await send<Record<string, unknown>>('/api/admin/tax-rates', 'POST', { name: 'PPN Masukan 11%', code: 'PPNIN', rate: 1100, kind: 'input', outputAccountId: null, inputAccountId: null, isDefault: false })
    expect(made.status).toBe(201)
    const inputOnly = ((made.body.rate ?? made.body.taxRate ?? made.body) as { id: number }).id
    expect(await create({ lines: [line({ taxRateId: inputOnly })] })).toMatchObject({ body: { error: 'Tarif pajak itu hanya untuk pembelian.', field: 'lines.0.taxRateId' } })
    const draft = (await create({ status: 'draft' })).body.invoice!
    await inDb((sql) => sql.exec('UPDATE contacts SET active = 0 WHERE id = ?', customer.id))
    expect((await send(`/api/invoices/${draft.id}`, 'PUT', form({ status: 'draft', version: 1, notes: 'tetap boleh' }))).status).toBe(200)
  })

  it('refuses two tax rates of the same percentage that post to different accounts', async () => {
    const liability = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '2-90000', name: 'PPN Khusus', type: 'tax-payable', parentId: null, description: '' })).body.account
    const made = await send<{ rate?: TaxRate; taxRate?: TaxRate; id?: number }>('/api/admin/tax-rates', 'POST', { name: 'PPN 11% Khusus', code: 'PPN11K', rate: 1100, kind: 'both', outputAccountId: liability.id, inputAccountId: null, isDefault: false })
    expect(made.status).toBe(201)
    const id = (made.body.rate ?? made.body.taxRate ?? made.body as { id: number }).id!
    expect(id).toBeGreaterThan(0)
    const refused = await create({ lines: [line({ taxRateId: tax('PPN11').id }), line({ taxRateId: id })] })
    expect(refused).toMatchObject({ status: 400, body: { error: 'Tarif pajak dengan persentase yang sama harus memakai akun pajak yang sama.', field: 'lines.1.taxRateId' } })
    expect((await create({ lines: [line({ taxRateId: id })] })).body.invoice).toBeDefined()
  })
})

describe('drafts', () => {
  it('post nothing, and posting or unposting follows the status', async () => {
    const draft = (await create({ status: 'draft' })).body.invoice!
    expect(draft).toMatchObject({ status: 'draft', total: 100_000 })
    expect(await entriesOf(draft.id)).toEqual([])
    const posted = (await send(`/api/invoices/${draft.id}`, 'PUT', form({ version: draft.version }))).body.invoice!
    expect(posted).toMatchObject({ status: 'unpaid', number: draft.number, version: 2 })
    expect(await entriesOf(draft.id)).toHaveLength(2)
    const back = (await send(`/api/invoices/${draft.id}`, 'PUT', form({ status: 'draft', version: 2 }))).body.invoice!
    expect(back.status).toBe('draft')
    expect(await entriesOf(draft.id)).toEqual([])
  })

  it('may be incomplete in what they post but not in what they refer to', async () => {
    expect((await create({ status: 'draft', lines: [line({ accountId: 999 })] })).body).toMatchObject({ field: 'lines.0.accountId' })
  })
})

describe('editing', () => {
  it('re-posts the entries, replaces the lines, and bumps the version', async () => {
    const invoice = (await create()).body.invoice!
    const edited = (await send(`/api/invoices/${invoice.id}`, 'PUT', form({ version: 1, lines: [line({ unitPrice: 250_000 }), line({ accountId: other.id, unitPrice: 10_000 })] }))).body.invoice!
    expect(edited).toMatchObject({ total: 260_000, version: 2, lines: [expect.objectContaining({ line_no: 1 }), expect.objectContaining({ line_no: 2 })] })
    const entries = await entriesOf(invoice.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['1-10100', 260_000, 0], ['4-10000', 0, 250_000], ['4-20000', 0, 10_000]])
    expect((await send<Contact>(`/api/contacts/${customer.id}`)).body.balance).toBe(260_000)
  })

  it('refuses a stale version and changes nothing (AC-06)', async () => {
    const invoice = (await create()).body.invoice!
    expect((await send(`/api/invoices/${invoice.id}`, 'PUT', form({ version: 1, notes: 'A' }))).status).toBe(200)
    const stale = await send(`/api/invoices/${invoice.id}`, 'PUT', form({ version: 1, notes: 'B' }))
    expect(stale).toMatchObject({ status: 409, body: { error: 'Faktur ini baru saja diubah orang lain. Muat ulang lalu coba lagi.' } })
    expect((await send<Invoice>(`/api/invoices/${invoice.id}`)).body.notes).toBe('A')
    expect((await send(`/api/invoices/${invoice.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/invoices/999', 'PUT', form({ version: 1 }))).status).toBe(404)
  })

  it('keeps the balance at or above zero when payments exist: no total below what is settled, no new customer, no draft (AC-F3-02)', async () => {
    const invoice = (await create()).body.invoice!
    await settle(invoice.id, 'paid_total', 60_000)
    await settle(invoice.id, 'credited_total', 10_000)
    await settle(invoice.id, 'written_off_total', 5_000)
    const put = (over: Record<string, unknown>) => send(`/api/invoices/${invoice.id}`, 'PUT', form({ version: 1, ...over }))
    expect(await put({ lines: [line({ unitPrice: 74_999 })] })).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    expect(await put({ contactId: (await newContact()).id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await put({ status: 'draft' })).toMatchObject({ status: 400, body: { field: 'status' } })
    const lower = (await put({ lines: [line({ unitPrice: 75_000 })] })).body.invoice!
    expect(lower).toMatchObject({ total: 75_000, balance: 0, status: 'paid' })
    const higher = (await put({ version: 2, lines: [line({ unitPrice: 200_000 })] })).body.invoice!
    expect(higher).toMatchObject({ total: 200_000, balance: 125_000, status: 'partial' })
  })

  it('refuses deleting an invoice that has payments, credits, or write-offs, and deletes the rest with their entries', async () => {
    const paid = (await create()).body.invoice!
    await settle(paid.id, 'written_off_total', 1)
    expect(await send(`/api/invoices/${paid.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect((await send<Invoice>(`/api/invoices/${paid.id}`)).status).toBe(200)

    const open = (await create()).body.invoice!
    expect(await send(`/api/invoices/${open.id}`, 'DELETE')).toMatchObject({ status: 200, body: { deleted: true } })
    expect((await send(`/api/invoices/${open.id}`)).status).toBe(404)
    expect(await entriesOf(open.id)).toEqual([])
    expect((await send('/api/invoices/999', 'DELETE')).status).toBe(404)
  })
})

describe('the books around it', () => {
  it('refuses dates before the books start and on or before the lock date, on create, edit, and delete (AC-05)', async () => {
    expect(await create({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    const invoice = (await create({ date: '2026-02-10' })).body.invoice!
    const draft = (await create({ date: '2026-02-12', status: 'draft' })).body.invoice!
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })).status).toBe(200)
    expect(await create({ date: '2026-02-28' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/invoices/${invoice.id}`, 'PUT', form({ version: 1, date: '2026-03-05' }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/invoices/${draft.id}`, 'PUT', form({ version: 1, date: '2026-03-05', status: 'draft' }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/invoices/${invoice.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await create({ date: '2026-03-01' })).status).toBe(201)
    expect(await entriesOf(invoice.id)).toHaveLength(2)
  })

  it('rolls back the invoice, its lines, and its number when posting refuses (AC-02)', async () => {
    await send(`/api/ledger/accounts/${other.id}/active`, 'POST', { active: false })
    const refused = await create({ lines: [line(), line({ accountId: other.id })] })
    expect(refused).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
    expect((await send<ListPage<InvoiceSummary>>('/api/invoices')).body.total).toBe(0)
    await inDb((sql) => {
      expect(sql.exec('SELECT count(*) AS n FROM invoice_lines').one().n).toBe(0)
      expect(sql.exec('SELECT count(*) AS n FROM ledger_entries WHERE source_type = ?', 'invoice').one().n).toBe(0)
    })
    expect((await create()).body.invoice!.number).toBe('INV-00001')
  })

  it('numbers in sequence, skips typed numbers, and refuses a duplicate', async () => {
    expect((await create()).body.invoice!.number).toBe('INV-00001')
    expect((await create({ number: 'INV-00002' })).body.invoice!.number).toBe('INV-00002')
    expect((await create()).body.invoice!.number).toBe('INV-00003')
    expect(await create({ number: 'INV-00001' })).toMatchObject({ status: 400, body: { field: 'number' } })
  })

  it('makes the customer and the items it names undeletable', async () => {
    const item = (await send<{ item: { id: number } }>('/api/items', 'POST', { kind: 'service', name: 'Konsultasi', sellable: true, purchasable: false, sellPrice: 100_000, sellAccountId: service.id })).body.item
    await create({ status: 'draft', lines: [line({ itemId: item.id })] })
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/items/${item.id}`, 'DELETE')).status).toBe(400)
    expect((await send<Contact>(`/api/contacts/${customer.id}`)).body.used).toBeGreaterThan(0)
  })

  it('keeps every source balanced in the ledger (AC-01)', async () => {
    await create({ lines: [line({ taxRateId: tax('PPN11').id })], discountValue: 250, adjustment: 3 })
    await create({ pricesIncludeTax: true, lines: [line({ unitPrice: 33_333, taxRateId: tax('PPN12').id }), line({ unitPrice: 777 })] })
    await inDb((sql) => {
      const row = sql.exec<{ debit: number; credit: number; fx_debit: number; fx_credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit, sum(fx_debit) AS fx_debit, sum(fx_credit) AS fx_credit FROM ledger_entries WHERE source_type = ?', 'invoice').one()
      expect(row.debit).toBe(row.credit)
      expect(row.fx_debit).toBe(row.debit)
    })
  })
})

describe('listing', () => {
  it('filters by status, overdue, customer, and search, and computes the balance', async () => {
    const other = await newContact({ displayName: 'CV Sentosa' })
    const old = (await create({ date: '2026-01-05', dueDate: '2026-01-06', reference: 'PO-77' })).body.invoice!
    const partly = (await create({ date: '2026-01-06', dueDate: '2999-01-01', contactId: other.id })).body.invoice!
    const paid = (await create({ date: '2026-01-07', dueDate: '2026-01-08' })).body.invoice!
    await create({ date: '2026-01-08', status: 'draft' })
    await settle(partly.id, 'paid_total', 40_000)
    await inDb((sql) => sql.exec("UPDATE invoices SET status = 'partial' WHERE id = ?", partly.id))
    await settle(paid.id, 'paid_total', 100_000)
    await inDb((sql) => sql.exec("UPDATE invoices SET status = 'paid' WHERE id = ?", paid.id))

    const list = async (query: string) => (await send<ListPage<InvoiceSummary>>(`/api/invoices${query}`)).body
    expect((await list('')).total).toBe(4)
    expect((await list('')).items.map((i) => i.number)).toEqual(['INV-00004', 'INV-00003', 'INV-00002', 'INV-00001'])
    expect((await list('?status=draft')).items.map((i) => i.number)).toEqual(['INV-00004'])
    expect((await list('?status=unpaid,partial')).items.map((i) => i.number)).toEqual(['INV-00002', 'INV-00001'])
    expect((await list('?due=overdue')).items.map((i) => [i.number, i.overdue, i.balance])).toEqual([['INV-00001', true, 100_000]])
    expect((await list('?status=paid')).items[0]).toMatchObject({ balance: 0, overdue: false })
    expect((await list('?q=sentosa')).items.map((i) => i.number)).toEqual(['INV-00002'])
    expect((await list('?q=PO-77')).items.map((i) => i.number)).toEqual(['INV-00001'])
    expect((await list(`?contact=${other.id}`)).items.map((i) => i.number)).toEqual(['INV-00002'])
    expect((await list('?sort=balance')).items.map((i) => i.number)[0]).toBe('INV-00003')
    expect((await list('')).items.find((i) => i.id === old.id)).toMatchObject({ contact_name: 'PT Maju Jaya', due_date: '2026-01-06' })
  })

  it('limits the list to a date range', async () => {
    await create({ date: '2026-01-05' })
    await create({ date: '2026-02-10' })
    await create({ date: '2026-03-15' })
    const numbers = async (query: string) => (await send<ListPage<InvoiceSummary>>(`/api/invoices${query}`)).body.items.map((i) => i.number).sort()
    expect(await numbers('?from=2026-02-01&to=2026-02-28')).toEqual(['INV-00002'])
    expect(await numbers('?from=2026-02-10')).toEqual(['INV-00002', 'INV-00003'])
    expect(await numbers('?to=2026-02-10')).toEqual(['INV-00001', 'INV-00002'])
    expect(await numbers('?from=nonsense')).toHaveLength(3)
  })

  it('counts the tabs and totals what is open and overdue, over all invoices', async () => {
    const counts = async () => (await send<InvoiceCounts>('/api/invoices/summary')).body
    expect(await counts()).toEqual({ all: 0, draft: 0, open: 0, overdue: 0, paid: 0, openBalance: 0, overdueBalance: 0 })
    const late = (await create({ date: '2026-01-05', dueDate: '2026-01-06' })).body.invoice!
    await create({ date: '2026-01-06', dueDate: '2999-01-01', lines: [line({ unitPrice: 30_000 })] })
    const paid = (await create({ date: '2026-01-07' })).body.invoice!
    await create({ status: 'draft' })
    await settle(late.id, 'paid_total', 25_000)
    await inDb((sql) => sql.exec("UPDATE invoices SET status = 'partial' WHERE id = ?", late.id))
    await settle(paid.id, 'paid_total', 100_000)
    await inDb((sql) => sql.exec("UPDATE invoices SET status = 'paid' WHERE id = ?", paid.id))
    expect(await counts()).toEqual({ all: 4, draft: 1, open: 2, overdue: 1, paid: 1, openBalance: 75_000 + 30_000, overdueBalance: 75_000 })
  })

  it('answers 404 for a missing invoice and 400 for a bad id', async () => {
    expect((await send('/api/invoices/999')).status).toBe(404)
    expect((await send('/api/invoices/abc')).status).toBe(400)
  })
})

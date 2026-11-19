import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, JournalReport, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { ListPage } from '@/features/list/contract'
import type { CreditNote, CreditNoteSummary, CreditOpenItems, Invoice, OpenItems } from './contract'
import { invoiceStatus } from './invoices'

type Body = { error?: string; field?: string; creditNote?: CreditNote; invoice?: Invoice; payment?: { id: number }; deleted?: boolean }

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
const line = (over: Record<string, unknown> = {}) => ({ accountId: service.id, description: 'Retur jasa', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ contactId: customer.id, date: '2026-02-20', lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/credit-notes', 'POST', form(over))
const note = async (over: Record<string, unknown> = {}) => (await create(over)).body.creditNote!
const entriesOf = async (type: string, id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=${type}&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const balanceOf = async (id: number) => (await send<Contact>(`/api/contacts/${id}`)).body.balance
const getInvoice = async (id: number) => (await send<Invoice>(`/api/invoices/${id}`)).body
const getNote = async (id: number) => (await send<CreditNote>(`/api/credit-notes/${id}`)).body
async function invoice(total = 100_000, who = customer, over: Record<string, unknown> = {}) {
  const { body } = await send('/api/invoices', 'POST', { contactId: who.id, date: '2026-02-10', status: 'posted', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: total }], ...over })
  expect(body.invoice, JSON.stringify(body)).toBeDefined()
  return body.invoice!
}
const apply = (id: number, ...allocations: { invoiceId: number | null; amount: number }[]) => send(`/api/credit-notes/${id}/apply`, 'PUT', { allocations })
const refund = (id: number, over: Record<string, unknown> = {}) => send(`/api/credit-notes/${id}/refunds`, 'POST', { date: '2026-02-25', accountId: cash.id, amount: 10_000, ...over })
const newCustomer = async (displayName = 'PT Lain', over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName, ...over })).body.contact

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

describe('saving a credit note', () => {
  it('puts income and tax back and credits the customer\'s receivable', async () => {
    const created = await note({ lines: [line({ taxRateId: tax('PPN11').id })], reference: 'Retur INV-1' })
    expect(created).toMatchObject({ number: 'NK-00001', total: 111_000, applied_total: 0, refunded_total: 0, balance: 111_000, contact_name: 'PT Maju Jaya', reference: 'Retur INV-1', version: 1 })
    const entries = await entriesOf('credit_note', created.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['1-10100', 0, 111_000], ['4-10000', 100_000, 0], ['2-10200', 11_000, 0]])
    expect(await balanceOf(customer.id)).toBe(-111_000)
  })

  it('reverses a discount and an adjustment too, and balances (AC-01)', async () => {
    const created = await note({ pricesIncludeTax: true, discountValue: 500, adjustment: -7, lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id }), line({ unitPrice: 224_000, taxRateId: tax('PPN12').id })] })
    const entries = await entriesOf('credit_note', created.id)
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
    expect(entries[0]).toMatchObject({ account_code: '1-10100', credit: created.total })
    expect(entries.find((e) => e.account_code === '4-10200')).toMatchObject({ credit: created.discount_total })
    expect(entries.find((e) => e.account_code === '7-10100')).toMatchObject({ credit: 7 })
  })

  it('refuses what is wrong and says which field', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
    expect(await create({ contactId: vendor.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ lines: [line({ accountId: 999 })] })).toMatchObject({ body: { field: 'lines.0.accountId' } })
    expect(await create({ lines: [] })).toMatchObject({ status: 400, body: { field: 'lines' } })
    expect(await create({ discountKind: 'amount', discountValue: 100_001 })).toMatchObject({ body: { field: 'discountValue' } })
    expect((await send<ListPage<CreditNoteSummary>>('/api/credit-notes')).body.total).toBe(0)
  })

  it('rolls back everything and the number when posting refuses (AC-02)', async () => {
    const idle = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '4-90000', name: 'Pendapatan Tidur', type: 'income', parentId: null, description: '' })).body.account
    await send(`/api/ledger/accounts/${idle.id}/active`, 'POST', { active: false })
    expect(await create({ lines: [line(), line({ accountId: idle.id })] })).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM credit_note_lines').one().n).toBe(0))
    expect((await note()).number).toBe('NK-00001')
  })

  it('refuses dates before the books start and on or before the lock date, on create, edit, delete, and refund (AC-05)', async () => {
    expect(await create({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    const created = await note({ date: '2026-02-15' })
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })
    expect(await create({ date: '2026-02-28' })).toMatchObject({ body: { field: 'date' } })
    expect(await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version: 1, date: '2026-03-05' }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/credit-notes/${created.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await refund(created.id, { date: '2026-02-27' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await refund(created.id, { date: '2026-03-01' })).status).toBe(201)
  })

  it('numbers in sequence, shows its number in the journal report, and makes the customer undeletable', async () => {
    const first = await note()
    expect((await note({ number: 'NK-00002' })).number).toBe('NK-00002')
    expect(await create({ number: 'NK-00001' })).toMatchObject({ status: 400, body: { field: 'number' } })
    const report = (await send<JournalReport>('/api/ledger/reports/journal?from=2026-02-01&to=2026-02-28')).body
    expect(report.sources).toContainEqual(expect.objectContaining({ source_type: 'credit_note', source_id: first.id, number: 'NK-00001' }))
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
  })
})

describe('applying a credit note to invoices', () => {
  it('lowers each invoice\'s balance and the credit note\'s own, and posts nothing', async () => {
    const [a, b] = [await invoice(60_000), await invoice(90_000)]
    const created = await note({ lines: [line({ unitPrice: 100_000 })] })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n).toBeGreaterThan(0))
    const before = await inDb((sql) => sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n)
    const balance = await balanceOf(customer.id)
    const applied = (await apply(created.id, { invoiceId: a.id, amount: 60_000 }, { invoiceId: b.id, amount: 30_000 })).body.creditNote!
    expect(applied).toMatchObject({ applied_total: 90_000, balance: 10_000, version: 2 })
    expect(applied.allocations).toEqual([expect.objectContaining({ invoice_id: a.id, amount: 60_000 }), expect.objectContaining({ invoice_id: b.id, amount: 30_000 })])
    expect(await getInvoice(a.id)).toMatchObject({ credited_total: 60_000, balance: 0, status: 'paid' })
    expect(await getInvoice(b.id)).toMatchObject({ credited_total: 30_000, balance: 60_000, status: 'partial' })
    expect(await inDb((sql) => sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n)).toBe(before)
    expect(await balanceOf(customer.id)).toBe(balance)
  })

  it('sets the whole application each time: replacing, keeping a date, and taking everything back', async () => {
    const [a, b] = [await invoice(100_000), await invoice(100_000)]
    const created = await note()
    const first = (await apply(created.id, { invoiceId: a.id, amount: 40_000 })).body.creditNote!
    const moved = (await apply(created.id, { invoiceId: a.id, amount: 40_000 }, { invoiceId: b.id, amount: 20_000 })).body.creditNote!
    expect(moved.allocations.find((x) => x.invoice_id === a.id)!.date).toBe(first.allocations[0]!.date)
    const changed = (await apply(created.id, { invoiceId: b.id, amount: 100_000 })).body.creditNote!
    expect(changed).toMatchObject({ applied_total: 100_000, balance: 0 })
    expect(await getInvoice(a.id)).toMatchObject({ credited_total: 0, status: 'unpaid' })
    expect(await getInvoice(b.id)).toMatchObject({ credited_total: 100_000, status: 'paid' })
    const undone = (await apply(created.id)).body.creditNote!
    expect(undone).toMatchObject({ applied_total: 0, balance: 100_000, allocations: [] })
    expect(await getInvoice(b.id)).toMatchObject({ credited_total: 0, status: 'unpaid', balance: 100_000 })
  })

  it('refuses what is wrong and changes nothing', async () => {
    const due = await invoice(100_000)
    const draft = await invoice(50_000, customer, { status: 'draft' })
    const stranger = await newCustomer()
    const theirs = await invoice(10_000, stranger)
    const created = await note({ lines: [line({ unitPrice: 70_000 })] })
    expect(await apply(created.id, { invoiceId: due.id, amount: 70_001 })).toMatchObject({ status: 400, body: { field: 'allocations' } })
    expect(await apply(created.id, { invoiceId: draft.id, amount: 1 })).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await apply(created.id, { invoiceId: theirs.id, amount: 1 })).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await apply(created.id, { invoiceId: 99_999, amount: 1 })).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await apply(created.id, { invoiceId: due.id, amount: 1 }, { invoiceId: due.id, amount: 1 })).toMatchObject({ body: { field: 'allocations.1.invoiceId' } })
    expect(await apply(created.id, { invoiceId: null, amount: 1 })).toMatchObject({ body: { field: 'allocations.0.amount', error: 'Pelanggan ini tidak punya saldo awal yang masih terbuka.' } })
    expect((await send(`/api/credit-notes/${created.id}/apply`, 'PUT', { allocations: [{ invoiceId: due.id, amount: 0 }] })).status).toBe(400)
    expect((await apply(999)).status).toBe(404)
    // An invoice cut below what the credit note can give: only its balance can be applied.
    await send('/api/payments', 'POST', { contactId: customer.id, date: '2026-02-15', depositAccountId: cash.id, amount: 80_000, allocations: [{ invoiceId: due.id, amount: 80_000 }] })
    expect(await apply(created.id, { invoiceId: due.id, amount: 20_001 })).toMatchObject({ body: { field: 'allocations.0.amount' } })
    expect(await getNote(created.id)).toMatchObject({ applied_total: 0, allocations: [] })
    expect(await getInvoice(due.id)).toMatchObject({ credited_total: 0, paid_total: 80_000 })
  })

  it('works with payments on the same invoice: together never above the total (AC-F3-02)', async () => {
    const due = await invoice(100_000)
    await send('/api/payments', 'POST', { contactId: customer.id, date: '2026-02-15', depositAccountId: cash.id, amount: 70_000, allocations: [{ invoiceId: due.id, amount: 70_000 }] })
    const created = await note()
    expect(await apply(created.id, { invoiceId: due.id, amount: 31_000 })).toMatchObject({ status: 400 })
    expect((await apply(created.id, { invoiceId: due.id, amount: 30_000 })).status).toBe(200)
    expect(await getInvoice(due.id)).toMatchObject({ status: 'paid', balance: 0, paid_total: 70_000, credited_total: 30_000 })
  })

  it('stops an invoice from being deleted or cut below what a credit note was applied to it', async () => {
    const due = await invoice(100_000)
    const created = await note()
    await apply(created.id, { invoiceId: due.id, amount: 40_000 })
    expect(await send(`/api/invoices/${due.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const edit = (total: number) => send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', status: 'posted', version: 99, lines: [{ accountId: service.id, description: 'x', quantity: 1000, unitPrice: total }] })
    expect((await edit(39_999)).status).toBeGreaterThanOrEqual(400)
    await apply(created.id)
    expect((await send(`/api/invoices/${due.id}`, 'DELETE')).status).toBe(200)
  })
})

describe('refunding a credit note', () => {
  it('pays back from cash or bank: debits the receivable for the customer, credits the account, and uses up the credit', async () => {
    const created = await note()
    const result = (await refund(created.id, { amount: 30_000, reference: 'TRF-9', accountId: bank.id })).body.creditNote!
    expect(result).toMatchObject({ refunded_total: 30_000, balance: 70_000, version: 2 })
    expect(result.refunds).toEqual([expect.objectContaining({ amount: 30_000, reference: 'TRF-9', account_name: `${bank.code} ${bank.name}` })])
    const entries = await entriesOf('credit_note_refund', result.refunds[0]!.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['1-10100', 30_000, 0], [bank.code, 0, 30_000]])
    expect(await balanceOf(customer.id)).toBe(-100_000 + 30_000)
  })

  it('cannot be more than what is left, after applying and refunding, and only through a cash or bank account', async () => {
    const due = await invoice(100_000)
    const created = await note({ lines: [line({ unitPrice: 100_000 })] })
    await apply(created.id, { invoiceId: due.id, amount: 60_000 })
    expect(await refund(created.id, { amount: 40_001 })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect(await refund(created.id, { amount: 10_000, accountId: service.id })).toMatchObject({ body: { field: 'accountId' } })
    expect(await refund(created.id, { amount: 10_000, accountId: 99_999 })).toMatchObject({ body: { field: 'accountId' } })
    expect((await refund(created.id, { amount: 40_000 })).status).toBe(201)
    expect(await refund(created.id, { amount: 1 })).toMatchObject({ body: { error: 'Nota kredit ini sudah habis dipakai.' } })
    expect(await apply(created.id, { invoiceId: due.id, amount: 60_001 })).toMatchObject({ status: 400, body: { field: 'allocations' } })
    expect((await refund(999)).status).toBe(404)
  })

  it('can be removed again, giving the credit back and removing its entries', async () => {
    const created = await note()
    const refunded = (await refund(created.id, { amount: 25_000 })).body.creditNote!
    const refundId = refunded.refunds[0]!.id
    const removed = (await send<Body>(`/api/credit-notes/${created.id}/refunds/${refundId}`, 'DELETE')).body.creditNote!
    expect(removed).toMatchObject({ refunded_total: 0, balance: 100_000, refunds: [] })
    expect(await entriesOf('credit_note_refund', refundId)).toEqual([])
    expect((await send(`/api/credit-notes/${created.id}/refunds/${refundId}`, 'DELETE')).status).toBe(404)
    expect((await send(`/api/credit-notes/${created.id}/refunds/abc`, 'DELETE')).status).toBe(400)
  })
})

describe('editing and deleting a credit note', () => {
  it('re-posts when edited, refuses a stale version, a total below what was used, and a new customer once used', async () => {
    const created = await note()
    const due = await invoice(100_000)
    const edited = (await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version: 1, lines: [line({ unitPrice: 250_000 })] }))).body.creditNote!
    expect(edited).toMatchObject({ total: 250_000, version: 2, number: 'NK-00001' })
    expect((await entriesOf('credit_note', created.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['1-10100', 0, 250_000], ['4-10000', 250_000, 0]])
    expect(await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version: 1 }))).toMatchObject({ status: 409 })
    await apply(created.id, { invoiceId: due.id, amount: 100_000 })
    await refund(created.id, { amount: 50_000 })
    const version = (await getNote(created.id)).version
    expect(await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version, lines: [line({ unitPrice: 149_999 })] }))).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    expect(await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version, contactId: (await newCustomer()).id }))).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect((await send(`/api/credit-notes/${created.id}`, 'PUT', form({ version, lines: [line({ unitPrice: 150_000 })] }))).body.creditNote).toMatchObject({ total: 150_000, balance: 0 })
  })

  it('is deleted only once nothing is applied or refunded, with its entries', async () => {
    const due = await invoice(100_000)
    const created = await note()
    await apply(created.id, { invoiceId: due.id, amount: 10_000 })
    expect(await send(`/api/credit-notes/${created.id}`, 'DELETE')).toMatchObject({ status: 409 })
    await apply(created.id)
    const refunded = (await refund(created.id)).body.creditNote!
    expect(await send(`/api/credit-notes/${created.id}`, 'DELETE')).toMatchObject({ status: 409 })
    await send(`/api/credit-notes/${created.id}/refunds/${refunded.refunds[0]!.id}`, 'DELETE')
    expect(await send(`/api/credit-notes/${created.id}`, 'DELETE')).toMatchObject({ status: 200, body: { deleted: true } })
    expect(await entriesOf('credit_note', created.id)).toEqual([])
    expect((await send(`/api/credit-notes/${created.id}`)).status).toBe(404)
    expect((await send('/api/credit-notes/999', 'DELETE')).status).toBe(404)
    expect((await send('/api/credit-notes/abc')).status).toBe(400)
  })
})

describe('the customer\'s opening balance', () => {
  it('can be reduced by a credit note, together with payments, and cannot then be lowered (AC-F3-08)', async () => {
    const owner = await newCustomer('PT Saldo Awal', { openingBalance: 1_000_000 })
    const created = await note({ contactId: owner.id, lines: [line({ unitPrice: 300_000 })] })
    expect((await send<CreditOpenItems>(`/api/credit-notes/${created.id}/open`)).body).toMatchObject({ opening: { available: 1_000_000, allocated: 0 }, limit: 300_000 })
    expect((await apply(created.id, { invoiceId: null, amount: 250_000 })).body.creditNote).toMatchObject({ applied_total: 250_000, balance: 50_000, allocations: [{ invoice_id: null, invoice_number: null, amount: 250_000 }] })
    expect((await send<OpenItems>(`/api/payments/open?contact=${owner.id}`)).body.opening.available).toBe(750_000)
    expect((await send('/api/payments', 'POST', { contactId: owner.id, date: '2026-02-15', depositAccountId: cash.id, amount: 700_000, allocations: [{ invoiceId: null, amount: 700_000 }] })).status).toBe(201)
    expect(await apply(created.id, { invoiceId: null, amount: 300_001 })).toMatchObject({ body: { field: 'allocations' } })
    expect((await send<CreditOpenItems>(`/api/credit-notes/${created.id}/open`)).body.opening).toEqual({ available: 300_000, allocated: 250_000 })
    const current = (await send<Contact>(`/api/contacts/${owner.id}`)).body
    const update = (openingBalance: number) => send(`/api/contacts/${owner.id}`, 'PUT', { kind: 'customer', displayName: current.display_name, paymentTermsDays: 0, version: current.version, openingBalance })
    expect(await update(949_999)).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect((await update(950_000)).status).toBe(200)
  })
})

describe('the opening balance left over', () => {
  it('limits what a credit note can apply to it to what payments left open', async () => {
    const owner = await newCustomer('PT Sisa Awal', { openingBalance: 1_000_000 })
    await send('/api/payments', 'POST', { contactId: owner.id, date: '2026-02-15', depositAccountId: cash.id, amount: 900_000, allocations: [{ invoiceId: null, amount: 900_000 }] })
    const created = await note({ contactId: owner.id, lines: [line({ unitPrice: 300_000 })] })
    expect(await apply(created.id, { invoiceId: null, amount: 100_001 })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount', error: expect.stringContaining('100000') } })
    expect((await apply(created.id, { invoiceId: null, amount: 100_000 })).status).toBe(200)
  })
})

describe('listing', () => {
  it('filters by what is left, customer, search, and dates', async () => {
    const other = await newCustomer('CV Sentosa')
    const a = await note({ date: '2026-01-10', reference: 'RETUR-7' })
    await note({ date: '2026-02-10', contactId: other.id, lines: [line({ unitPrice: 20_000 })] })
    await refund(a.id, { amount: 100_000, date: '2026-02-01' })
    const numbers = async (query: string) => (await send<ListPage<CreditNoteSummary>>(`/api/credit-notes${query}`)).body.items.map((n) => n.number)
    expect(await numbers('')).toEqual(['NK-00002', 'NK-00001'])
    expect(await numbers('?status=open')).toEqual(['NK-00002'])
    expect(await numbers('?status=closed')).toEqual(['NK-00001'])
    expect(await numbers(`?contact=${other.id}`)).toEqual(['NK-00002'])
    expect(await numbers('?q=sentosa')).toEqual(['NK-00002'])
    expect(await numbers('?q=RETUR-7')).toEqual(['NK-00001'])
    expect(await numbers('?from=2026-02-01&to=2026-02-28')).toEqual(['NK-00002'])
    expect((await send<ListPage<CreditNoteSummary>>('/api/credit-notes')).body.items[0]).toMatchObject({ contact_name: 'CV Sentosa', total: 20_000, balance: 20_000 })
  })
})

describe('any sequence of invoices, payments, and credit notes', () => {
  it('keeps every balance consistent: settled totals equal their allocations, never above the total, receivable equals what is owed (AC-F3-02, AC-01)', async () => {
    const alpha = await newCustomer('Alpha', { openingBalance: 400_000 })
    const beta = await newCustomer('Beta')
    const customers = [alpha, beta]
    let seed = 19112026
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const notes = new Map<number, { version: number; contactId: number }>()
    const payments = new Map<number, { version: number; contactId: number }>()
    for (let i = 0; i < 4; i++) await invoice(60_000 + random(240_000), pick(customers))

    async function allocationsFor(contactId: number, existing: number, kind: 'note' | 'payment', limit: number) {
      const open = kind === 'note' ? (await send<CreditOpenItems>(`/api/credit-notes/${existing}/open`)).body : (await send<OpenItems>(`/api/payments/open?contact=${contactId}&payment=${existing}`)).body
      const result: { invoiceId: number | null; amount: number }[] = []
      let left = limit
      for (const item of open.invoices) if (left > 0 && random(2)) { const amount = Math.min(left, 1 + random(item.available)); result.push({ invoiceId: item.id, amount }); left -= amount }
      if (left > 0 && open.opening.available > 0 && random(2)) result.push({ invoiceId: null, amount: Math.min(left, 1 + random(open.opening.available)) })
      return result
    }

    async function check() {
      await inDb((sql) => {
        for (const row of sql.exec<{ id: number; total: number; paid_total: number; credited_total: number; written_off_total: number; status: string; paid: number; credited: number }>(
          `SELECT i.id, i.total, i.paid_total, i.credited_total, i.written_off_total, i.status,
            (SELECT coalesce(sum(amount), 0) FROM payment_received_allocations WHERE invoice_id = i.id) AS paid,
            (SELECT coalesce(sum(amount), 0) FROM credit_note_allocations WHERE invoice_id = i.id) AS credited FROM invoices i`).toArray()) {
          expect(row.paid_total, `invoice ${row.id} paid`).toBe(row.paid)
          expect(row.credited_total, `invoice ${row.id} credited`).toBe(row.credited)
          expect(row.paid_total + row.credited_total + row.written_off_total, `invoice ${row.id} settled`).toBeLessThanOrEqual(row.total)
          if (row.status !== 'draft') expect(row.status, `invoice ${row.id} status`).toBe(invoiceStatus(row.total, row.paid_total + row.credited_total + row.written_off_total))
        }
        for (const n of sql.exec<{ id: number; total: number; applied_total: number; refunded_total: number; applied: number; refunded: number }>(
          `SELECT n.id, n.total, n.applied_total, n.refunded_total, (SELECT coalesce(sum(amount), 0) FROM credit_note_allocations WHERE credit_note_id = n.id) AS applied,
            (SELECT coalesce(sum(amount), 0) FROM credit_note_refunds WHERE credit_note_id = n.id) AS refunded FROM credit_notes n`).toArray()) {
          expect(n.applied_total, `note ${n.id} applied`).toBe(n.applied)
          expect(n.refunded_total, `note ${n.id} refunded`).toBe(n.refunded)
          expect(n.applied_total + n.refunded_total, `note ${n.id} used`).toBeLessThanOrEqual(n.total)
        }
        for (const who of customers) {
          const one = (query: string) => sql.exec<{ n: number }>(query, who.id).one().n
          const owed = one("SELECT coalesce(sum(total), 0) AS n FROM invoices WHERE contact_id = ? AND status != 'draft'")
            + one("SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
            - one('SELECT coalesce(sum(amount), 0) AS n FROM payments_received WHERE contact_id = ?')
            - one('SELECT coalesce(sum(total), 0) AS n FROM credit_notes WHERE contact_id = ?')
            + one('SELECT coalesce(sum(r.amount), 0) AS n FROM credit_note_refunds r JOIN credit_notes n ON n.id = r.credit_note_id WHERE n.contact_id = ?')
          expect(sql.exec<{ n: number }>('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ?', who.id).one().n, `${who.display_name} receivable`).toBe(owed)
          const opening = one("SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
          const used = one('SELECT coalesce(sum(a.amount), 0) AS n FROM payment_received_allocations a JOIN payments_received p ON p.id = a.payment_id WHERE a.invoice_id IS NULL AND p.contact_id = ?')
            + one('SELECT coalesce(sum(a.amount), 0) AS n FROM credit_note_allocations a JOIN credit_notes n ON n.id = a.credit_note_id WHERE a.invoice_id IS NULL AND n.contact_id = ?')
          expect(used, `${who.display_name} opening used`).toBeLessThanOrEqual(opening)
        }
        const all = sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one()
        expect(all.debit).toBe(all.credit)
      })
    }

    for (let step = 0; step < 100; step++) {
      const action = random(12)
      if (action < 3) {
        const who = pick(customers)
        const { status, body } = await create({ contactId: who.id, lines: [line({ unitPrice: 20_000 + random(300_000) })] })
        expect(status, JSON.stringify(body)).toBe(201)
        notes.set(body.creditNote!.id, { version: 1, contactId: who.id })
      } else if (action < 6 && notes.size) {
        const [id, state] = pick([...notes])
        const current = await getNote(id)
        const allocations = await allocationsFor(state.contactId, id, 'note', current.total - current.refunded_total)
        const { status, body } = await apply(id, ...allocations)
        expect(status, JSON.stringify({ allocations, body })).toBe(200)
      } else if (action < 8 && notes.size) {
        const [id] = pick([...notes])
        const current = await getNote(id)
        if (current.balance > 0) expect((await refund(id, { amount: 1 + random(current.balance) })).status).toBe(201)
        else if (current.refunds.length) expect((await send(`/api/credit-notes/${id}/refunds/${current.refunds[0]!.id}`, 'DELETE')).status).toBe(200)
      } else if (action < 9 && notes.size) {
        const [id] = pick([...notes])
        const current = await getNote(id)
        const { status } = await send(`/api/credit-notes/${id}`, 'PUT', form({ contactId: current.contact_id, version: current.version, lines: [line({ unitPrice: 10_000 + random(300_000) })] }))
        expect([200, 400], `note edit ${id}`).toContain(status)
      } else if (action < 10 && notes.size) {
        const [id] = pick([...notes])
        const { status } = await send(`/api/credit-notes/${id}`, 'DELETE')
        expect([200, 409]).toContain(status)
        if (status === 200) notes.delete(id)
      } else if (action < 11) {
        const who = pick(customers)
        const open = (await send<OpenItems>(`/api/payments/open?contact=${who.id}`)).body
        const allocations: { invoiceId: number | null; amount: number }[] = []
        for (const item of open.invoices) if (random(2)) allocations.push({ invoiceId: item.id, amount: 1 + random(item.available) })
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0))
        const { status, body } = await send<Body>('/api/payments', 'POST', { contactId: who.id, date: '2026-02-15', depositAccountId: cash.id, amount, allocations })
        expect(status, JSON.stringify(body)).toBe(201)
        payments.set(body.payment!.id, { version: 1, contactId: who.id })
      } else await invoice(20_000 + random(300_000), pick(customers))
      await check()
    }
    expect(notes.size + payments.size).toBeGreaterThan(0)
  })
})

describe('dates, the lock date, and a stale application', () => {
  it('refuses a refund dated before the credit note, and moving the note after its refund', async () => {
    const credit = await note({ date: '2026-03-01' })
    expect(await refund(credit.id, { date: '2026-02-28' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await refund(credit.id, { date: '2026-03-01' })).status).toBe(201)
    const current = await getNote(credit.id)
    expect(await send(`/api/credit-notes/${credit.id}`, 'PUT', form({ date: '2026-03-02', version: current.version }))).toMatchObject({ status: 400, body: { field: 'date' } })
  })

  it('keeps an application dated on or before the lock date as it is', async () => {
    const credit = await note()
    const due = await invoice(40_000)
    await apply(credit.id, { invoiceId: due.id, amount: 30_000 })
    await inDb((sql) => sql.exec("UPDATE credit_note_allocations SET date = '2026-02-21' WHERE credit_note_id = ?", credit.id))
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })).status).toBe(200)
    expect(await apply(credit.id, { invoiceId: due.id, amount: 20_000 })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount' } })
    expect(await apply(credit.id)).toMatchObject({ status: 400, body: { field: 'allocations' } })
    expect(await getInvoice(due.id)).toMatchObject({ credited_total: 30_000 })
  })

  it('refuses an application sent with an old version', async () => {
    const credit = await note()
    const due = await invoice(50_000)
    const put = (version: number, amount: number) => send(`/api/credit-notes/${credit.id}/apply`, 'PUT', { version, allocations: [{ invoiceId: due.id, amount }] })
    expect((await put(credit.version, 10_000)).status).toBe(200)
    expect(await put(credit.version, 20_000)).toMatchObject({ status: 409 })
  })
})

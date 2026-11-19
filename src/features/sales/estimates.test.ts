import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { ListPage } from '@/features/list/contract'
import type { Estimate, EstimateSummary, Invoice } from './contract'

type Body = { error?: string; field?: string; estimate?: Estimate; invoice?: Invoice; deleted?: boolean }

let cookie: string
let customer: Contact
let service: Account
let taxes: TaxRate[]

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: service.id, description: 'Jasa konsultasi', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ contactId: customer.id, date: '2026-02-10', lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/estimates', 'POST', form(over))
const invoiceFrom = (estimateId: number, over: Record<string, unknown> = {}) => send('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-12', status: 'posted', lines: [line()], estimateId, ...over })
const getEstimate = async (id: number) => (await send<Estimate>(`/api/estimates/${id}`)).body
const newCustomer = async (displayName = 'PT Lain') => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName })).body.contact

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  service = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items.find((a) => a.code === '4-10000')!
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya' })).body.contact
})

describe('saving an estimate', () => {
  it('numbers it, makes it a draft valid for 30 days, computes its totals, and posts nothing', async () => {
    const { status, body } = await create({ lines: [line({ taxRateId: tax('PPN11').id })] })
    expect(status).toBe(201)
    const estimate = body.estimate!
    expect(estimate).toMatchObject({ number: 'PN-00001', status: 'draft', date: '2026-02-10', expiry_date: '2026-03-12', total: 111_000, version: 1, contact_name: 'PT Maju Jaya', converted_invoice_id: null })
    expect(estimate.totals).toMatchObject({ netTotal: 100_000, taxTotal: 11_000, total: 111_000, groups: [{ rate: 1100, base: 100_000, tax: 11_000 }] })
    expect(estimate.lines).toEqual([expect.objectContaining({ line_no: 1, account_code: '4-10000', amount: 100_000, tax_rate: 1100 })])
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n).toBe(0))
    expect((await create({ expiryDate: '2026-02-28', number: 'QUO-9' })).body.estimate).toMatchObject({ number: 'QUO-9', expiry_date: '2026-02-28' })
  })

  it('applies a document discount and inclusive prices like an invoice', async () => {
    const { body } = await create({ pricesIncludeTax: true, discountValue: 1000, lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id })] })
    expect(body.estimate).toMatchObject({ discount_total: 11_100, total: 99_900 })
  })

  it('refuses what is wrong and says which field', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
    expect(await create({ contactId: vendor.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await create({ expiryDate: '2026-02-09' })).toMatchObject({ body: { field: 'expiryDate' } })
    expect(await create({ lines: [line({ accountId: 999 })] })).toMatchObject({ body: { field: 'lines.0.accountId' } })
    expect(await create({ lines: [] })).toMatchObject({ status: 400, body: { field: 'lines' } })
    expect(await create({ discountKind: 'amount', discountValue: 100_001 })).toMatchObject({ body: { field: 'discountValue' } })
    expect((await send<ListPage<EstimateSummary>>('/api/estimates')).body.total).toBe(0)
  })

  it('is not held back by the lock date or the books start, because it posts nothing', async () => {
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })
    expect((await create({ date: '2026-01-15' })).status).toBe(201)
    expect((await create({ date: '2025-06-01' })).status).toBe(201)
  })

  it('edits, bumps the version, and refuses a stale one', async () => {
    const estimate = (await create()).body.estimate!
    const edited = (await send(`/api/estimates/${estimate.id}`, 'PUT', form({ version: 1, notes: 'A', lines: [line({ unitPrice: 250_000 })] }))).body.estimate!
    expect(edited).toMatchObject({ total: 250_000, version: 2, notes: 'A', number: 'PN-00001', status: 'draft' })
    expect(await send(`/api/estimates/${estimate.id}`, 'PUT', form({ version: 1, notes: 'B' }))).toMatchObject({ status: 409 })
    expect((await getEstimate(estimate.id)).notes).toBe('A')
    expect((await send(`/api/estimates/${estimate.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/estimates/999', 'PUT', form({ version: 1 }))).status).toBe(404)
  })

  it('makes the customer undeletable', async () => {
    await create()
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
  })
})

describe('the status of an estimate', () => {
  it('is set by hand to draft, sent, accepted, or rejected, and never to converted', async () => {
    const estimate = (await create()).body.estimate!
    const set = (status: string) => send(`/api/estimates/${estimate.id}/status`, 'POST', { status })
    const sent = (await set('sent')).body.estimate!
    expect(sent.status).toBe('sent')
    expect(sent.sent_at).not.toBeNull()
    expect((await set('accepted')).body.estimate).toMatchObject({ status: 'accepted', sent_at: sent.sent_at })
    expect((await set('rejected')).body.estimate!.status).toBe('rejected')
    expect((await set('draft')).body.estimate!.status).toBe('draft')
    expect(await set('converted')).toMatchObject({ status: 400, body: { field: 'status' } })
    expect(await set('nonsense')).toMatchObject({ status: 400, body: { field: 'status' } })
    expect((await send(`/api/estimates/${estimate.id}/status`, 'POST', {})).status).toBe(400)
    expect((await send('/api/estimates/999/status', 'POST', { status: 'sent' })).status).toBe(404)
  })

  it('keeps the status when the estimate is edited', async () => {
    const estimate = (await create()).body.estimate!
    await send(`/api/estimates/${estimate.id}/status`, 'POST', { status: 'accepted' })
    expect((await send(`/api/estimates/${estimate.id}`, 'PUT', form({ version: 2, notes: 'x' }))).body.estimate!.status).toBe('accepted')
  })
})

describe('making an invoice of an estimate', () => {
  it('copies nothing by itself: the invoice is saved from the form with `estimateId`, and the estimate becomes converted and linked', async () => {
    const estimate = (await create({ lines: [line({ taxRateId: tax('PPN11').id })] })).body.estimate!
    const invoice = (await invoiceFrom(estimate.id, { lines: [line({ taxRateId: tax('PPN11').id })] })).body.invoice!
    expect(invoice).toMatchObject({ estimate_id: estimate.id, estimate_number: 'PN-00001' })
    expect(await getEstimate(estimate.id)).toMatchObject({ status: 'converted', converted_invoice_id: invoice.id, converted_invoice_number: invoice.number })
    expect((await send<ListPage<EstimateSummary>>('/api/estimates?status=converted')).body.items.map((e) => e.id)).toEqual([estimate.id])
  })

  it('cannot be done twice, nor for another customer (AC-F3-07)', async () => {
    const estimate = (await create()).body.estimate!
    const other = await newCustomer()
    expect(await invoiceFrom(estimate.id, { contactId: other.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const first = (await invoiceFrom(estimate.id)).body.invoice!
    expect(await invoiceFrom(estimate.id)).toMatchObject({ status: 409, body: { field: 'estimateId', error: `Penawaran PN-00001 sudah dijadikan faktur ${first.number}.` } })
    expect((await send<ListPage<{ id: number }>>('/api/invoices')).body.total).toBe(1)
    expect(await invoiceFrom(999)).toMatchObject({ status: 400, body: { field: 'estimateId' } })
  })

  it('locks the estimate until the invoice is deleted, then reopens it as accepted and can be converted again', async () => {
    const estimate = (await create()).body.estimate!
    const invoice = (await invoiceFrom(estimate.id)).body.invoice!
    expect(await send(`/api/estimates/${estimate.id}`, 'PUT', form({ version: (await getEstimate(estimate.id)).version }))).toMatchObject({ status: 409 })
    expect(await send(`/api/estimates/${estimate.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect(await send(`/api/estimates/${estimate.id}/status`, 'POST', { status: 'draft' })).toMatchObject({ status: 409 })
    expect((await send(`/api/invoices/${invoice.id}`, 'DELETE')).status).toBe(200)
    expect(await getEstimate(estimate.id)).toMatchObject({ status: 'accepted', converted_invoice_id: null, converted_invoice_number: null })
    expect((await invoiceFrom(estimate.id)).status).toBe(201)
  })

  it('leaves the estimate alone when the invoice is refused (AC-02), and ignores `estimateId` when an invoice is edited', async () => {
    const estimate = (await create()).body.estimate!
    expect(await invoiceFrom(estimate.id, { date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await getEstimate(estimate.id)).toMatchObject({ status: 'draft', converted_invoice_id: null })
    const invoice = (await send<Body>('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-12', status: 'draft', lines: [line()] })).body.invoice!
    const edited = await send(`/api/invoices/${invoice.id}`, 'PUT', { contactId: customer.id, date: '2026-02-12', status: 'draft', lines: [line()], estimateId: estimate.id, version: 1 })
    expect(edited.body.invoice).toMatchObject({ estimate_id: null })
    expect(await getEstimate(estimate.id)).toMatchObject({ status: 'draft' })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n).toBe(0))
  })

  it('posts the invoice normally: the estimate itself never reaches the ledger', async () => {
    const estimate = (await create()).body.estimate!
    const invoice = (await invoiceFrom(estimate.id)).body.invoice!
    const entries = (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=invoice&id=${invoice.id}`)).body.items
    expect(entries).toHaveLength(2)
    await inDb((sql) => expect(sql.exec("SELECT count(*) AS n FROM ledger_entries WHERE source_type = 'estimate'").one().n).toBe(0))
  })
})

describe('deleting and listing', () => {
  it('deletes an estimate with its lines', async () => {
    const estimate = (await create()).body.estimate!
    expect(await send(`/api/estimates/${estimate.id}`, 'DELETE')).toMatchObject({ status: 200, body: { deleted: true } })
    expect((await send(`/api/estimates/${estimate.id}`)).status).toBe(404)
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM estimate_lines').one().n).toBe(0))
    expect((await send('/api/estimates/999', 'DELETE')).status).toBe(404)
    expect((await send('/api/estimates/abc')).status).toBe(400)
  })

  it('filters by status, customer, search, and dates, and flags the expired ones', async () => {
    const other = await newCustomer('CV Sentosa')
    const old = (await create({ date: '2026-01-05', expiryDate: '2026-01-10', reference: 'RFQ-7' })).body.estimate!
    const fresh = (await create({ date: '2026-03-01', expiryDate: '2999-01-01', contactId: other.id })).body.estimate!
    const accepted = (await create({ date: '2026-01-06', expiryDate: '2026-01-10' })).body.estimate!
    await send(`/api/estimates/${accepted.id}/status`, 'POST', { status: 'accepted' })
    const list = async (query: string) => (await send<ListPage<EstimateSummary>>(`/api/estimates${query}`)).body.items
    expect((await list('')).map((e) => e.number)).toEqual(['PN-00002', 'PN-00003', 'PN-00001'])
    expect((await list('')).map((e) => [e.number, e.expired])).toEqual([['PN-00002', false], ['PN-00003', false], ['PN-00001', true]])
    expect((await list('?status=accepted')).map((e) => e.id)).toEqual([accepted.id])
    expect((await list('?status=draft,sent')).map((e) => e.id)).toEqual([fresh.id, old.id])
    expect((await list(`?contact=${other.id}`)).map((e) => e.id)).toEqual([fresh.id])
    expect((await list('?q=sentosa')).map((e) => e.id)).toEqual([fresh.id])
    expect((await list('?q=RFQ-7')).map((e) => e.id)).toEqual([old.id])
    expect((await list('?from=2026-03-01&to=2026-03-31')).map((e) => e.id)).toEqual([fresh.id])
    expect((await list('?sort=total')).length).toBe(3)
  })
})

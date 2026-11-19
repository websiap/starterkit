import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account } from '@/features/ledger/contract'
import { SHARE_TOKEN, type Estimate, type Invoice } from './contract'

let cookie: string
let customer: Contact
let service: Account

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; token?: string | null }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const line = (unitPrice = 100_000) => ({ accountId: service.id, description: 'Jasa konsultasi', quantity: 1000, unitPrice })
const invoice = async (over: Record<string, unknown> = {}, who = customer) =>
  (await send<{ invoice: Invoice }>('/api/invoices', 'POST', { contactId: who.id, date: '2026-02-10', status: 'posted', lines: [line()], ...over })).body.invoice
const estimate = async (over: Record<string, unknown> = {}) =>
  (await send<{ estimate: Estimate }>('/api/estimates', 'POST', { contactId: customer.id, date: '2026-02-10', lines: [line()], ...over })).body.estimate
const share = async (kind: 'invoices' | 'estimates', id: number, method = 'POST') => send<{ token: string | null }>(`/api/${kind}/${id}/share`, method)
const page = (path: string, headers: Record<string, string> = {}) => call(path, { headers })
const getInvoice = async (id: number) => (await send<Invoice>(`/api/invoices/${id}`)).body
const getEstimate = async (id: number) => (await send<Estimate>(`/api/estimates/${id}`)).body

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  service = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items.find((a) => a.code === '4-10000')!
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya', billingAddress: 'Jl. Sudirman 5, Jakarta' })).body.contact
  await send('/api/admin/settings/business', 'PUT', { changes: { 'business.bank': 'BCA 123 456 a.n. PT Usaha', 'business.footer': 'Terima kasih' } })
})

describe('making a public link', () => {
  it('makes an unguessable token the first time, and answers the same one after', async () => {
    const due = await invoice()
    const first = (await share('invoices', due.id)).body.token!
    expect(first).toMatch(SHARE_TOKEN)
    expect((await share('invoices', due.id)).body.token).toBe(first)
    const other = (await share('invoices', (await invoice()).id)).body.token
    expect(other).toMatch(SHARE_TOKEN)
    expect(other).not.toBe(first)
    expect(await getInvoice(due.id)).toMatchObject({ shared: true, viewed_at: null })
  })

  it('marks the invoice as sent, and a draft estimate as sent', async () => {
    const due = await invoice()
    expect(due.sent_at).toBeNull()
    await share('invoices', due.id)
    expect((await getInvoice(due.id)).sent_at).not.toBeNull()
    const quote = await estimate()
    expect(quote!.status).toBe('draft')
    await share('estimates', quote!.id)
    expect(await getEstimate(quote!.id)).toMatchObject({ status: 'sent', shared: true, version: quote!.version + 1 })
    const accepted = await estimate()
    await send(`/api/estimates/${accepted!.id}/status`, 'POST', { status: 'accepted' })
    await share('estimates', accepted!.id)
    expect((await getEstimate(accepted!.id)).status).toBe('accepted')
  })

  it('refuses a draft invoice, a missing document, and a signed-out caller', async () => {
    const draft = await invoice({ status: 'draft' })
    expect(await share('invoices', draft.id)).toMatchObject({ status: 409 })
    expect(await share('invoices', 999)).toMatchObject({ status: 404 })
    expect(await share('estimates', 999)).toMatchObject({ status: 404 })
    expect((await send('/api/invoices/1/share', 'POST', undefined, '')).status).toBe(401)
    expect((await send('/api/invoices/abc/share', 'POST')).status).toBe(400)
  })
})

describe('the public page', () => {
  it('shows the invoice signed out, with the business, the customer, the lines, and where to pay (AC-F3-06)', async () => {
    const due = await invoice({ reference: 'PO-77', notes: 'Mohon dibayar tepat waktu' })
    const token = (await share('invoices', due.id)).body.token!
    const response = await page(`/i/${token}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const html = await response.text()
    for (const text of [due.number, 'PT Maju Jaya', 'Jl. Sudirman 5, Jakarta', 'Jasa konsultasi', 'PO-77', 'Mohon dibayar tepat waktu', 'BCA 123 456 a.n. PT Usaha', 'Terima kasih', 'FAKTUR', 'noindex', 'Sisa tagihan']) expect(html, text).toContain(text)
    expect(html).toContain('100.000')
    expect(html).toContain(`document.title="${due.number} PT Maju Jaya`)
  })

  it('shows only its own document and never another one (AC-F3-06)', async () => {
    const other = await newCustomer('CV Rahasia')
    const mine = await invoice({ reference: 'MILIK-SAYA' })
    const theirs = await invoice({ reference: 'RAHASIA-LAIN', lines: [line(777_777)] }, other)
    const token = (await share('invoices', mine.id)).body.token!
    const html = await (await page(`/i/${token}`)).text()
    for (const text of [theirs.number, 'CV Rahasia', 'RAHASIA-LAIN', '777.777']) expect(html, text).not.toContain(text)
    await share('invoices', theirs.id)
    expect(await (await page(`/i/${token}`)).text()).not.toContain('RAHASIA-LAIN')
  })

  it('shows the estimate on /q and refuses a token on the wrong kind of page', async () => {
    const quote = (await estimate({ reference: 'RFQ-9', notes: 'Berlaku 30 hari' }))!
    const due = await invoice()
    const qToken = (await share('estimates', quote.id)).body.token!
    const iToken = (await share('invoices', due.id)).body.token!
    const html = await (await page(`/q/${qToken}`)).text()
    for (const text of [quote.number, 'PENAWARAN', 'RFQ-9', 'Berlaku 30 hari', 'Berlaku sampai']) expect(html, text).toContain(text)
    expect((await page(`/i/${qToken}`)).status).toBe(404)
    expect((await page(`/q/${iToken}`)).status).toBe(404)
  })

  it('says what is still owed, and the settled lines after payments and credits', async () => {
    const due = await invoice()
    await send('/api/payments', 'POST', { contactId: customer.id, date: '2026-02-15', depositAccountId: (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items.find((a) => a.type === 'cash')!.id, amount: 40_000, allocations: [{ invoiceId: due.id, amount: 40_000 }] })
    const token = (await share('invoices', due.id)).body.token!
    const html = await (await page(`/i/${token}`)).text()
    for (const text of ['Dibayar', '40.000', 'Sisa tagihan', '60.000']) expect(html, text).toContain(text)
  })

  it('never shows a write-off: what is owed still counts it', async () => {
    const due = await invoice()
    const expense = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items.find((a) => a.type === 'expense')!
    expect((await send(`/api/invoices/${due.id}/write-offs`, 'POST', { date: '2026-03-01', amount: 30_000, accountId: expense.id, memo: '' })).status).toBe(201)
    const token = (await share('invoices', due.id)).body.token!
    const html = await (await page(`/i/${token}`)).text()
    expect(html).not.toContain('Dihapus')
    expect(html).toContain('100.000')
    expect(html).not.toContain('70.000')
  })

  it('escapes what people typed, so a name cannot add markup', async () => {
    const evil = await newCustomer('<script>alert(1)</script>')
    const due = await invoice({ notes: '"><img src=x onerror=alert(2)>' }, evil)
    const token = (await share('invoices', due.id)).body.token!
    const html = await (await page(`/i/${token}`)).text()
    expect(html).not.toMatch(/<script>alert|<img src=x/)
    expect(html).toContain('&lt;script&gt;')
  })

  it('marks when it was viewed, at most once a minute', async () => {
    const due = await invoice()
    const token = (await share('invoices', due.id)).body.token!
    expect((await getInvoice(due.id)).viewed_at).toBeNull()
    await page(`/i/${token}`)
    const first = (await getInvoice(due.id)).viewed_at
    expect(first).not.toBeNull()
    await page(`/i/${token}`)
    expect((await getInvoice(due.id)).viewed_at).toBe(first)
    await inDb((sql) => sql.exec("UPDATE invoices SET viewed_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", due.id))
    await page(`/i/${token}`)
    expect((await getInvoice(due.id)).viewed_at).not.toBe('2020-01-01T00:00:00.000Z')
    const quote = (await estimate())!
    const qToken = (await share('estimates', quote.id)).body.token!
    await page(`/q/${qToken}`)
    expect((await getEstimate(quote.id)).viewed_at).not.toBeNull()
  })
})

describe('ending a public link', () => {
  it('stops working at once when replaced, and the new one works (AC-F3-06)', async () => {
    const due = await invoice()
    const old = (await share('invoices', due.id)).body.token!
    const fresh = (await share('invoices', due.id, 'PUT')).body.token!
    expect(fresh).toMatch(SHARE_TOKEN)
    expect(fresh).not.toBe(old)
    expect((await page(`/i/${old}`)).status).toBe(404)
    expect((await page(`/i/${fresh}`)).status).toBe(200)
  })

  it('stops working when sharing is stopped, until a new link is made', async () => {
    const quote = (await estimate())!
    const token = (await share('estimates', quote.id)).body.token!
    expect(await share('estimates', quote.id, 'DELETE')).toMatchObject({ status: 200, body: { token: null } })
    expect((await page(`/q/${token}`)).status).toBe(404)
    expect(await getEstimate(quote.id)).toMatchObject({ shared: false })
    const again = (await share('estimates', quote.id)).body.token!
    expect(again).not.toBe(token)
    expect((await page(`/q/${again}`)).status).toBe(200)
  })

  it('answers 404 for garbage, for an invoice that became a draft, and for a deleted document', async () => {
    for (const bad of ['abc', 'x'.repeat(43), 'x'.repeat(44), '../etc/passwd', `${'A'.repeat(42)}%00`]) expect((await page(`/i/${bad}`)).status, bad).toBe(404)
    const due = await invoice()
    const token = (await share('invoices', due.id)).body.token!
    const current = await getInvoice(due.id)
    await send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', status: 'draft', version: current.version, lines: [line()] })
    expect((await page(`/i/${token}`)).status).toBe(404)
    await send(`/api/invoices/${due.id}`, 'DELETE')
    expect((await page(`/i/${token}`)).status).toBe(404)
    const quote = (await estimate())!
    const qToken = (await share('estimates', quote.id)).body.token!
    await send(`/api/estimates/${quote.id}`, 'DELETE')
    expect((await page(`/q/${qToken}`)).status).toBe(404)
  })
})

async function newCustomer(displayName: string) {
  return (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName })).body.contact
}

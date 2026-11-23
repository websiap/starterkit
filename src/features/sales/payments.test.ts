import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, JournalReport, SourceEntry } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { ArAging, Invoice, OpenItems, Payment, PaymentSummary } from './contract'
import { invoiceStatus } from './invoices'

type Body = { error?: string; field?: string; payment?: Payment; invoice?: Invoice; deleted?: boolean }

let cookie: string
let accounts: Account[]
let customer: Contact
let cash: Account
let bank: Account
let service: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=payment_received&id=${id}`)).body.items
const balanceOf = async (id: number) => (await send<Contact>(`/api/contacts/${id}`)).body.balance
const getInvoice = async (id: number) => (await send<Invoice>(`/api/invoices/${id}`)).body

const line = (unitPrice: number) => ({ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice })
async function invoice(total = 100_000, over: Record<string, unknown> = {}, who = customer) {
  const { body } = await send('/api/invoices', 'POST', { contactId: who.id, date: '2026-02-10', status: 'posted', lines: [line(total)], ...over })
  expect(body.invoice, JSON.stringify(body)).toBeDefined()
  return body.invoice!
}
const form = (over: Record<string, unknown> = {}) => ({ contactId: customer.id, date: '2026-02-15', depositAccountId: cash.id, amount: 100_000, allocations: [], ...over })
const pay = (over: Record<string, unknown> = {}) => send('/api/payments', 'POST', form(over))
const newCustomer = async (over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Lain', ...over })).body.contact

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  cash = accounts.find((a) => a.type === 'cash')!
  bank = accounts.find((a) => a.type === 'bank')!
  service = account('4-10000')
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya', paymentTermsDays: 14 })).body.contact
})

describe('recording a payment', () => {
  it('debits the deposit account, credits the customer\'s receivable, and lowers the invoice balance', async () => {
    const due = await invoice(100_000)
    const { status, body } = await pay({ amount: 100_000, allocations: [{ invoiceId: due.id, amount: 100_000 }], reference: 'TRF-1' })
    expect(status).toBe(201)
    const payment = body.payment!
    expect(payment).toMatchObject({ number: 'PB-00001', amount: 100_000, unapplied: 0, contact_name: 'PT Maju Jaya', reference: 'TRF-1', version: 1, currency_code: 'IDR', allocations: [{ invoice_id: due.id, invoice_number: due.number, amount: 100_000 }] })
    expect((await entriesOf(payment.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 100_000, 0], ['1-10100', 0, 100_000]])
    expect(await getInvoice(due.id)).toMatchObject({ paid_total: 100_000, balance: 0, status: 'paid', payments: [{ payment_id: payment.id, number: 'PB-00001', amount: 100_000 }] })
    expect(await balanceOf(customer.id)).toBe(0)
  })

  it('leaves an invoice partial until the rest is paid', async () => {
    const due = await invoice(100_000)
    await pay({ amount: 30_000, allocations: [{ invoiceId: due.id, amount: 30_000 }] })
    expect(await getInvoice(due.id)).toMatchObject({ status: 'partial', balance: 70_000, paid_total: 30_000 })
    await pay({ amount: 70_000, depositAccountId: bank.id, allocations: [{ invoiceId: due.id, amount: 70_000 }] })
    expect(await getInvoice(due.id)).toMatchObject({ status: 'paid', balance: 0, payments: [expect.objectContaining({ number: 'PB-00002' }), expect.objectContaining({ number: 'PB-00001' })] })
  })

  it('counts the payments of an invoice in the list, and sorts by it', async () => {
    const [once, twice, none] = [await invoice(100_000), await invoice(100_000), await invoice(100_000)]
    await pay({ amount: 100_000, allocations: [{ invoiceId: once.id, amount: 100_000 }] })
    await pay({ amount: 40_000, allocations: [{ invoiceId: twice.id, amount: 40_000 }] })
    await pay({ amount: 60_000, allocations: [{ invoiceId: twice.id, amount: 60_000 }] })
    const { body } = await send<ListPage<{ id: number; payment_count: number }>>('/api/invoices?sort=-payments')
    expect(body.items.map((i) => [i.id, i.payment_count])).toEqual([[twice.id, 2], [once.id, 1], [none.id, 0]])
    expect((await getInvoice(twice.id)).payment_count).toBe(2)
  })

  it('spreads one payment over several invoices', async () => {
    const [a, b] = [await invoice(60_000), await invoice(40_000)]
    await pay({ amount: 100_000, allocations: [{ invoiceId: a.id, amount: 60_000 }, { invoiceId: b.id, amount: 40_000 }] })
    expect((await getInvoice(a.id)).status).toBe('paid')
    expect((await getInvoice(b.id)).status).toBe('paid')
  })

  it('keeps what is not allocated as credit the customer still has, in the receivable and on the contact (AC-F3-04)', async () => {
    const due = await invoice(100_000)
    const payment = (await pay({ amount: 130_000, allocations: [{ invoiceId: due.id, amount: 100_000 }] })).body.payment!
    expect(payment.unapplied).toBe(30_000)
    expect((await entriesOf(payment.id)).find((e) => e.account_code === '1-10100')).toMatchObject({ credit: 130_000 })
    expect(await balanceOf(customer.id)).toBe(-30_000)
    expect((await send<ListPage<PaymentSummary>>('/api/payments?credit=open')).body.items.map((p) => p.id)).toEqual([payment.id])
    const loose = (await pay({ amount: 5_000 })).body.payment!
    expect(loose).toMatchObject({ unapplied: 5_000, allocations: [] })
    expect((await send<OpenItems>(`/api/payments/open?contact=${customer.id}`)).body.credit).toBe(35_000)
  })

  it('refuses what is wrong and says which field', async () => {
    const due = await invoice(100_000)
    const draft = await invoice(50_000, { status: 'draft' })
    const stranger = await newCustomer()
    const theirs = await invoice(10_000, {}, stranger)
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
    const allocate = (...allocations: { invoiceId: number | null; amount: number }[]) => ({ amount: 500_000, allocations })
    expect(await pay({ contactId: vendor.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await pay({ depositAccountId: service.id })).toMatchObject({ body: { field: 'depositAccountId', error: 'Rekening penerima harus akun kas atau bank.' } })
    expect(await pay({ depositAccountId: 99_999 })).toMatchObject({ body: { field: 'depositAccountId' } })
    expect(await pay(allocate({ invoiceId: due.id, amount: 100_001 }))).toMatchObject({ body: { field: 'allocations.0.amount' } })
    expect(await pay(allocate({ invoiceId: draft.id, amount: 1 }))).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await pay(allocate({ invoiceId: theirs.id, amount: 1 }))).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await pay(allocate({ invoiceId: 99_999, amount: 1 }))).toMatchObject({ body: { field: 'allocations.0.invoiceId' } })
    expect(await pay(allocate({ invoiceId: due.id, amount: 1 }, { invoiceId: due.id, amount: 1 }))).toMatchObject({ body: { field: 'allocations.1.invoiceId' } })
    expect(await pay({ amount: 10, allocations: [{ invoiceId: due.id, amount: 11 }] })).toMatchObject({ body: { field: 'amount' } })
    expect(await pay({ amount: 0 })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect(await pay(allocate({ invoiceId: null, amount: 1 }))).toMatchObject({ body: { field: 'allocations.0.amount' } })
    expect((await send<ListPage<PaymentSummary>>('/api/payments')).body.total).toBe(0)
    expect(await getInvoice(due.id)).toMatchObject({ paid_total: 0, status: 'unpaid' })
  })

  it('rolls everything back when posting refuses: no payment, no allocation, no number used (AC-02)', async () => {
    const due = await invoice(100_000)
    await send(`/api/ledger/accounts/${cash.id}/active`, 'POST', { active: false })
    expect(await pay({ amount: 100_000, allocations: [{ invoiceId: due.id, amount: 100_000 }] })).toMatchObject({ status: 400, body: { field: 'depositAccountId' } })
    expect((await getInvoice(due.id))).toMatchObject({ paid_total: 0, status: 'unpaid' })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM payment_received_allocations').one().n).toBe(0))
    expect((await pay({ depositAccountId: bank.id })).body.payment!.number).toBe('PB-00001')
  })

  it('refuses dates before the books start and on or before the lock date, on create, edit, and delete (AC-05)', async () => {
    expect(await pay({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    const early = (await pay({ date: '2026-02-15' })).body.payment!
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })).status).toBe(200)
    expect(await pay({ date: '2026-02-28' })).toMatchObject({ body: { field: 'date' } })
    expect(await send(`/api/payments/${early.id}`, 'PUT', form({ version: 1, date: '2026-03-05' }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/payments/${early.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await pay({ date: '2026-03-01' })).status).toBe(201)
  })

  it('shows its number in the journal report and numbers in sequence', async () => {
    const first = (await pay()).body.payment!
    expect((await pay({ number: 'PB-00002' })).body.payment!.number).toBe('PB-00002')
    expect((await pay()).body.payment!.number).toBe('PB-00003')
    expect(await pay({ number: 'PB-00001' })).toMatchObject({ status: 400, body: { field: 'number' } })
    const report = (await send<JournalReport>('/api/ledger/reports/journal?from=2026-02-01&to=2026-02-28')).body
    expect(report.sources).toContainEqual(expect.objectContaining({ source_type: 'payment_received', source_id: first.id, number: 'PB-00001' }))
  })

  it('makes the customer undeletable', async () => {
    await pay()
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
  })
})

describe('a bank fee (F5 S5)', () => {
  it('settles the whole amount, puts the amount less the fee in the bank, and the fee in its expense account (AC-F5-05)', async () => {
    const due = await invoice(1_000_000)
    const fee = account('6-10700')
    const { status, body } = await pay({ amount: 1_000_000, depositAccountId: bank.id, fee: 2_500, feeAccountId: fee.id, allocations: [{ invoiceId: due.id, amount: 1_000_000 }] })
    expect(status, JSON.stringify(body)).toBe(201)
    expect(body.payment).toMatchObject({ amount: 1_000_000, unapplied: 0, fee: 2_500, fee_account_id: fee.id, fee_account_name: '6-10700 Beban Administrasi Bank' })
    expect((await entriesOf(body.payment!.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[bank.code, 997_500, 0], ['1-10100', 0, 1_000_000], ['6-10700', 2_500, 0]])
    expect(await getInvoice(due.id)).toMatchObject({ paid_total: 1_000_000, status: 'paid' })
    expect(await balanceOf(customer.id)).toBe(0)
    expect((await send<ArAging>('/api/receivables/aging?date=2026-03-31')).body.total).toBe(0)
  })

  it('re-posts when the fee is changed or taken away, and keeps no account without a fee', async () => {
    const fee = account('6-10700')
    const first = (await pay({ amount: 50_000, fee: 1_000, feeAccountId: fee.id })).body.payment!
    const changed = (await send(`/api/payments/${first.id}`, 'PUT', form({ amount: 50_000, fee: 6_500, feeAccountId: fee.id, version: 1 }))).body.payment!
    expect((await entriesOf(first.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 43_500, 0], ['1-10100', 0, 50_000], ['6-10700', 6_500, 0]])
    const none = (await send(`/api/payments/${first.id}`, 'PUT', form({ amount: 50_000, fee: 0, feeAccountId: fee.id, version: changed.version }))).body.payment!
    expect(none).toMatchObject({ fee: 0, fee_account_id: null, fee_account_name: null })
    expect((await entriesOf(first.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 50_000, 0], ['1-10100', 0, 50_000]])
  })

  it('refuses a fee not below the amount, without an account, or or to an account that is not an active expense', async () => {
    const fee = account('6-10700')
    expect(await pay({ amount: 10_000, fee: 10_000, feeAccountId: fee.id })).toMatchObject({ status: 400, body: { field: 'fee' } })
    expect(await pay({ fee: -1, feeAccountId: fee.id })).toMatchObject({ status: 400, body: { field: 'fee' } })
    expect(await pay({ fee: 1_000 })).toMatchObject({ status: 400, body: { field: 'feeAccountId', error: 'Pilih akun biaya bank.' } })
    expect(await pay({ fee: 1_000, feeAccountId: service.id })).toMatchObject({ status: 400, body: { field: 'feeAccountId' } })
    expect(await pay({ fee: 1_000, feeAccountId: 99_999 })).toMatchObject({ status: 400, body: { field: 'feeAccountId' } })
    expect((await send<ListPage<PaymentSummary>>('/api/payments')).body.total).toBe(0)
    const spare = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-10701', name: 'Biaya Transfer', type: 'expense' })).body.account
    expect((await pay({ fee: 1_000, feeAccountId: spare.id })).status).toBe(201)
    expect(await inDb((sql) => sql.exec<{ n: number }>("SELECT count(*) AS n FROM ledger_entries WHERE source_type = 'payment_received'").one().n)).toBe(3)
    expect((await send(`/api/ledger/accounts/${spare.id}/active`, 'POST', { active: false, confirm: true })).status).toBe(200)
    expect(await pay({ fee: 1_000, feeAccountId: spare.id })).toMatchObject({ status: 400, body: { field: 'feeAccountId' } })
  })
})

describe('editing and deleting a payment', () => {
  it('moves money between invoices when the allocations change', async () => {
    const [a, b] = [await invoice(100_000), await invoice(100_000)]
    const payment = (await pay({ amount: 100_000, allocations: [{ invoiceId: a.id, amount: 100_000 }] })).body.payment!
    const edited = (await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 1, amount: 120_000, allocations: [{ invoiceId: b.id, amount: 100_000 }] }))).body.payment!
    expect(edited).toMatchObject({ amount: 120_000, unapplied: 20_000, version: 2, number: 'PB-00001' })
    expect(await getInvoice(a.id)).toMatchObject({ paid_total: 0, status: 'unpaid', balance: 100_000 })
    expect(await getInvoice(b.id)).toMatchObject({ paid_total: 100_000, status: 'paid' })
    expect((await entriesOf(payment.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 120_000, 0], ['1-10100', 0, 120_000]])
    expect(await balanceOf(customer.id)).toBe(100_000 + 100_000 - 120_000)
  })

  it('can apply the credit of a payment later by editing it', async () => {
    const payment = (await pay({ amount: 80_000 })).body.payment!
    const due = await invoice(100_000)
    expect(await balanceOf(customer.id)).toBe(20_000)
    const edited = (await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 1, amount: 80_000, allocations: [{ invoiceId: due.id, amount: 80_000 }] }))).body.payment!
    expect(edited.unapplied).toBe(0)
    expect(await getInvoice(due.id)).toMatchObject({ status: 'partial', balance: 20_000 })
  })

  it('may keep an invoice it has already paid in full, and may change the customer', async () => {
    const due = await invoice(100_000)
    const payment = (await pay({ amount: 100_000, allocations: [{ invoiceId: due.id, amount: 100_000 }] })).body.payment!
    expect((await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 1, reference: 'ubah', allocations: [{ invoiceId: due.id, amount: 100_000 }] }))).status).toBe(200)
    const other = await newCustomer()
    const moved = await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 2, contactId: other.id, allocations: [] }))
    expect(moved.body.payment).toMatchObject({ contact_id: other.id, unapplied: 100_000 })
    expect(await getInvoice(due.id)).toMatchObject({ paid_total: 0, status: 'unpaid' })
    expect(await balanceOf(other.id)).toBe(-100_000)
    expect(await balanceOf(customer.id)).toBe(100_000)
  })

  it('refuses a stale version and a bad edit, and changes nothing', async () => {
    const due = await invoice(100_000)
    const payment = (await pay({ amount: 100_000, allocations: [{ invoiceId: due.id, amount: 100_000 }] })).body.payment!
    expect((await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 1, notes: 'A', allocations: [{ invoiceId: due.id, amount: 100_000 }] }))).status).toBe(200)
    expect(await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 1, notes: 'B' }))).toMatchObject({ status: 409 })
    expect((await send(`/api/payments/${payment.id}`, 'PUT', form({ version: 2, allocations: [{ invoiceId: due.id, amount: 100_001 }], amount: 200_000 }))).body.field).toBe('allocations.0.amount')
    expect(await getInvoice(due.id)).toMatchObject({ paid_total: 100_000, status: 'paid' })
    expect((await send(`/api/payments/${payment.id}`, 'PUT', form())).status).toBe(400)
    expect((await send('/api/payments/999', 'PUT', form({ version: 1 }))).status).toBe(404)
  })

  it('gives every allocated invoice its balance and status back when deleted (AC-F3-03)', async () => {
    const [a, b] = [await invoice(60_000), await invoice(90_000)]
    const payment = (await pay({ amount: 100_000, allocations: [{ invoiceId: a.id, amount: 60_000 }, { invoiceId: b.id, amount: 40_000 }] })).body.payment!
    expect(await getInvoice(a.id)).toMatchObject({ status: 'paid' })
    expect(await getInvoice(b.id)).toMatchObject({ status: 'partial', balance: 50_000 })
    expect(await send(`/api/payments/${payment.id}`, 'DELETE')).toMatchObject({ status: 200, body: { deleted: true } })
    expect(await getInvoice(a.id)).toMatchObject({ status: 'unpaid', paid_total: 0, balance: 60_000, payments: [] })
    expect(await getInvoice(b.id)).toMatchObject({ status: 'unpaid', paid_total: 0, balance: 90_000 })
    expect(await entriesOf(payment.id)).toEqual([])
    expect((await send(`/api/payments/${payment.id}`)).status).toBe(404)
    expect(await balanceOf(customer.id)).toBe(150_000)
    expect((await send('/api/payments/999', 'DELETE')).status).toBe(404)
  })

  it('stops an invoice that has a payment from being deleted or cut below it, until the payment is gone (AC-F3-02)', async () => {
    const due = await invoice(100_000)
    const payment = (await pay({ amount: 60_000, allocations: [{ invoiceId: due.id, amount: 60_000 }] })).body.payment!
    expect(await send(`/api/invoices/${due.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const edit = (total: number, version: number) => send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', status: 'posted', version, lines: [line(total)] })
    expect(await edit(59_999, (await getInvoice(due.id)).version)).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    expect((await edit(60_000, (await getInvoice(due.id)).version)).body.invoice).toMatchObject({ status: 'paid', balance: 0 })
    await send(`/api/payments/${payment.id}`, 'DELETE')
    expect((await getInvoice(due.id))).toMatchObject({ status: 'unpaid', balance: 60_000 })
    expect((await send(`/api/invoices/${due.id}`, 'DELETE')).status).toBe(200)
  })
})

describe('the customer\'s opening balance', () => {
  async function withOpening(amount: number) {
    return (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Saldo Awal', openingBalance: amount })).body.contact
  }

  it('can be paid in part, and what is left is what stays open (AC-F3-08)', async () => {
    const owner = await withOpening(1_000_000)
    expect((await send<OpenItems>(`/api/payments/open?contact=${owner.id}`)).body.opening).toEqual({ available: 1_000_000, allocated: 0 })
    const payment = (await pay({ contactId: owner.id, amount: 400_000, allocations: [{ invoiceId: null, amount: 400_000 }] })).body.payment!
    expect(payment.allocations).toEqual([{ invoice_id: null, invoice_number: null, amount: 400_000 }])
    expect((await send<OpenItems>(`/api/payments/open?contact=${owner.id}`)).body.opening).toEqual({ available: 600_000, allocated: 0 })
    expect((await send<OpenItems>(`/api/payments/open?contact=${owner.id}&payment=${payment.id}`)).body.opening).toEqual({ available: 1_000_000, allocated: 400_000 })
    expect(await balanceOf(owner.id)).toBe(600_000)
    expect(await pay({ contactId: owner.id, amount: 600_001, allocations: [{ invoiceId: null, amount: 600_001 }] })).toMatchObject({ body: { field: 'allocations.0.amount' } })
    expect((await pay({ contactId: owner.id, amount: 600_000, allocations: [{ invoiceId: null, amount: 600_000 }] })).status).toBe(201)
    expect((await send<OpenItems>(`/api/payments/open?contact=${owner.id}`)).body.opening.available).toBe(0)
  })

  it('cannot be lowered below what was paid against it, from the customer or the opening balance page', async () => {
    const owner = await withOpening(1_000_000)
    const payment = (await pay({ contactId: owner.id, amount: 400_000, allocations: [{ invoiceId: null, amount: 400_000 }] })).body.payment!
    const current = (await send<Contact>(`/api/contacts/${owner.id}`)).body
    const update = (openingBalance: number) => send(`/api/contacts/${owner.id}`, 'PUT', { kind: 'customer', displayName: current.display_name, paymentTermsDays: 0, version: current.version, openingBalance })
    expect(await update(399_999)).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect(await update(0)).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect((await update(400_000)).status).toBe(200)
    const opening = (await send<{ version: number; lines: { accountId: number; contactId: number | null; debit: number; credit: number }[] }>('/api/ledger/opening-balances')).body
    expect(await send('/api/ledger/opening-balances', 'PUT', { version: opening.version, lines: [] })).toMatchObject({ status: 400 })
    await send(`/api/payments/${payment.id}`, 'DELETE')
    expect((await send('/api/ledger/opening-balances', 'PUT', { version: opening.version, lines: [] })).status).toBe(200)
  })

  it('counts only the receivable lines of the customer against what was paid', async () => {
    const owner = await withOpening(1_000_000)
    await pay({ contactId: owner.id, amount: 400_000, allocations: [{ invoiceId: null, amount: 400_000 }] })
    const opening = (await send<{ version: number; lines: { accountId: number; contactId: number | null; debit: number; credit: number }[] }>('/api/ledger/opening-balances')).body
    // A line of the same customer on another account does not lower the receivable opening balance.
    const lines = [...opening.lines, { accountId: cash.id, contactId: owner.id, debit: 0, credit: 700_000 }]
    expect((await send('/api/ledger/opening-balances', 'PUT', { version: opening.version, lines })).status).toBe(200)
  })

  it('is not open for a customer that has none, and is kept when a payment is edited', async () => {
    expect(await pay({ amount: 10, allocations: [{ invoiceId: null, amount: 10 }] })).toMatchObject({ body: { field: 'allocations.0.amount', error: 'Pelanggan ini tidak punya saldo awal yang masih terbuka.' } })
    const owner = await withOpening(500_000)
    const payment = (await pay({ contactId: owner.id, amount: 500_000, allocations: [{ invoiceId: null, amount: 500_000 }] })).body.payment!
    expect((await send(`/api/payments/${payment.id}`, 'PUT', form({ contactId: owner.id, version: 1, amount: 500_000, allocations: [{ invoiceId: null, amount: 500_000 }], notes: 'sama' }))).status).toBe(200)
  })
})

describe('open items and the list', () => {
  it('lists the open invoices oldest due first, without drafts and paid ones, and counts the edited payment\'s own', async () => {
    const [late, soon, paid] = [await invoice(100_000, { date: '2026-01-05', dueDate: '2026-01-06' }), await invoice(50_000, { date: '2026-01-06', dueDate: '2026-03-01' }), await invoice(30_000)]
    await invoice(10_000, { status: 'draft' })
    const settle = (await pay({ amount: 30_000, allocations: [{ invoiceId: paid.id, amount: 30_000 }] })).body.payment!
    const open = (await send<OpenItems>(`/api/payments/open?contact=${customer.id}`)).body
    expect(open.invoices.map((i) => [i.number, i.available, i.allocated])).toEqual([[late.number, 100_000, 0], [soon.number, 50_000, 0]])
    const editing = (await send<OpenItems>(`/api/payments/open?contact=${customer.id}&payment=${settle.id}`)).body
    expect(editing.invoices.map((i) => [i.number, i.available, i.allocated])).toEqual([[late.number, 100_000, 0], [paid.number, 30_000, 30_000], [soon.number, 50_000, 0]])
    expect((await send('/api/payments/open?contact=abc')).status).toBe(400)
  })

  it('filters by customer, search, credit, and dates', async () => {
    const other = await newCustomer({ displayName: 'CV Sentosa' })
    await pay({ date: '2026-01-10', reference: 'TRF-77' })
    await pay({ date: '2026-02-10', contactId: other.id, amount: 5_000 })
    const numbers = async (query: string) => (await send<ListPage<PaymentSummary>>(`/api/payments${query}`)).body.items.map((p) => p.number)
    expect(await numbers('')).toEqual(['PB-00002', 'PB-00001'])
    expect(await numbers(`?contact=${other.id}`)).toEqual(['PB-00002'])
    expect(await numbers('?q=sentosa')).toEqual(['PB-00002'])
    expect(await numbers('?q=TRF-77')).toEqual(['PB-00001'])
    expect(await numbers('?from=2026-02-01&to=2026-02-28')).toEqual(['PB-00002'])
    expect(await numbers('?credit=open')).toEqual(['PB-00002', 'PB-00001'])
    expect((await send<ListPage<PaymentSummary>>('/api/payments')).body.items[0]).toMatchObject({ deposit_account_name: `${cash.code} ${cash.name}`, unapplied: 5_000 })
    expect((await send('/api/payments/abc')).status).toBe(400)
  })
})

describe('any sequence of invoices and payments', () => {
  it('keeps every balance consistent: paid totals equal their allocations, never above the total, receivable equals what is owed (AC-F3-02, AC-01)', async () => {
    const alpha = await newCustomer({ displayName: 'Alpha', openingBalance: 500_000 })
    const beta = await newCustomer({ displayName: 'Beta' })
    const customers = [alpha, beta]
    let seed = 20261119
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const payments = new Map<number, { version: number; contactId: number }>()
    const invoices = new Map<number, number>()
    for (let i = 0; i < 4; i++) { const who = pick(customers); invoices.set((await invoice(50_000 + random(250_000), {}, who)).id, 1) }

    async function check() {
      await inDb((sql) => {
        for (const row of sql.exec<{ id: number; total: number; paid_total: number; credited_total: number; written_off_total: number; status: string; allocated: number }>(
          'SELECT i.id, i.total, i.paid_total, i.credited_total, i.written_off_total, i.status, (SELECT coalesce(sum(amount), 0) FROM payment_received_allocations WHERE invoice_id = i.id) AS allocated FROM invoices i').toArray()) {
          expect(row.paid_total, `invoice ${row.id} paid`).toBe(row.allocated)
          expect(row.paid_total + row.credited_total + row.written_off_total, `invoice ${row.id} settled`).toBeLessThanOrEqual(row.total)
          if (row.status !== 'draft') expect(row.status, `invoice ${row.id} status`).toBe(invoiceStatus(row.total, row.paid_total + row.credited_total + row.written_off_total))
        }
        for (const who of customers) {
          const owed = sql.exec<{ n: number }>("SELECT coalesce(sum(total), 0) AS n FROM invoices WHERE contact_id = ? AND status != 'draft'", who.id).one().n
            + sql.exec<{ n: number }>("SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'", who.id).one().n
            - sql.exec<{ n: number }>('SELECT coalesce(sum(amount), 0) AS n FROM payments_received WHERE contact_id = ?', who.id).one().n
          const ledger = sql.exec<{ n: number }>('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ?', who.id).one().n
          expect(ledger, `${who.display_name} receivable`).toBe(owed)
        }
        const total = sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one()
        expect(total.debit).toBe(total.credit)
        const unapplied = sql.exec<{ id: number; amount: number; unapplied: number; allocated: number }>('SELECT p.id, p.amount, p.unapplied, (SELECT coalesce(sum(amount), 0) FROM payment_received_allocations WHERE payment_id = p.id) AS allocated FROM payments_received p').toArray()
        for (const p of unapplied) expect(p.unapplied, `payment ${p.id}`).toBe(p.amount - p.allocated)
      })
    }

    for (let step = 0; step < 90; step++) {
      const action = random(10)
      if (action < 4) {
        const who = pick(customers)
        const open = (await send<OpenItems>(`/api/payments/open?contact=${who.id}`)).body
        const allocations: { invoiceId: number | null; amount: number }[] = []
        for (const item of open.invoices) if (random(2)) allocations.push({ invoiceId: item.id, amount: 1 + random(item.available) })
        if (open.opening.available > 0 && random(2)) allocations.push({ invoiceId: null, amount: 1 + random(open.opening.available) })
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0) + (random(3) === 0 ? random(20_000) : 0))
        const { status, body } = await pay({ contactId: who.id, amount, allocations })
        expect(status, JSON.stringify(body)).toBe(201)
        payments.set(body.payment!.id, { version: 1, contactId: who.id })
      } else if (action < 6 && payments.size) {
        const [id, state] = pick([...payments])
        const open = (await send<OpenItems>(`/api/payments/open?contact=${state.contactId}&payment=${id}`)).body
        const allocations: { invoiceId: number | null; amount: number }[] = []
        for (const item of open.invoices) if (random(2)) allocations.push({ invoiceId: item.id, amount: 1 + random(item.available) })
        if (open.opening.available > 0 && random(2)) allocations.push({ invoiceId: null, amount: 1 + random(open.opening.available) })
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0) + random(10_000))
        const { status, body } = await send(`/api/payments/${id}`, 'PUT', form({ contactId: state.contactId, amount, allocations, version: state.version }))
        expect(status, JSON.stringify(body)).toBe(200)
        payments.set(id, { ...state, version: state.version + 1 })
      } else if (action < 7 && payments.size) {
        const [id] = pick([...payments])
        expect((await send(`/api/payments/${id}`, 'DELETE')).status).toBe(200)
        payments.delete(id)
      } else if (action < 8) {
        const who = pick(customers)
        invoices.set((await invoice(20_000 + random(300_000), {}, who)).id, 1)
      } else if (action < 9 && invoices.size) {
        const [id] = pick([...invoices])
        const current = await getInvoice(id)
        const { status } = await send(`/api/invoices/${id}`, 'PUT', { contactId: current.contact_id, date: current.date, status: 'posted', version: current.version, lines: [line(10_000 + random(300_000))] })
        expect([200, 400], `invoice edit ${id}`).toContain(status)
      } else if (invoices.size) {
        const [id] = pick([...invoices])
        const { status } = await send(`/api/invoices/${id}`, 'DELETE')
        expect([200, 409]).toContain(status)
        if (status === 200) invoices.delete(id)
      }
      await check()
    }
    expect(payments.size + invoices.size).toBeGreaterThan(0)
  })
})

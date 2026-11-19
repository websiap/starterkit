import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, JournalReport, SourceEntry } from '@/features/ledger/contract'
import type { Invoice, InvoiceSummary } from './contract'
import type { ListPage } from '@/features/list/contract'
import { invoiceStatus } from './invoices'

type Body = { error?: string; field?: string; invoice?: Invoice }

let cookie: string
let customer: Contact
let service: Account
let cash: Account
let badDebt: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const getInvoice = async (id: number) => (await send<Invoice>(`/api/invoices/${id}`)).body
const balanceOf = async (id: number) => (await send<Contact>(`/api/contacts/${id}`)).body.balance
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=invoice_write_off&id=${id}`)).body.items
async function invoice(total = 100_000, over: Record<string, unknown> = {}) {
  const { body } = await send('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-10', status: 'posted', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: total }], ...over })
  expect(body.invoice, JSON.stringify(body)).toBeDefined()
  return body.invoice!
}
const writeOff = (id: number, over: Record<string, unknown> = {}) => send(`/api/invoices/${id}/write-offs`, 'POST', { date: '2026-03-01', amount: 10_000, ...over })
const pay = (id: number, amount: number) => send('/api/payments', 'POST', { contactId: customer.id, date: '2026-02-15', depositAccountId: cash.id, amount, allocations: [{ invoiceId: id, amount }] })

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  service = accounts.find((a) => a.code === '4-10000')!
  cash = accounts.find((a) => a.type === 'cash')!
  badDebt = accounts.find((a) => a.code === '6-10900')!
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya' })).body.contact
})

describe('writing off a bad debt', () => {
  it('debits the expense account and credits the customer\'s receivable, and lowers the invoice balance', async () => {
    const due = await invoice(100_000)
    const { status, body } = await writeOff(due.id, { amount: 30_000, memo: 'Pelanggan bangkrut' })
    expect(status).toBe(201)
    expect(body.invoice).toMatchObject({ written_off_total: 30_000, balance: 70_000, status: 'partial', write_offs: [{ date: '2026-03-01', amount: 30_000, memo: 'Pelanggan bangkrut', account_name: `${badDebt.code} ${badDebt.name}` }] })
    const id = body.invoice!.write_offs[0]!.id
    expect((await entriesOf(id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['6-10900', 30_000, 0], ['1-10100', 0, 30_000]])
    await inDb((sql) => expect(sql.exec("SELECT count(*) AS n FROM ledger_entries WHERE source_type = 'invoice_write_off' AND contact_id = ?", customer.id).one().n).toBe(1))
    expect(await balanceOf(customer.id)).toBe(70_000)
  })

  it('can be partial and repeated, and the invoice is settled when all of it is gone', async () => {
    const due = await invoice(100_000)
    await writeOff(due.id, { amount: 40_000 })
    expect((await getInvoice(due.id)).balance).toBe(60_000)
    const last = (await writeOff(due.id, { amount: 60_000 })).body.invoice!
    expect(last).toMatchObject({ written_off_total: 100_000, balance: 0, status: 'paid' })
    expect(last.write_offs).toHaveLength(2)
    expect(await balanceOf(customer.id)).toBe(0)
    expect(await writeOff(due.id, { amount: 1 })).toMatchObject({ status: 400, body: { field: 'amount', error: 'Faktur ini sudah tidak punya sisa tagihan.' } })
  })

  it('can be removed one by one, giving the balance and status back (AC-F3-09)', async () => {
    const due = await invoice(100_000)
    const first = (await writeOff(due.id, { amount: 40_000 })).body.invoice!.write_offs[0]!
    await writeOff(due.id, { amount: 30_000 })
    const removed = (await send<Body>(`/api/invoices/${due.id}/write-offs/${first.id}`, 'DELETE')).body.invoice!
    expect(removed).toMatchObject({ written_off_total: 30_000, balance: 70_000, status: 'partial' })
    expect(removed.write_offs).toHaveLength(1)
    expect(await entriesOf(first.id)).toEqual([])
    expect(await balanceOf(customer.id)).toBe(70_000)
    expect(await send(`/api/invoices/${due.id}/write-offs/${first.id}`, 'DELETE')).toMatchObject({ status: 404 })
    const second = removed.write_offs[0]!
    expect((await send<Body>(`/api/invoices/${due.id}/write-offs/${second.id}`, 'DELETE')).body.invoice).toMatchObject({ written_off_total: 0, status: 'unpaid', balance: 100_000, write_offs: [] })
    expect((await send(`/api/invoices/${due.id}/write-offs/abc`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/invoices/${due.id}/write-offs/999`, 'DELETE')).status).toBe(404)
  })

  it('is never above what is left after payments and credit notes (AC-F3-02)', async () => {
    const due = await invoice(100_000)
    await pay(due.id, 50_000)
    expect(await writeOff(due.id, { amount: 50_001 })).toMatchObject({ status: 400, body: { field: 'amount', error: expect.stringContaining('50000') } })
    const note = (await send<{ creditNote: { id: number } }>('/api/credit-notes', 'POST', { contactId: customer.id, date: '2026-02-20', lines: [{ accountId: service.id, description: 'Retur', quantity: 1000, unitPrice: 20_000 }] })).body.creditNote
    await send(`/api/credit-notes/${note.id}/apply`, 'PUT', { allocations: [{ invoiceId: due.id, amount: 20_000 }] })
    expect(await writeOff(due.id, { amount: 30_001 })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect((await writeOff(due.id, { amount: 30_000 })).body.invoice).toMatchObject({ status: 'paid', balance: 0, paid_total: 50_000, credited_total: 20_000, written_off_total: 30_000 })
  })

  it('uses the account chosen on the sales settings page, or the one picked for this write-off', async () => {
    const other = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90000', name: 'Beban Piutang Khusus', type: 'expense', parentId: null, description: '' })).body.account
    const due = await invoice(100_000)
    await send('/api/admin/sales/accounts', 'PUT', { discountAccountId: null, writeOffAccountId: other.id })
    const byDefault = (await writeOff(due.id, { amount: 10_000 })).body.invoice!.write_offs[0]!
    expect(byDefault.account_id).toBe(other.id)
    const picked = (await writeOff(due.id, { amount: 10_000, accountId: badDebt.id })).body.invoice!.write_offs.at(-1)!
    expect(picked.account_id).toBe(badDebt.id)
  })

  it('refuses a draft invoice, a bad account, no account to use, and dates that are wrong, and changes nothing', async () => {
    const due = await invoice(100_000)
    const draft = await invoice(50_000, { status: 'draft' })
    expect(await writeOff(draft.id)).toMatchObject({ status: 409 })
    expect(await writeOff(999)).toMatchObject({ status: 404 })
    expect(await writeOff(due.id, { accountId: cash.id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect(await writeOff(due.id, { accountId: service.id })).toMatchObject({ body: { field: 'accountId' } })
    expect(await writeOff(due.id, { accountId: 99_999 })).toMatchObject({ body: { field: 'accountId' } })
    expect(await writeOff(due.id, { date: '2026-02-09' })).toMatchObject({ body: { field: 'date', error: 'Tanggal penghapusan tidak boleh sebelum tanggal faktur.' } })
    expect(await writeOff(due.id, { amount: 100_001 })).toMatchObject({ body: { field: 'amount' } })
    expect((await send(`/api/invoices/${due.id}/write-offs`, 'POST', { date: '2026-03-01', amount: 0 })).status).toBe(400)
    expect(await getInvoice(due.id)).toMatchObject({ written_off_total: 0, status: 'unpaid', write_offs: [] })
    await send(`/api/ledger/accounts/${badDebt.id}/active`, 'POST', { active: false })
    expect(await writeOff(due.id)).toMatchObject({ status: 409, body: { error: 'Akun penghapusan piutang belum dipilih. Pilih di Pengelolaan → Penjualan.' } })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM invoice_write_offs').one().n).toBe(0))
  })

  it('refuses dates before the books start and on or before the lock date, to add and to remove (AC-05)', async () => {
    const due = await invoice(100_000, { date: '2026-01-05' })
    const added = (await writeOff(due.id, { date: '2026-01-20' })).body.invoice!.write_offs[0]!
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })
    expect(await writeOff(due.id, { date: '2026-02-28' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/invoices/${due.id}/write-offs/${added.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await writeOff(due.id, { date: '2026-03-02' })).status).toBe(201)
    expect((await getInvoice(due.id)).written_off_total).toBe(20_000)
  })

  it('keeps the invoice from being deleted or cut below what was written off, and bumps its version', async () => {
    const due = await invoice(100_000)
    const before = (await getInvoice(due.id)).version
    await writeOff(due.id, { amount: 40_000 })
    expect((await getInvoice(due.id)).version).toBeGreaterThan(before)
    expect(await send(`/api/invoices/${due.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const edit = (total: number) => send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', status: 'posted', version: before + 1, lines: [{ accountId: service.id, description: 'x', quantity: 1000, unitPrice: total }] })
    expect(await edit(39_999)).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    expect((await send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', status: 'posted', version: before, lines: [] })).status).toBe(400)
    expect((await edit(60_000)).body.invoice).toMatchObject({ status: 'partial', balance: 20_000 })
  })

  it('shows the invoice number in the journal report, and the list shows what was written off', async () => {
    const due = await invoice(100_000)
    const first = (await writeOff(due.id, { amount: 100_000 })).body.invoice!.write_offs[0]!
    const report = (await send<JournalReport>('/api/ledger/reports/journal?from=2026-03-01&to=2026-03-31')).body
    expect(report.sources).toContainEqual(expect.objectContaining({ source_type: 'invoice_write_off', source_id: first.id, number: due.number }))
    expect((await send<ListPage<InvoiceSummary>>('/api/invoices')).body.items[0]).toMatchObject({ written_off_total: 100_000, balance: 0, status: 'paid' })
  })
})

describe('any sequence of payments and write-offs', () => {
  it('keeps every balance in range and the receivable equal to what is owed (AC-F3-02, AC-01)', async () => {
    let seed = 7_2026_1119
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const invoices = [await invoice(120_000), await invoice(75_000), await invoice(300_000), await invoice(40_000)]
    const writeOffs: { invoiceId: number; id: number }[] = []
    const payments: number[] = []

    async function check() {
      await inDb((sql) => {
        for (const row of sql.exec<{ id: number; total: number; paid_total: number; credited_total: number; written_off_total: number; status: string; written: number; paid: number }>(
          `SELECT i.id, i.total, i.paid_total, i.credited_total, i.written_off_total, i.status,
            (SELECT coalesce(sum(amount), 0) FROM invoice_write_offs WHERE invoice_id = i.id) AS written,
            (SELECT coalesce(sum(amount), 0) FROM payment_received_allocations WHERE invoice_id = i.id) AS paid FROM invoices i`).toArray()) {
          expect(row.written_off_total, `invoice ${row.id} written off`).toBe(row.written)
          expect(row.paid_total, `invoice ${row.id} paid`).toBe(row.paid)
          expect(row.paid_total + row.credited_total + row.written_off_total, `invoice ${row.id} settled`).toBeLessThanOrEqual(row.total)
          expect(row.status, `invoice ${row.id} status`).toBe(invoiceStatus(row.total, row.paid_total + row.credited_total + row.written_off_total))
        }
        const one = (query: string) => sql.exec<{ n: number }>(query, customer.id).one().n
        const owed = one("SELECT coalesce(sum(total), 0) AS n FROM invoices WHERE contact_id = ? AND status != 'draft'")
          - one('SELECT coalesce(sum(amount), 0) AS n FROM payments_received WHERE contact_id = ?')
          - one('SELECT coalesce(sum(w.amount), 0) AS n FROM invoice_write_offs w JOIN invoices i ON i.id = w.invoice_id WHERE i.contact_id = ?')
        expect(one('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE contact_id = ?'), 'receivable').toBe(owed)
        const all = sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one()
        expect(all.debit).toBe(all.credit)
      })
    }

    for (let step = 0; step < 80; step++) {
      const target = invoices[random(invoices.length)]!
      const action = random(6)
      if (action < 2) {
        const current = await getInvoice(target.id)
        if (current.balance > 0) {
          const { status, body } = await writeOff(target.id, { amount: 1 + random(current.balance), date: '2026-03-01' })
          expect(status, JSON.stringify(body)).toBe(201)
          writeOffs.push({ invoiceId: target.id, id: body.invoice!.write_offs.at(-1)!.id })
        }
      } else if (action < 3 && writeOffs.length) {
        const [picked] = writeOffs.splice(random(writeOffs.length), 1)
        expect((await send(`/api/invoices/${picked!.invoiceId}/write-offs/${picked!.id}`, 'DELETE')).status).toBe(200)
      } else if (action < 5) {
        const current = await getInvoice(target.id)
        if (current.balance > 0) {
          const { status, body } = await pay(target.id, 1 + random(current.balance))
          expect(status, JSON.stringify(body)).toBe(201)
          payments.push((body as unknown as { payment: { id: number } }).payment.id)
        }
      } else if (payments.length) {
        const [id] = payments.splice(random(payments.length), 1)
        expect((await send(`/api/payments/${id}`, 'DELETE')).status).toBe(200)
      }
      await check()
    }
    expect(writeOffs.length + payments.length).toBeGreaterThan(0)
  })
})

describe('the invoice date and its write-offs', () => {
  it('refuses moving the invoice after its first write-off, and allows an earlier date', async () => {
    const due = await invoice()
    expect((await writeOff(due.id, { date: '2026-03-01' })).status).toBe(201)
    const current = await getInvoice(due.id)
    const move = (date: string) => send(`/api/invoices/${due.id}`, 'PUT', { contactId: customer.id, date, status: 'posted', version: current.version, lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: 100_000 }] })
    expect(await move('2026-03-02')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await move('2026-03-01')).status).toBe(200)
  })
})

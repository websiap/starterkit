import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account } from '@/features/ledger/contract'
import { type ArAging, type CustomerBalances, type CustomerStatement, type Invoice, type ReceivablesHome, type SalesHit } from './contract'
import { agingBucket } from '@/features/ledger/aging'

let cookie: string
let service: Account
let cash: Account

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const customer = async (displayName: string, over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName, ...over })).body.contact
const invoice = async (who: Contact, total: number, date: string, dueDate: string | null = null) => {
  const { body } = await send<{ invoice: Invoice }>('/api/invoices', 'POST', { contactId: who.id, date, dueDate, status: 'posted', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: total }] })
  expect(body.invoice, JSON.stringify(body)).toBeDefined()
  return body.invoice
}
const pay = (who: Contact, amount: number, date: string, allocations: { invoiceId: number | null; amount: number }[] = []) =>
  send<{ payment: { id: number } }>('/api/payments', 'POST', { contactId: who.id, date, depositAccountId: cash.id, amount, allocations })
const creditNote = async (who: Contact, total: number, date: string) =>
  (await send<{ creditNote: { id: number } }>('/api/credit-notes', 'POST', { contactId: who.id, date, lines: [{ accountId: service.id, description: 'Retur', quantity: 1000, unitPrice: total }] })).body.creditNote
const aging = async (date: string) => (await send<ArAging>(`/api/receivables/aging?date=${date}`)).body
/** The receivable accounts' balance per customer at a date, straight from the entries. */
const ledgerAt = (date: string) => inDb((sql) => {
  const rows = sql.exec<{ contact_id: number; n: number }>(`SELECT e.contact_id, sum(e.debit - e.credit) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE a.type = 'accounts-receivable' AND e.date <= ? GROUP BY e.contact_id`, date).toArray()
  return { total: rows.reduce((sum, row) => sum + row.n, 0), byContact: new Map(rows.map((row) => [row.contact_id, row.n])) }
})

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  service = accounts.find((a) => a.code === '4-10000')!
  cash = accounts.find((a) => a.type === 'cash')!
})

describe('agingBucket', () => {
  it('counts days past the due date; due today is not late', () => {
    expect(agingBucket('2026-06-30', '2026-06-30')).toBe('current')
    expect(agingBucket('2026-07-01', '2026-06-30')).toBe('current')
    expect(agingBucket('2026-06-29', '2026-06-30')).toBe('d30')
    expect(agingBucket('2026-05-31', '2026-06-30')).toBe('d30')
    expect(agingBucket('2026-05-30', '2026-06-30')).toBe('d60')
    expect(agingBucket('2026-05-01', '2026-06-30')).toBe('d60')
    expect(agingBucket('2026-04-30', '2026-06-30')).toBe('d90')
    expect(agingBucket('2026-04-01', '2026-06-30')).toBe('d90')
    expect(agingBucket('2026-03-31', '2026-06-30')).toBe('over90')
  })
})

describe('Umur piutang', () => {
  it('puts each open invoice in the bucket of its due date, per customer, with the total equal to the receivable (AC-F3-05)', async () => {
    const alpha = await customer('Alpha')
    const beta = await customer('Beta')
    await invoice(alpha, 100_000, '2026-06-01', '2026-07-15')
    await invoice(alpha, 200_000, '2026-05-01', '2026-06-20')
    await invoice(alpha, 300_000, '2026-02-01', '2026-03-01')
    await invoice(beta, 50_000, '2026-04-01', '2026-05-15')
    const draft = await send('/api/invoices', 'POST', { contactId: beta.id, date: '2026-06-01', status: 'draft', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: 999_000 }] })
    expect(draft.status).toBe(201)

    const report = await aging('2026-06-30')
    expect(report.customers.map((c) => [c.name, c.total])).toEqual([['Alpha', 600_000], ['Beta', 50_000]])
    expect(report.customers[0]!.amounts).toEqual({ current: 100_000, d30: 200_000, d60: 0, d90: 0, over90: 300_000, credit: 0 })
    expect(report.customers[1]!.amounts).toMatchObject({ d60: 50_000, current: 0 })
    expect(report.customers[0]!.lines.map((l) => [l.kind, l.bucket, l.amount])).toEqual([['invoice', 'over90', 300_000], ['invoice', 'd30', 200_000], ['invoice', 'current', 100_000]])
    expect(report.total).toBe(650_000)
    expect(report.amounts).toMatchObject({ current: 100_000, d30: 200_000, d60: 50_000, over90: 300_000 })
    expect(report.total).toBe((await ledgerAt('2026-06-30')).total)
    // Before the first invoice there is nothing.
    expect((await aging('2026-01-31')).customers).toEqual([])
  })

  it('takes only what was paid by the date, and treats a payment dated later as not yet received', async () => {
    const who = await customer('Alpha')
    const due = await invoice(who, 100_000, '2026-02-01', '2026-02-15')
    await pay(who, 40_000, '2026-03-10', [{ invoiceId: due.id, amount: 40_000 }])
    expect((await aging('2026-03-09')).customers[0]).toMatchObject({ total: 100_000, amounts: { d30: 100_000 } })
    expect((await aging('2026-03-10')).customers[0]).toMatchObject({ total: 60_000 })
    for (const date of ['2026-01-31', '2026-02-01', '2026-03-09', '2026-03-10', '2026-12-31']) expect((await aging(date)).total, date).toBe((await ledgerAt(date)).total)
  })

  it('shows the opening balance as a "Saldo awal" row in over 90 days, reduced by what was paid against it (AC-F3-08)', async () => {
    const who = await customer('PT Saldo Awal', { openingBalance: 1_000_000 })
    await pay(who, 400_000, '2026-02-15', [{ invoiceId: null, amount: 400_000 }])
    const report = await aging('2026-03-01')
    expect(report.customers[0]!.lines).toMatchObject([{ kind: 'opening', id: null, number: 'Saldo awal', bucket: 'over90', amount: 600_000 }])
    expect(report.customers[0]).toMatchObject({ total: 600_000, amounts: { over90: 600_000 } })
    expect(report.total).toBe((await ledgerAt('2026-03-01')).total)
    expect((await send<Contact>(`/api/contacts/${who.id}`)).body.balance).toBe(600_000)
  })

  it('subtracts credit not applied: a payment left over and a credit note with a balance (AC-F3-04)', async () => {
    const who = await customer('Alpha')
    const due = await invoice(who, 100_000, '2026-02-01', '2026-03-01')
    const payment = (await pay(who, 130_000, '2026-02-20', [{ invoiceId: due.id, amount: 100_000 }])).body.payment
    const note = await creditNote(who, 70_000, '2026-02-25')
    const report = await aging('2026-04-30')
    expect(report.customers[0]!.lines.map((l) => [l.kind, l.bucket, l.amount, l.id])).toEqual([['payment', 'credit', -30_000, payment.id], ['credit_note', 'credit', -70_000, note!.id]])
    expect(report.customers[0]).toMatchObject({ total: -100_000, amounts: { credit: -100_000 } })
    expect(report.total).toBe((await ledgerAt('2026-04-30')).total)
    // Applying the credit note to nothing, then refunding part of it, moves the balance.
    expect((await send(`/api/credit-notes/${note!.id}/refunds`, 'POST', { date: '2026-03-05', accountId: cash.id, amount: 20_000 })).status).toBe(201)
    expect((await aging('2026-04-30')).customers[0]!.total).toBe(-80_000)
    expect((await aging('2026-03-04')).customers[0]!.total).toBe(-100_000)
  })

  it('shows a written-off invoice as paid from the write-off date', async () => {
    const who = await customer('Alpha')
    const due = await invoice(who, 100_000, '2026-02-01', '2026-03-01')
    expect((await send(`/api/invoices/${due.id}/write-offs`, 'POST', { date: '2026-05-01', amount: 100_000 })).status).toBe(201)
    expect((await aging('2026-04-30')).total).toBe(100_000)
    expect((await aging('2026-05-01')).customers).toEqual([])
    expect((await aging('2026-05-01')).total).toBe((await ledgerAt('2026-05-01')).total)
  })

  it('refuses a missing or invalid date', async () => {
    expect((await send('/api/receivables/aging')).status).toBe(400)
    expect((await send('/api/receivables/aging?date=2026-13-01')).status).toBe(400)
    expect((await call('/api/receivables/aging?date=2026-06-30', { method: 'GET' })).status).toBe(401)
  })
})

describe('overdue on the contacts', () => {
  it('is what is still open on invoices past their due date, in the detail and the list, and sorts', async () => {
    const alpha = await customer('Alpha')
    const beta = await customer('Beta')
    const late = await invoice(alpha, 100_000, '2026-02-01', '2026-02-15')
    await invoice(alpha, 70_000, '2026-02-02', '2099-01-01')
    await invoice(beta, 500_000, '2026-02-03', '2026-02-20')
    await pay(alpha, 30_000, '2026-03-01', [{ invoiceId: late.id, amount: 30_000 }])
    const detail = (await send<Contact>(`/api/contacts/${alpha.id}`)).body
    expect(detail).toMatchObject({ balance: 140_000, overdue: 70_000 })
    const list = (await send<{ items: Contact[] }>('/api/customers?sort=-overdue')).body.items
    expect(list.map((c) => [c.display_name, c.overdue])).toEqual([['Beta', 500_000], ['Alpha', 70_000]])
    // Paid in full, or written off, the invoice is no longer overdue.
    await pay(alpha, 70_000, '2026-03-02', [{ invoiceId: late.id, amount: 70_000 }])
    expect((await send<Contact>(`/api/contacts/${alpha.id}`)).body.overdue).toBe(0)
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'Pemasok' })).body.contact
    expect(vendor.overdue).toBe(0)
  })
})

describe('home summary', () => {
  it('gives the totals today and the five oldest overdue invoices', async () => {
    const alpha = await customer('Alpha', { openingBalance: 50_000 })
    const beta = await customer('Beta')
    const first = await invoice(alpha, 100_000, '2026-02-01', '2026-02-10')
    await invoice(beta, 200_000, '2026-02-02', '2026-02-05')
    for (let day = 11; day <= 15; day++) await invoice(beta, 10_000, '2026-02-03', `2026-02-${day}`)
    await invoice(alpha, 70_000, '2026-02-04', '2099-01-01')
    await pay(alpha, 40_000, '2026-03-01', [{ invoiceId: first.id, amount: 40_000 }])
    const { body } = await send<ReceivablesHome>('/api/receivables/summary')
    expect(body).toMatchObject({ total: 50_000 + 100_000 + 200_000 + 50_000 + 70_000 - 40_000, openCount: 8, openBalance: 100_000 - 40_000 + 200_000 + 50_000 + 70_000, overdueCount: 7, overdueBalance: 60_000 + 200_000 + 50_000 })
    expect(body.overdue).toHaveLength(5)
    expect(body.overdue.map((row) => [row.contact_name, row.due_date, row.balance])).toEqual([['Beta', '2026-02-05', 200_000], ['Alpha', '2026-02-10', 60_000], ['Beta', '2026-02-11', 10_000], ['Beta', '2026-02-12', 10_000], ['Beta', '2026-02-13', 10_000]])
    expect(body.total).toBe((await aging(body.today)).total)
  })

  it('needs a session', async () => {
    expect((await call('/api/receivables/summary', { method: 'GET' })).status).toBe(401)
  })
})

describe('palette search', () => {
  it('finds invoices, estimates, receipts, payments, and credit notes by number, reference, or customer name', async () => {
    const who = await customer('PT Sinar Terang')
    const other = await customer('CV Lain')
    const made = await invoice(who, 150_000, '2026-02-01')
    await invoice(other, 20_000, '2026-02-02')
    await pay(who, 30_000, '2026-02-10')
    await creditNote(who, 10_000, '2026-02-11')
    await send('/api/estimates', 'POST', { contactId: who.id, date: '2026-02-12', reference: 'PO-77', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: 5_000 }] })
    await send('/api/receipts', 'POST', { contactId: null, date: '2026-02-13', depositAccountId: cash.id, reference: 'PO-77', lines: [{ accountId: service.id, description: 'Jasa', quantity: 1000, unitPrice: 8_000 }] })
    const find = async (q: string) => (await send<{ items: SalesHit[] }>(`/api/sales/search?q=${encodeURIComponent(q)}`)).body.items
    expect((await find(made.number)).map((hit) => [hit.kind, hit.label])).toEqual([['invoice', made.number]])
    expect((await find('sinar')).map((hit) => hit.kind).sort()).toEqual(['credit_note', 'estimate', 'invoice', 'payment'])
    expect((await find('PO-77')).map((hit) => hit.kind).sort()).toEqual(['estimate', 'receipt'])
    expect((await find('sinar')).find((hit) => hit.kind === 'invoice')!.description).toBe(`PT Sinar Terang · ${(await find(made.number))[0]!.description.split(' · ')[1]} · 150.000`)
    expect(await find('zzz')).toEqual([])
    expect((await send<{ items: SalesHit[] }>('/api/sales/search')).body.items).toEqual([])
    expect(await find('%')).toEqual([])
  })
})

describe('Ringkasan saldo pelanggan', () => {
  it('gives each customer the opening, debits, credits, and closing of the period, and leaves out the idle', async () => {
    const alpha = await customer('Alpha', { openingBalance: 100_000 })
    const beta = await customer('Beta')
    await customer('Gamma')
    await invoice(alpha, 300_000, '2026-02-10')
    await invoice(beta, 80_000, '2026-03-05')
    await pay(alpha, 150_000, '2026-03-10')
    const { body } = await send<CustomerBalances>('/api/receivables/customer-balances?from=2026-03-01&to=2026-03-31')
    expect(body.rows).toEqual([
      { contact_id: alpha.id, name: 'Alpha', opening: 400_000, debit: 0, credit: 150_000, closing: 250_000 },
      { contact_id: beta.id, name: 'Beta', opening: 0, debit: 80_000, credit: 0, closing: 80_000 },
    ])
    const zero = (await send<CustomerBalances>('/api/receivables/customer-balances?from=2026-03-01&to=2026-03-31&zero=1')).body
    expect(zero.rows.map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(body.rows.reduce((sum, r) => sum + r.closing, 0)).toBe((await aging('2026-03-31')).total)
    expect((await send('/api/receivables/customer-balances?from=2026-04-01&to=2026-03-01')).status).toBe(400)
  })
})

describe('Rekening pelanggan', () => {
  it('lists every entry on the customer\'s receivable with a running balance, and what is open at the end', async () => {
    const who = await customer('Alpha', { openingBalance: 50_000 })
    const other = await customer('Beta')
    const first = await invoice(who, 200_000, '2026-02-10', '2026-03-10')
    await invoice(other, 999_000, '2026-02-11')
    await pay(who, 80_000, '2026-03-05', [{ invoiceId: first.id, amount: 80_000 }])
    await invoice(who, 30_000, '2026-04-02', '2026-05-02')
    const { status, body } = await send<CustomerStatement>(`/api/receivables/statement?contact=${who.id}&from=2026-02-01&to=2026-03-31`)
    expect(status).toBe(200)
    expect(body.customer).toMatchObject({ id: who.id, name: 'Alpha' })
    expect(body.opening).toBe(50_000)
    expect(body.lines.map((l) => [l.date, l.source_type, l.number, l.debit, l.credit, l.balance])).toEqual([
      ['2026-02-10', 'invoice', first.number, 200_000, 0, 250_000],
      ['2026-03-05', 'payment_received', expect.any(String), 0, 80_000, 170_000],
    ])
    expect(body).toMatchObject({ debit: 200_000, credit: 80_000, closing: 170_000 })
    expect(body.open!.total).toBe(170_000)
    expect(body.open!.lines.map((l) => [l.kind, l.amount])).toEqual([['invoice', 120_000], ['opening', 50_000]])
    // A period before anything shows the opening balance only.
    const before = (await send<CustomerStatement>(`/api/receivables/statement?contact=${who.id}&from=2026-04-10&to=2026-04-20`)).body
    expect(before).toMatchObject({ opening: 50_000 + 200_000 - 80_000 + 30_000, lines: [], closing: 200_000 })
  })

  it('answers 404 for a vendor or an unknown contact and 400 for a bad request', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'Pemasok' })).body.contact
    expect((await send(`/api/receivables/statement?contact=${vendor.id}&from=2026-01-01&to=2026-01-31`)).status).toBe(404)
    expect((await send('/api/receivables/statement?contact=999&from=2026-01-01&to=2026-01-31')).status).toBe(404)
    expect((await send('/api/receivables/statement?contact=x&from=2026-01-01&to=2026-01-31')).status).toBe(400)
    expect((await send('/api/receivables/statement?contact=1&from=2026-02-01&to=2026-01-31')).status).toBe(400)
  })
})

describe('the aging, the ledger, and the customers\' balances always agree (AC-F3-05)', () => {
  it('holds at many dates through a random mix of documents on different dates', async () => {
    const customers = [await customer('Alpha', { openingBalance: 300_000 }), await customer('Beta'), await customer('Gamma', { openingBalance: 120_000 })]
    let seed = 20261119
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const day = () => `2026-0${2 + random(5)}-${String(1 + random(28)).padStart(2, '0')}`
    const invoices: { id: number; contact_id: number; date: string; balance: number }[] = []
    const notes: number[] = []

    for (let step = 0; step < 70; step++) {
      const action = random(10)
      const who = pick(customers)
      if (action < 3) {
        const date = day()
        const due = `2026-0${2 + random(7)}-${String(1 + random(28)).padStart(2, '0')}`
        const made = await invoice(who, 10_000 + random(200_000), date, random(3) ? (due < date ? date : due) : null)
        invoices.push({ id: made.id, contact_id: who.id, date: made.date, balance: made.total })
      } else if (action < 6) {
        const open = (await send<{ invoices: { id: number; available: number }[]; opening: { available: number } }>(`/api/payments/open?contact=${who.id}`)).body
        const allocations: { invoiceId: number | null; amount: number }[] = []
        for (const item of open.invoices) if (random(2)) allocations.push({ invoiceId: item.id, amount: 1 + random(item.available) })
        if (open.opening.available > 0 && random(2)) allocations.push({ invoiceId: null, amount: 1 + random(open.opening.available) })
        const amount = allocations.reduce((sum, a) => sum + a.amount, 0) + (random(3) ? 0 : random(50_000))
        if (amount > 0) expect((await pay(who, amount, day(), allocations)).status).toBe(201)
      } else if (action < 7) notes.push((await creditNote(who, 5_000 + random(80_000), day()))!.id)
      else if (action < 8 && notes.length) {
        const id = pick(notes)
        const note = (await send<{ balance: number; refunded_total: number }>(`/api/credit-notes/${id}`)).body
        if (note.balance > 0) expect((await send(`/api/credit-notes/${id}/refunds`, 'POST', { date: '2026-08-15', accountId: cash.id, amount: 1 + random(note.balance) })).status).toBe(201)
      } else if (action < 9 && notes.length) {
        const id = pick(notes)
        const note = (await send<{ contact_id: number; balance: number }>(`/api/credit-notes/${id}`)).body
        const open = (await send<{ invoices: { id: number; available: number }[] }>(`/api/credit-notes/${id}/open`)).body
        const item = open.invoices[0]
        if (item && note.balance > 0) await send(`/api/credit-notes/${id}/apply`, 'PUT', { allocations: [{ invoiceId: item.id, amount: Math.min(item.available, 1 + random(note.balance)) }] })
      } else if (invoices.length) {
        const target = pick(invoices)
        const current = (await send<Invoice>(`/api/invoices/${target.id}`)).body
        if (current.balance > 0) await send(`/api/invoices/${target.id}/write-offs`, 'POST', { date: day() < current.date ? current.date : day(), amount: 1 + random(current.balance) })
      }
    }

    for (const date of ['2026-01-31', '2026-02-15', '2026-03-31', '2026-04-20', '2026-05-31', '2026-06-15', '2026-07-31', '2026-08-31', '2026-09-30', '2026-12-31']) {
      const report = await aging(date)
      const ledger = await ledgerAt(date)
      expect(report.total, `total at ${date}`).toBe(ledger.total)
      const bucketed = Object.values(report.amounts).reduce((sum, n) => sum + n, 0)
      expect(bucketed, `buckets at ${date}`).toBe(report.total)
      for (const row of report.customers) {
        expect(row.total, `${row.name} at ${date}`).toBe(ledger.byContact.get(row.contact_id) ?? 0)
        expect(row.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(row.total)
        for (const line of row.lines) if (line.kind === 'invoice') expect(line.amount, `${line.number} at ${date}`).toBeGreaterThan(0)
      }
      for (const [contact, balance] of ledger.byContact) if (balance !== 0) expect(report.customers.find((c) => c.contact_id === contact)?.total, `customer ${contact} at ${date}`).toBe(balance)
      const balances = (await send<CustomerBalances>(`/api/receivables/customer-balances?from=2026-01-01&to=${date}&zero=1`)).body
      expect(balances.rows.reduce((sum, row) => sum + row.closing, 0), `summary at ${date}`).toBe(report.total)
    }
    expect(invoices.length).toBeGreaterThan(5)
  })
})

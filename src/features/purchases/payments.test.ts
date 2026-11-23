import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { billStatus } from './bills'
import type { Bill, OpenBills, PaymentMade, PaymentMadeSummary } from './contract'

type Body = { error?: string; field?: string; payment?: PaymentMade; bill?: Bill; deleted?: boolean }

let cookie: string
let accounts: Account[]
let vendor: Contact
let cash: Account
let bank: Account
let supplies: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=payment_made&id=${id}`)).body.items
const balanceOf = async (id: number) => (await send<Contact>(`/api/contacts/${id}`)).body.balance
const getBill = async (id: number) => (await send<Bill>(`/api/bills/${id}`)).body
const line = (unitPrice: number) => ({ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice })
async function bill(total = 100_000, over: Record<string, unknown> = {}, who = vendor) {
  const { body } = await send('/api/bills', 'POST', { contactId: who.id, date: '2026-02-10', status: 'posted', lines: [line(total)], ...over })
  expect(body.bill, JSON.stringify(body)).toBeDefined()
  return body.bill!
}
const form = (over: Record<string, unknown> = {}) => ({ contactId: vendor.id, date: '2026-02-15', paymentAccountId: cash.id, amount: 100_000, allocations: [], ...over })
const pay = (over: Record<string, unknown> = {}) => send('/api/payments-made', 'POST', form(over))
const newVendor = async (over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Lain', ...over })).body.contact

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  cash = accounts.find((a) => a.type === 'cash')!
  bank = accounts.find((a) => a.type === 'bank')!
  supplies = accounts.find((a) => a.code === '6-10000')!
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'PT Sumber Makmur', paymentTermsDays: 14 })).body.contact
})

describe('recording a payment made', () => {
  it('debits the vendor\'s payable, credits the payment account, and lowers the bill balance', async () => {
    const due = await bill(100_000)
    const { status, body } = await pay({ amount: 100_000, allocations: [{ billId: due.id, amount: 100_000 }], reference: 'TRF-1' })
    expect(status).toBe(201)
    const payment = body.payment!
    expect(payment).toMatchObject({ number: 'BT-00001', amount: 100_000, unapplied: 0, contact_name: 'PT Sumber Makmur', reference: 'TRF-1', version: 1, currency_code: 'IDR', allocations: [{ bill_id: due.id, bill_number: due.number, amount: 100_000 }] })
    expect((await entriesOf(payment.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 100_000, 0], [cash.code, 0, 100_000]])
    expect(await getBill(due.id)).toMatchObject({ paid_total: 100_000, balance: 0, status: 'paid', payments: [{ payment_id: payment.id, number: 'BT-00001', amount: 100_000 }] })
    expect(await balanceOf(vendor.id)).toBe(0)
  })

  it('counts the payments of a bill in the list, and sorts by it', async () => {
    const [once, twice, none] = [await bill(100_000), await bill(100_000), await bill(100_000)]
    await pay({ amount: 100_000, allocations: [{ billId: once.id, amount: 100_000 }] })
    await pay({ amount: 40_000, allocations: [{ billId: twice.id, amount: 40_000 }] })
    await pay({ amount: 60_000, allocations: [{ billId: twice.id, amount: 60_000 }] })
    const { body } = await send<ListPage<{ id: number; payment_count: number }>>('/api/bills?sort=-payments')
    expect(body.items.map((b) => [b.id, b.payment_count])).toEqual([[twice.id, 2], [once.id, 1], [none.id, 0]])
    expect((await getBill(twice.id)).payment_count).toBe(2)
  })

  it('pays a bill in parts, and keeps the rest of a larger payment as credit with the vendor (AC-F3-04 twin)', async () => {
    const due = await bill(100_000)
    await pay({ amount: 30_000, allocations: [{ billId: due.id, amount: 30_000 }] })
    expect(await getBill(due.id)).toMatchObject({ paid_total: 30_000, balance: 70_000, status: 'partial' })
    const over = (await pay({ amount: 90_000, allocations: [{ billId: due.id, amount: 70_000 }] })).body.payment!
    expect(over).toMatchObject({ amount: 90_000, unapplied: 20_000 })
    expect(await getBill(due.id)).toMatchObject({ balance: 0, status: 'paid' })
    // We owe 100.000 and paid 120.000: 20.000 is credit, which shows as a negative balance.
    expect(await balanceOf(vendor.id)).toBe(-20_000)
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${vendor.id}`)).body).toMatchObject({ bills: [], credit: 20_000 })
    expect((await send<ListPage<PaymentMadeSummary>>('/api/payments-made?credit=open')).body.items.map((p) => p.number)).toEqual([over.number])
  })

  it('moves money between bills when edited, and gives everything back when deleted (AC-F4-02)', async () => {
    const one = await bill(100_000)
    const two = await bill(80_000)
    const payment = (await pay({ amount: 100_000, allocations: [{ billId: one.id, amount: 100_000 }] })).body.payment!
    const edited = (await send(`/api/payments-made/${payment.id}`, 'PUT', form({ amount: 120_000, version: payment.version, allocations: [{ billId: one.id, amount: 40_000 }, { billId: two.id, amount: 80_000 }] }))).body.payment!
    expect(edited).toMatchObject({ amount: 120_000, unapplied: 0, version: 2, number: payment.number })
    expect(await getBill(one.id)).toMatchObject({ paid_total: 40_000, balance: 60_000, status: 'partial' })
    expect(await getBill(two.id)).toMatchObject({ paid_total: 80_000, balance: 0, status: 'paid' })
    expect((await entriesOf(payment.id)).map((e) => [e.debit, e.credit])).toEqual([[120_000, 0], [0, 120_000]])
    expect(await send(`/api/payments-made/${payment.id}`, 'PUT', form({ version: 1 }))).toMatchObject({ status: 409 })
    expect((await send(`/api/payments-made/${payment.id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect(await getBill(one.id)).toMatchObject({ paid_total: 0, balance: 100_000, status: 'unpaid', payments: [] })
    expect(await getBill(two.id)).toMatchObject({ paid_total: 0, balance: 80_000, status: 'unpaid' })
    expect(await entriesOf(payment.id)).toEqual([])
    expect((await send(`/api/payments-made/${payment.id}`)).status).toBe(404)
    expect(await balanceOf(vendor.id)).toBe(180_000)
  })

  it('can come from a bank account, can change vendor, and lists by vendor, text, and dates', async () => {
    const other = await newVendor()
    const a = await bill(50_000)
    const b = await bill(60_000, {}, other)
    const first = (await pay({ paymentAccountId: bank.id, amount: 50_000, allocations: [{ billId: a.id, amount: 50_000 }], reference: 'GIRO-9' })).body.payment!
    await pay({ contactId: other.id, date: '2026-03-01', amount: 60_000, allocations: [{ billId: b.id, amount: 60_000 }] })
    const list = async (q: string) => (await send<ListPage<PaymentMadeSummary>>(`/api/payments-made${q}`)).body
    expect((await list('')).total).toBe(2)
    expect((await list(`?contact=${other.id}`)).items).toHaveLength(1)
    expect((await list('?q=giro')).items.map((p) => p.number)).toEqual([first.number])
    expect((await list('?from=2026-03-01&to=2026-03-31')).items).toHaveLength(1)
    expect((await list('')).items.find((p) => p.id === first.id)).toMatchObject({ payment_account_name: `${bank.code} ${bank.name}` })
    const moved = (await send(`/api/payments-made/${first.id}`, 'PUT', form({ contactId: other.id, paymentAccountId: bank.id, amount: 10_000, version: first.version }))).body.payment!
    expect(moved).toMatchObject({ contact_name: 'CV Lain', unapplied: 10_000 })
    expect(await getBill(a.id)).toMatchObject({ paid_total: 0, status: 'unpaid' })
  })
})

describe('a bank fee (F5 S5)', () => {
  it('settles the amount, takes the amount plus the fee from the bank, and puts the fee in its expense account', async () => {
    const due = await bill(1_000_000)
    const fee = accounts.find((a) => a.code === '6-10700')!
    const { status, body } = await pay({ amount: 1_000_000, paymentAccountId: bank.id, fee: 6_500, feeAccountId: fee.id, allocations: [{ billId: due.id, amount: 1_000_000 }] })
    expect(status, JSON.stringify(body)).toBe(201)
    expect(body.payment).toMatchObject({ amount: 1_000_000, fee: 6_500, fee_account_id: fee.id })
    expect((await entriesOf(body.payment!.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 1_000_000, 0], [bank.code, 0, 1_006_500], ['6-10700', 6_500, 0]])
    expect(await getBill(due.id)).toMatchObject({ paid_total: 1_000_000, status: 'paid' })
    expect(await balanceOf(vendor.id)).toBe(0)
  })

  it('refuses a fee not below the amount or without an expense account', async () => {
    const fee = accounts.find((a) => a.code === '6-10700')!
    expect(await pay({ amount: 5_000, fee: 5_000, feeAccountId: fee.id })).toMatchObject({ status: 400, body: { field: 'fee' } })
    expect(await pay({ fee: 1_000 })).toMatchObject({ status: 400, body: { field: 'feeAccountId' } })
    expect(await pay({ fee: 1_000, feeAccountId: cash.id })).toMatchObject({ status: 400, body: { field: 'feeAccountId' } })
    expect((await send<ListPage<PaymentMadeSummary>>('/api/payments-made')).body.total).toBe(0)
  })
})

describe('what a payment may be allocated to', () => {
  it('refuses an account that is not cash or bank, an inactive vendor, a customer, a draft bill, another vendor\'s bill, and too much', async () => {
    const due = await bill(100_000)
    expect(await pay({ paymentAccountId: supplies.id })).toMatchObject({ status: 400, body: { field: 'paymentAccountId' } })
    expect(await pay({ paymentAccountId: 99999 })).toMatchObject({ status: 400, body: { field: 'paymentAccountId' } })
    const customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Pelanggan' })).body.contact
    expect(await pay({ contactId: customer.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const idle = await newVendor({ displayName: 'Tidur' })
    expect((await send(`/api/contacts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await pay({ contactId: idle.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const draft = await bill(10_000, { status: 'draft' })
    expect(await pay({ allocations: [{ billId: draft.id, amount: 1 }] })).toMatchObject({ status: 400, body: { field: 'allocations.0.billId' } })
    const other = await newVendor()
    const theirs = await bill(10_000, {}, other)
    expect(await pay({ allocations: [{ billId: theirs.id, amount: 1 }] })).toMatchObject({ status: 400, body: { field: 'allocations.0.billId' } })
    expect(await pay({ amount: 200_000, allocations: [{ billId: due.id, amount: 100_001 }] })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount' } })
    expect(await pay({ amount: 50_000, allocations: [{ billId: due.id, amount: 60_000 }] })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect(await pay({ amount: 100_000, allocations: [{ billId: due.id, amount: 1 }, { billId: due.id, amount: 1 }] })).toMatchObject({ status: 400, body: { field: 'allocations.1.billId' } })
    expect((await send<ListPage<PaymentMadeSummary>>('/api/payments-made')).body.total).toBe(0)
    expect(await getBill(due.id)).toMatchObject({ paid_total: 0 })
  })

  it('obeys the lock date and the books\' start, also when deleting, and undoes everything on a refusal', async () => {
    const due = await bill(100_000, { date: '2026-02-01' })
    const payment = (await pay({ date: '2026-02-10', allocations: [{ billId: due.id, amount: 100_000 }] })).body.payment!
    expect(await pay({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-12', reason: '' })).status).toBe(200)
    expect(await pay({ date: '2026-02-12' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/payments-made/${payment.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await getBill(due.id)).toMatchObject({ paid_total: 100_000 })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM payments_made').one().n).toBe(1))
  })

  it('stops a bill with payments from being deleted or lowered, and the number must be unique', async () => {
    const due = await bill(100_000)
    await pay({ amount: 60_000, number: 'BAYAR-1', allocations: [{ billId: due.id, amount: 60_000 }] })
    expect(await send(`/api/bills/${due.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect(await pay({ number: 'BAYAR-1' })).toMatchObject({ status: 400, body: { field: 'number' } })
    const current = await getBill(due.id)
    expect(await send(`/api/bills/${due.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', version: current.version, lines: [line(50_000)] })).toMatchObject({ status: 400, body: { field: 'adjustment' } })
  })
})

describe('the vendor\'s opening balance', () => {
  it('shows as a row to pay, reduced by what was paid against it, and equal in the vendor\'s balance (AC-F4-05)', async () => {
    const owed = await newVendor({ displayName: 'PT Saldo Awal', openingBalance: 1_000_000 })
    expect(await balanceOf(owed.id)).toBe(1_000_000)
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${owed.id}`)).body).toMatchObject({ opening: { available: 1_000_000, allocated: 0 }, bills: [] })
    const payment = (await pay({ contactId: owed.id, amount: 400_000, allocations: [{ billId: null, amount: 400_000 }] })).body.payment!
    expect(payment.allocations).toEqual([{ bill_id: null, bill_number: null, amount: 400_000 }])
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${owed.id}`)).body.opening).toEqual({ available: 600_000, allocated: 0 })
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${owed.id}&payment=${payment.id}`)).body.opening).toEqual({ available: 1_000_000, allocated: 400_000 })
    expect(await balanceOf(owed.id)).toBe(600_000)
    expect(await pay({ contactId: owed.id, amount: 700_000, allocations: [{ billId: null, amount: 600_001 }] })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount' } })
    expect(await pay({ amount: 10, allocations: [{ billId: null, amount: 10 }] })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount', error: 'Pemasok ini tidak punya saldo awal yang masih terbuka.' } })
  })

  it('cannot be lowered below what was paid against it, from the vendor form or the opening balance page', async () => {
    const owed = await newVendor({ displayName: 'PT Saldo Awal', openingBalance: 1_000_000 })
    await pay({ contactId: owed.id, amount: 700_000, allocations: [{ billId: null, amount: 700_000 }] })
    const current = (await send<Contact>(`/api/contacts/${owed.id}`)).body
    const update = (openingBalance: number) => send(`/api/contacts/${owed.id}`, 'PUT', { kind: 'vendor', displayName: current.display_name, paymentTermsDays: 0, version: current.version, openingBalance })
    expect(await update(699_999)).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect((await update(700_000)).status).toBe(200)
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${owed.id}`)).body.opening.available).toBe(0)
  })
})

describe('everything stays consistent', () => {
  it('keeps paid totals equal to their allocations, balances in range, and the payable equal to what is owed, through random steps (AC-F4-02)', async () => {
    const alpha = await newVendor({ displayName: 'Alpha', openingBalance: 300_000 })
    const beta = await newVendor({ displayName: 'Beta' })
    const vendors = [alpha, beta]
    let seed = 4242026
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const payments = new Map<number, number>()
    const bills = new Map<number, number>()
    for (let i = 0; i < 3; i++) { const made = await bill(50_000 + random(200_000), {}, pick(vendors)); bills.set(made.id, made.version) }

    async function allocationsFor(contactId: number, paymentId: number, limit: number) {
      const open = (await send<OpenBills>(`/api/payments-made/open?contact=${contactId}&payment=${paymentId}`)).body
      const result: { billId: number | null; amount: number }[] = []
      let left = limit
      for (const item of open.bills) if (left > 0 && random(2)) { const amount = Math.min(left, 1 + random(item.available)); result.push({ billId: item.id, amount }); left -= amount }
      if (left > 0 && open.opening.available > 0 && random(2)) result.push({ billId: null, amount: Math.min(left, 1 + random(open.opening.available)) })
      return result
    }

    async function check() {
      await inDb((sql) => {
        for (const row of sql.exec<{ id: number; total: number; paid_total: number; credited_total: number; status: string; paid: number }>(
          `SELECT b.id, b.total, b.paid_total, b.credited_total, b.status, (SELECT coalesce(sum(amount), 0) FROM payment_made_allocations WHERE bill_id = b.id) AS paid FROM bills b`).toArray()) {
          expect(row.paid_total, `bill ${row.id} paid`).toBe(row.paid)
          expect(row.paid_total + row.credited_total, `bill ${row.id} settled`).toBeLessThanOrEqual(row.total)
          if (row.status !== 'draft') expect(row.status, `bill ${row.id} status`).toBe(billStatus(row.total, row.paid_total + row.credited_total))
        }
        for (const p of sql.exec<{ id: number; amount: number; unapplied: number; allocated: number }>(
          'SELECT p.id, p.amount, p.unapplied, (SELECT coalesce(sum(amount), 0) FROM payment_made_allocations WHERE payment_id = p.id) AS allocated FROM payments_made p').toArray()) {
          expect(p.unapplied, `payment ${p.id}`).toBe(p.amount - p.allocated)
        }
        for (const who of vendors) {
          const one = (query: string) => sql.exec<{ n: number }>(query, who.id).one().n
          const owed = one("SELECT coalesce(sum(total), 0) AS n FROM bills WHERE contact_id = ? AND status != 'draft'")
            + one("SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
            - one('SELECT coalesce(sum(amount), 0) AS n FROM payments_made WHERE contact_id = ?')
          expect(sql.exec<{ n: number }>('SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ?', who.id).one().n, `${who.display_name} payable`).toBe(owed)
          const opening = one("SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
          const used = one('SELECT coalesce(sum(a.amount), 0) AS n FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id WHERE a.bill_id IS NULL AND p.contact_id = ?')
          expect(used, `${who.display_name} opening used`).toBeLessThanOrEqual(opening)
        }
        const all = sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one()
        expect(all.debit).toBe(all.credit)
      })
    }

    for (let step = 0; step < 70; step++) {
      const action = random(10)
      if (action < 4) {
        const who = pick(vendors)
        const allocations = await allocationsFor(who.id, 0, 400_000)
        const extra = random(3) ? 0 : random(40_000)
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0) + extra)
        const { status, body } = await pay({ contactId: who.id, amount, allocations })
        expect(status, JSON.stringify({ allocations, body })).toBe(201)
        payments.set(body.payment!.id, who.id)
      } else if (action < 6 && payments.size) {
        const [id, contactId] = pick([...payments])
        const current = (await send<PaymentMade>(`/api/payments-made/${id}`)).body
        const allocations = await allocationsFor(contactId, id, 400_000)
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0) + random(20_000))
        const { status, body } = await send(`/api/payments-made/${id}`, 'PUT', form({ contactId, amount, allocations, version: current.version }))
        expect(status, JSON.stringify({ allocations, body })).toBe(200)
      } else if (action < 7 && payments.size) {
        const [id] = pick([...payments])
        expect((await send(`/api/payments-made/${id}`, 'DELETE')).status).toBe(200)
        payments.delete(id)
      } else if (action < 8 && bills.size) {
        const [id] = pick([...bills])
        const current = await getBill(id)
        const { status } = await send(`/api/bills/${id}`, 'PUT', { contactId: current.contact_id, date: current.date, status: 'posted', version: current.version, lines: [line(20_000 + random(250_000))] })
        expect([200, 400]).toContain(status)
      } else if (action < 9 && bills.size) {
        const [id] = pick([...bills])
        const { status } = await send(`/api/bills/${id}`, 'DELETE')
        expect([200, 409]).toContain(status)
        if (status === 200) bills.delete(id)
      } else { const made = await bill(20_000 + random(250_000), {}, pick(vendors)); bills.set(made.id, made.version) }
      await check()
    }
    expect(payments.size + bills.size).toBeGreaterThan(0)
  })
})

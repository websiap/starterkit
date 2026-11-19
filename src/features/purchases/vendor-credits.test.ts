import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { ListPage } from '@/features/list/contract'
import { billStatus } from './bills'
import type { Bill, CreditOpenBills, OpenBills, VendorCredit, VendorCreditSummary } from './contract'

type Body = { error?: string; field?: string; vendorCredit?: VendorCredit; bill?: Bill; payment?: { id: number }; deleted?: boolean }

let cookie: string
let accounts: Account[]
let taxes: TaxRate[]
let vendor: Contact
let cash: Account
let supplies: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const tax = (code: string) => taxes.find((t) => t.code === code)!
const line = (over: Record<string, unknown> = {}) => ({ accountId: supplies.id, description: 'Retur bahan', quantity: 1000, unitPrice: 100_000, ...over })
const form = (over: Record<string, unknown> = {}) => ({ contactId: vendor.id, date: '2026-02-20', lines: [line()], ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/vendor-credits', 'POST', form(over))
const credit = async (over: Record<string, unknown> = {}) => (await create(over)).body.vendorCredit!
const entriesOf = async (type: string, id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=${type}&id=${id}`)).body.items
const sum = (entries: SourceEntry[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const balanceOf = async (id: number) => (await send<Contact>(`/api/contacts/${id}`)).body.balance
const getBill = async (id: number) => (await send<Bill>(`/api/bills/${id}`)).body
const getCredit = async (id: number) => (await send<VendorCredit>(`/api/vendor-credits/${id}`)).body
async function bill(total = 100_000, over: Record<string, unknown> = {}, who = vendor) {
  const { body } = await send('/api/bills', 'POST', { contactId: who.id, date: '2026-02-10', status: 'posted', lines: [{ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice: total }], ...over })
  expect(body.bill, JSON.stringify(body)).toBeDefined()
  return body.bill!
}
const apply = (id: number, ...allocations: { billId: number | null; amount: number }[]) => send(`/api/vendor-credits/${id}/apply`, 'PUT', { allocations })
const refund = (id: number, over: Record<string, unknown> = {}) => send(`/api/vendor-credits/${id}/refunds`, 'POST', { date: '2026-02-25', accountId: cash.id, amount: 10_000, ...over })
const newVendor = async (displayName = 'CV Lain', over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName, ...over })).body.contact

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items
  cash = accounts.find((a) => a.type === 'cash')!
  supplies = account('6-10000')
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'PT Sumber Makmur', paymentTermsDays: 14 })).body.contact
})

describe('recording a vendor credit', () => {
  it('numbers it and debits the payable with the vendor, putting the cost and PPN Masukan back', async () => {
    const { status, body } = await create({ reference: 'NK-VENDOR-5', lines: [line({ taxRateId: tax('PPN11').id })] })
    expect(status).toBe(201)
    const note = body.vendorCredit!
    expect(note).toMatchObject({ number: 'NKP-00001', reference: 'NK-VENDOR-5', total: 111_000, applied_total: 0, refunded_total: 0, balance: 111_000, version: 1, contact_name: 'PT Sumber Makmur' })
    expect((await entriesOf('vendor_credit', note.id)).map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 111_000, 0], ['6-10000', 0, 100_000], ['1-10300', 0, 11_000]])
    // The vendor owes us 111.000 less than before: a credit with the vendor shows as a negative balance.
    expect(await balanceOf(vendor.id)).toBe(-111_000)
  })

  it('posts a document discount to the discount account and balances with two rates, inclusive prices, and an adjustment', async () => {
    const note = await credit({ discountKind: 'percent', discountValue: 1000, lines: [line({ unitPrice: 100_000, taxRateId: tax('PPN11').id }), line({ accountId: account('6-11000').id, unitPrice: 200_000, taxRateId: tax('PPN12').id })] })
    expect(note.total).toBe(301_500)
    const entries = await entriesOf('vendor_credit', note.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([['2-10100', 301_500, 0], ['5-10100', 30_000, 0], ['6-10000', 0, 100_000], ['6-11000', 0, 200_000], ['1-10300', 0, 9_900], ['1-10300', 0, 21_600]])
    const odd = await credit({ pricesIncludeTax: true, adjustment: -7, lines: [line({ unitPrice: 111_000, taxRateId: tax('PPN11').id })] })
    const oddEntries = await entriesOf('vendor_credit', odd.id)
    expect(sum(oddEntries, 'debit')).toBe(sum(oddEntries, 'credit'))
  })

  it('refuses a customer, an inactive vendor, a sales-only tax, and a locked date, and changes nothing', async () => {
    const customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Pelanggan' })).body.contact
    expect(await create({ contactId: customer.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const idle = await newVendor('Tidur')
    expect((await send(`/api/contacts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await create({ contactId: idle.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    const out = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Keluaran', code: 'KL', rate: 500, kind: 'output' })).body.taxRate
    expect(await create({ lines: [line({ taxRateId: out.id })] })).toMatchObject({ status: 400, body: { field: 'lines.0.taxRateId' } })
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-20', reason: '' })).status).toBe(200)
    expect(await create({ date: '2026-02-20' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await send<ListPage<VendorCreditSummary>>('/api/vendor-credits')).body.total).toBe(0)
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM vendor_credit_lines').one().n).toBe(0))
  })

  it('lists with status tabs, vendor, text, and dates', async () => {
    const other = await newVendor('CV Lain')
    const open = await credit({ reference: 'AAA-1' })
    const used = await credit({ date: '2026-03-05' })
    await credit({ contactId: other.id, date: '2026-04-01' })
    const b = await bill(100_000)
    expect((await apply(used.id, { billId: b.id, amount: 100_000 })).status).toBe(200)
    const list = async (q: string) => (await send<ListPage<VendorCreditSummary>>(`/api/vendor-credits${q}`)).body
    expect((await list('')).total).toBe(3)
    expect((await list('?status=closed')).items.map((n) => n.id)).toEqual([used.id])
    expect((await list('?status=open')).total).toBe(2)
    expect((await list(`?contact=${other.id}`)).total).toBe(1)
    expect((await list('?q=aaa')).items.map((n) => n.id)).toEqual([open.id])
    expect((await list('?from=2026-03-01&to=2026-03-31')).items.map((n) => n.id)).toEqual([used.id])
  })
})

describe('applying a vendor credit to bills', () => {
  it('lowers the bill\'s balance without posting anything, and can be changed or taken back', async () => {
    const note = await credit({ lines: [line({ unitPrice: 80_000 })] })
    const one = await bill(100_000)
    const two = await bill(50_000)
    const before = await balanceOf(vendor.id)
    const applied = (await apply(note.id, { billId: one.id, amount: 60_000 }, { billId: two.id, amount: 20_000 })).body.vendorCredit!
    expect(applied).toMatchObject({ applied_total: 80_000, balance: 0, allocations: [{ bill_id: one.id, amount: 60_000 }, { bill_id: two.id, amount: 20_000 }] })
    expect(await getBill(one.id)).toMatchObject({ credited_total: 60_000, balance: 40_000, status: 'partial', credits: [{ vendor_credit_id: note.id, number: note.number, amount: 60_000 }] })
    expect(await getBill(two.id)).toMatchObject({ credited_total: 20_000, balance: 30_000 })
    expect(await balanceOf(vendor.id)).toBe(before)
    expect(await entriesOf('vendor_credit', note.id)).toHaveLength(2)
    expect((await send<CreditOpenBills>(`/api/vendor-credits/${note.id}/open`)).body).toMatchObject({ limit: 80_000, opening: { available: 0, allocated: 0 } })
    const changed = (await apply(note.id, { billId: two.id, amount: 50_000 })).body.vendorCredit!
    expect(changed).toMatchObject({ applied_total: 50_000, balance: 30_000 })
    expect(await getBill(one.id)).toMatchObject({ credited_total: 0, status: 'unpaid' })
    expect(await getBill(two.id)).toMatchObject({ credited_total: 50_000, balance: 0, status: 'paid' })
    expect((await apply(note.id)).body.vendorCredit).toMatchObject({ applied_total: 0, allocations: [] })
    expect(await getBill(two.id)).toMatchObject({ credited_total: 0, status: 'unpaid' })
  })

  it('refuses a duplicate target, a draft or another vendor\'s bill, more than the bill\'s balance, and more than is left', async () => {
    const note = await credit({ lines: [line({ unitPrice: 50_000 })] })
    const due = await bill(100_000)
    const draft = await bill(10_000, { status: 'draft' })
    const other = await newVendor()
    const theirs = await bill(10_000, {}, other)
    expect(await apply(note.id, { billId: due.id, amount: 1 }, { billId: due.id, amount: 1 })).toMatchObject({ status: 400, body: { field: 'allocations.1.billId' } })
    expect(await apply(note.id, { billId: draft.id, amount: 1 })).toMatchObject({ status: 400, body: { field: 'allocations.0.billId' } })
    expect(await apply(note.id, { billId: theirs.id, amount: 1 })).toMatchObject({ status: 400, body: { field: 'allocations.0.billId' } })
    expect(await apply(note.id, { billId: due.id, amount: 50_001 })).toMatchObject({ status: 400, body: { field: 'allocations' } })
    const paid = await bill(30_000)
    expect((await send('/api/payments-made', 'POST', { contactId: vendor.id, date: '2026-02-15', paymentAccountId: cash.id, amount: 25_000, allocations: [{ billId: paid.id, amount: 25_000 }] })).status).toBe(201)
    expect(await apply(note.id, { billId: paid.id, amount: 5_001 })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount' } })
    expect((await getCredit(note.id)).applied_total).toBe(0)
  })

  it('keeps a bill with credits from being deleted, and the credit from being deleted or lowered while used', async () => {
    const note = await credit({ lines: [line({ unitPrice: 50_000 })] })
    const due = await bill(100_000)
    await apply(note.id, { billId: due.id, amount: 30_000 })
    expect(await send(`/api/bills/${due.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect(await send(`/api/vendor-credits/${note.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const current = await getCredit(note.id)
    const edit = (over: Record<string, unknown>) => send(`/api/vendor-credits/${note.id}`, 'PUT', form({ version: current.version, ...over }))
    expect(await edit({ lines: [line({ unitPrice: 20_000 })] })).toMatchObject({ status: 400, body: { field: 'adjustment' } })
    const other = await newVendor()
    expect(await edit({ contactId: other.id })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect((await edit({ lines: [line({ unitPrice: 30_000 })] })).body.vendorCredit).toMatchObject({ total: 30_000, balance: 0 })
    await apply(note.id)
    expect((await send(`/api/vendor-credits/${note.id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect(await entriesOf('vendor_credit', note.id)).toEqual([])
  })

  it('can be applied to the vendor\'s opening balance, which payments then see reduced (AC-F4-05 with credits)', async () => {
    const owed = await newVendor('PT Saldo Awal', { openingBalance: 1_000_000 })
    const note = await credit({ contactId: owed.id, lines: [line({ unitPrice: 300_000 })] })
    expect((await send<CreditOpenBills>(`/api/vendor-credits/${note.id}/open`)).body).toMatchObject({ opening: { available: 1_000_000, allocated: 0 }, limit: 300_000 })
    expect((await apply(note.id, { billId: null, amount: 250_000 })).body.vendorCredit).toMatchObject({ applied_total: 250_000, balance: 50_000, allocations: [{ bill_id: null, bill_number: null, amount: 250_000 }] })
    expect((await send<OpenBills>(`/api/payments-made/open?contact=${owed.id}`)).body.opening.available).toBe(750_000)
    expect((await send('/api/payments-made', 'POST', { contactId: owed.id, date: '2026-02-15', paymentAccountId: cash.id, amount: 700_000, allocations: [{ billId: null, amount: 700_000 }] })).status).toBe(201)
    expect(await apply(note.id, { billId: null, amount: 300_001 })).toMatchObject({ body: { field: 'allocations' } })
    expect((await send<CreditOpenBills>(`/api/vendor-credits/${note.id}/open`)).body.opening).toEqual({ available: 300_000, allocated: 250_000 })
    const current = (await send<Contact>(`/api/contacts/${owed.id}`)).body
    const update = (openingBalance: number) => send(`/api/contacts/${owed.id}`, 'PUT', { kind: 'vendor', displayName: current.display_name, paymentTermsDays: 0, version: current.version, openingBalance })
    expect(await update(949_999)).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect((await update(950_000)).status).toBe(200)
  })
})

describe('a vendor refunding what is left', () => {
  it('debits cash or bank and credits the payable, within what is left, and can be removed', async () => {
    const note = await credit({ lines: [line({ unitPrice: 100_000 })] })
    const due = await bill(70_000)
    await apply(note.id, { billId: due.id, amount: 70_000 })
    const before = await balanceOf(vendor.id)
    const refunded = (await refund(note.id, { amount: 20_000, reference: 'TRF-IN-1' })).body.vendorCredit!
    expect(refunded).toMatchObject({ refunded_total: 20_000, balance: 10_000, refunds: [{ amount: 20_000, reference: 'TRF-IN-1', account_name: `${cash.code} ${cash.name}` }] })
    const entries = await entriesOf('vendor_credit_refund', refunded.refunds[0]!.id)
    expect(entries.map((e) => [e.account_code, e.debit, e.credit])).toEqual([[cash.code, 20_000, 0], ['2-10100', 0, 20_000]])
    expect(await balanceOf(vendor.id)).toBe(before + 20_000)
    expect(await refund(note.id, { amount: 10_001 })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect(await refund(note.id, { accountId: supplies.id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect(await refund(note.id, { date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await apply(note.id, { billId: due.id, amount: 70_001 })).status).toBe(400)
    expect(await send(`/api/vendor-credits/${note.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const removed = (await send<Body>(`/api/vendor-credits/${note.id}/refunds/${refunded.refunds[0]!.id}`, 'DELETE')).body.vendorCredit!
    expect(removed).toMatchObject({ refunded_total: 0, balance: 30_000, refunds: [] })
    expect(await balanceOf(vendor.id)).toBe(before)
    expect((await send(`/api/vendor-credits/${note.id}/refunds/${refunded.refunds[0]!.id}`, 'DELETE')).status).toBe(404)
  })
})

describe('everything stays consistent', () => {
  it('keeps settled totals equal to their allocations, credits within their totals, and the payable equal to what is owed, through random steps', async () => {
    const alpha = await newVendor('Alpha', { openingBalance: 400_000 })
    const beta = await newVendor('Beta')
    const vendors = [alpha, beta]
    let seed = 19112026
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const notes = new Map<number, number>()
    const payments = new Map<number, number>()
    for (let i = 0; i < 4; i++) await bill(60_000 + random(240_000), {}, pick(vendors))

    async function allocationsFor(contactId: number, existing: number, kind: 'note' | 'payment', limit: number) {
      const open = kind === 'note' ? (await send<CreditOpenBills>(`/api/vendor-credits/${existing}/open`)).body : (await send<OpenBills>(`/api/payments-made/open?contact=${contactId}&payment=${existing}`)).body
      const result: { billId: number | null; amount: number }[] = []
      let left = limit
      for (const item of open.bills) if (left > 0 && random(2)) { const amount = Math.min(left, 1 + random(item.available)); result.push({ billId: item.id, amount }); left -= amount }
      if (left > 0 && open.opening.available > 0 && random(2)) result.push({ billId: null, amount: Math.min(left, 1 + random(open.opening.available)) })
      return result
    }

    async function check() {
      await inDb((sql) => {
        for (const row of sql.exec<{ id: number; total: number; paid_total: number; credited_total: number; status: string; paid: number; credited: number }>(
          `SELECT b.id, b.total, b.paid_total, b.credited_total, b.status,
            (SELECT coalesce(sum(amount), 0) FROM payment_made_allocations WHERE bill_id = b.id) AS paid,
            (SELECT coalesce(sum(amount), 0) FROM vendor_credit_allocations WHERE bill_id = b.id) AS credited FROM bills b`).toArray()) {
          expect(row.paid_total, `bill ${row.id} paid`).toBe(row.paid)
          expect(row.credited_total, `bill ${row.id} credited`).toBe(row.credited)
          expect(row.paid_total + row.credited_total, `bill ${row.id} settled`).toBeLessThanOrEqual(row.total)
          if (row.status !== 'draft') expect(row.status, `bill ${row.id} status`).toBe(billStatus(row.total, row.paid_total + row.credited_total))
        }
        for (const n of sql.exec<{ id: number; total: number; applied_total: number; refunded_total: number; applied: number; refunded: number }>(
          `SELECT n.id, n.total, n.applied_total, n.refunded_total, (SELECT coalesce(sum(amount), 0) FROM vendor_credit_allocations WHERE vendor_credit_id = n.id) AS applied,
            (SELECT coalesce(sum(amount), 0) FROM vendor_credit_refunds WHERE vendor_credit_id = n.id) AS refunded FROM vendor_credits n`).toArray()) {
          expect(n.applied_total, `credit ${n.id} applied`).toBe(n.applied)
          expect(n.refunded_total, `credit ${n.id} refunded`).toBe(n.refunded)
          expect(n.applied_total + n.refunded_total, `credit ${n.id} used`).toBeLessThanOrEqual(n.total)
        }
        for (const who of vendors) {
          const one = (query: string) => sql.exec<{ n: number }>(query, who.id).one().n
          const owed = one("SELECT coalesce(sum(total), 0) AS n FROM bills WHERE contact_id = ? AND status != 'draft'")
            + one("SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
            - one('SELECT coalesce(sum(amount), 0) AS n FROM payments_made WHERE contact_id = ?')
            - one('SELECT coalesce(sum(total), 0) AS n FROM vendor_credits WHERE contact_id = ?')
            + one('SELECT coalesce(sum(r.amount), 0) AS n FROM vendor_credit_refunds r JOIN vendor_credits n ON n.id = r.vendor_credit_id WHERE n.contact_id = ?')
          expect(sql.exec<{ n: number }>('SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ?', who.id).one().n, `${who.display_name} payable`).toBe(owed)
          const opening = one("SELECT coalesce(sum(credit - debit), 0) AS n FROM ledger_entries WHERE contact_id = ? AND source_type = 'opening'")
          const used = one('SELECT coalesce(sum(a.amount), 0) AS n FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id WHERE a.bill_id IS NULL AND p.contact_id = ?')
            + one('SELECT coalesce(sum(a.amount), 0) AS n FROM vendor_credit_allocations a JOIN vendor_credits n ON n.id = a.vendor_credit_id WHERE a.bill_id IS NULL AND n.contact_id = ?')
          expect(used, `${who.display_name} opening used`).toBeLessThanOrEqual(opening)
        }
        const all = sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one()
        expect(all.debit).toBe(all.credit)
      })
    }

    for (let step = 0; step < 90; step++) {
      const action = random(12)
      if (action < 3) {
        const who = pick(vendors)
        const { status, body } = await create({ contactId: who.id, lines: [line({ unitPrice: 20_000 + random(300_000) })] })
        expect(status, JSON.stringify(body)).toBe(201)
        notes.set(body.vendorCredit!.id, who.id)
      } else if (action < 6 && notes.size) {
        const [id, contactId] = pick([...notes])
        const current = await getCredit(id)
        const allocations = await allocationsFor(contactId, id, 'note', current.total - current.refunded_total)
        const { status, body } = await apply(id, ...allocations)
        expect(status, JSON.stringify({ allocations, body })).toBe(200)
      } else if (action < 8 && notes.size) {
        const [id] = pick([...notes])
        const current = await getCredit(id)
        if (current.balance > 0) expect((await refund(id, { amount: 1 + random(current.balance) })).status).toBe(201)
        else if (current.refunds.length) expect((await send(`/api/vendor-credits/${id}/refunds/${current.refunds[0]!.id}`, 'DELETE')).status).toBe(200)
      } else if (action < 9 && notes.size) {
        const [id] = pick([...notes])
        const current = await getCredit(id)
        const { status } = await send(`/api/vendor-credits/${id}`, 'PUT', form({ contactId: current.contact_id, version: current.version, lines: [line({ unitPrice: 10_000 + random(300_000) })] }))
        expect([200, 400], `credit edit ${id}`).toContain(status)
      } else if (action < 10 && notes.size) {
        const [id] = pick([...notes])
        const { status } = await send(`/api/vendor-credits/${id}`, 'DELETE')
        expect([200, 409]).toContain(status)
        if (status === 200) notes.delete(id)
      } else if (action < 11) {
        const who = pick(vendors)
        const allocations = await allocationsFor(who.id, 0, 'payment', 300_000)
        const amount = Math.max(1, allocations.reduce((sum, a) => sum + a.amount, 0))
        const { status, body } = await send<Body>('/api/payments-made', 'POST', { contactId: who.id, date: '2026-02-15', paymentAccountId: cash.id, amount, allocations })
        expect(status, JSON.stringify(body)).toBe(201)
        payments.set(body.payment!.id, who.id)
      } else await bill(20_000 + random(300_000), {}, pick(vendors))
      await check()
    }
    expect(notes.size + payments.size).toBeGreaterThan(0)
  })
})

describe('dates, the lock date, and a stale application', () => {
  it('refuses a refund dated before the vendor credit, and moving the credit after its refund', async () => {
    const note = await credit({ date: '2026-03-01' })
    expect(await refund(note.id, { date: '2026-02-28' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await refund(note.id, { date: '2026-03-01' })).status).toBe(201)
    const current = await getCredit(note.id)
    expect(await send(`/api/vendor-credits/${note.id}`, 'PUT', form({ date: '2026-03-02', version: current.version }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await send(`/api/vendor-credits/${note.id}`, 'PUT', form({ date: '2026-02-20', version: current.version }))).status).toBe(200)
  })

  it('keeps an application dated on or before the lock date as it is, and allows the rest', async () => {
    const note = await credit()
    const one = await bill(40_000)
    const two = await bill(40_000)
    await apply(note.id, { billId: one.id, amount: 30_000 })
    await inDb((sql) => sql.exec("UPDATE vendor_credit_allocations SET date = '2026-02-21' WHERE vendor_credit_id = ?", note.id))
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })).status).toBe(200)
    expect(await apply(note.id, { billId: one.id, amount: 20_000 })).toMatchObject({ status: 400, body: { field: 'allocations.0.amount' } })
    expect(await apply(note.id)).toMatchObject({ status: 400, body: { field: 'allocations' } })
    expect(await getBill(one.id)).toMatchObject({ credited_total: 30_000 })
    const kept = (await apply(note.id, { billId: one.id, amount: 30_000 }, { billId: two.id, amount: 10_000 })).body.vendorCredit!
    expect(kept.allocations.map((a) => [a.bill_id, a.amount, a.date === '2026-02-21'])).toEqual([[one.id, 30_000, true], [two.id, 10_000, false]])
  })

  it('refuses an application sent with an old version', async () => {
    const note = await credit()
    const due = await bill(50_000)
    const put = (version: number, amount: number) => send(`/api/vendor-credits/${note.id}/apply`, 'PUT', { version, allocations: [{ billId: due.id, amount }] })
    expect((await put(note.version, 10_000)).status).toBe(200)
    expect(await put(note.version, 20_000)).toMatchObject({ status: 409 })
    expect(await getBill(due.id)).toMatchObject({ credited_total: 10_000 })
  })
})

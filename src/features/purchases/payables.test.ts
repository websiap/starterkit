import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account } from '@/features/ledger/contract'
import type { ApAging, Bill, PayablesHome, PurchasesHit, VendorBalances, VendorStatement } from './contract'

let cookie: string
let supplies: Account
let cash: Account

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const vendor = async (displayName: string, over: Record<string, unknown> = {}) => (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName, ...over })).body.contact
const bill = async (who: Contact, total: number, date: string, dueDate: string | null = null) => {
  const { body } = await send<{ bill: Bill }>('/api/bills', 'POST', { contactId: who.id, date, dueDate, status: 'posted', lines: [{ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice: total }] })
  expect(body.bill, JSON.stringify(body)).toBeDefined()
  return body.bill
}
const pay = (who: Contact, amount: number, date: string, allocations: { billId: number | null; amount: number }[] = []) =>
  send<{ payment: { id: number } }>('/api/payments-made', 'POST', { contactId: who.id, date, paymentAccountId: cash.id, amount, allocations })
const credit = async (who: Contact, total: number, date: string) =>
  (await send<{ vendorCredit: { id: number } }>('/api/vendor-credits', 'POST', { contactId: who.id, date, lines: [{ accountId: supplies.id, description: 'Retur', quantity: 1000, unitPrice: total }] })).body.vendorCredit
const aging = async (date: string) => (await send<ApAging>(`/api/payables/aging?date=${date}`)).body
/** The payable accounts' balance per vendor at a date (what we owe, positive), straight from the entries. */
const ledgerAt = (date: string) => inDb((sql) => {
  const rows = sql.exec<{ contact_id: number; n: number }>(`SELECT e.contact_id, sum(e.credit - e.debit) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE a.type = 'accounts-payable' AND e.date <= ? GROUP BY e.contact_id`, date).toArray()
  return { total: rows.reduce((sum, row) => sum + row.n, 0), byContact: new Map(rows.map((row) => [row.contact_id, row.n])) }
})

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  supplies = accounts.find((a) => a.code === '6-10000')!
  cash = accounts.find((a) => a.type === 'cash')!
})

describe('Umur hutang', () => {
  it('puts each open bill in the bucket of its due date, per vendor, with the total equal to the payable (AC-F4-01)', async () => {
    const alpha = await vendor('Alpha')
    const beta = await vendor('Beta')
    await bill(alpha, 100_000, '2026-06-01', '2026-07-15')
    await bill(alpha, 200_000, '2026-05-01', '2026-06-20')
    await bill(alpha, 300_000, '2026-02-01', '2026-03-01')
    await bill(beta, 50_000, '2026-04-01', '2026-05-15')
    expect((await send('/api/bills', 'POST', { contactId: beta.id, date: '2026-06-01', status: 'draft', lines: [{ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice: 999_000 }] })).status).toBe(201)

    const report = await aging('2026-06-30')
    expect(report.vendors.map((v) => [v.name, v.total])).toEqual([['Alpha', 600_000], ['Beta', 50_000]])
    expect(report.vendors[0]!.amounts).toEqual({ current: 100_000, d30: 200_000, d60: 0, d90: 0, over90: 300_000, credit: 0 })
    expect(report.vendors[1]!.amounts).toMatchObject({ d60: 50_000, current: 0 })
    expect(report.vendors[0]!.lines.map((l) => [l.kind, l.bucket, l.amount])).toEqual([['bill', 'over90', 300_000], ['bill', 'd30', 200_000], ['bill', 'current', 100_000]])
    expect(report.total).toBe(650_000)
    expect(report.amounts).toMatchObject({ current: 100_000, d30: 200_000, d60: 50_000, over90: 300_000 })
    expect(report.total).toBe((await ledgerAt('2026-06-30')).total)
    expect((await aging('2026-01-31')).vendors).toEqual([])
  })

  it('takes only what was paid by the date, and a payment dated later is not yet made', async () => {
    const who = await vendor('Alpha')
    const due = await bill(who, 100_000, '2026-02-01', '2026-02-15')
    await pay(who, 40_000, '2026-03-10', [{ billId: due.id, amount: 40_000 }])
    expect((await aging('2026-03-09')).vendors[0]).toMatchObject({ total: 100_000, amounts: { d30: 100_000 } })
    expect((await aging('2026-03-10')).vendors[0]).toMatchObject({ total: 60_000 })
    for (const date of ['2026-01-31', '2026-02-01', '2026-03-09', '2026-03-10', '2026-12-31']) expect((await aging(date)).total, date).toBe((await ledgerAt(date)).total)
  })

  it('shows the opening balance as a "Saldo awal" row in over 90 days, reduced by what was paid against it (AC-F4-05)', async () => {
    const who = await vendor('PT Saldo Awal', { openingBalance: 1_000_000 })
    await pay(who, 400_000, '2026-02-15', [{ billId: null, amount: 400_000 }])
    const report = await aging('2026-03-01')
    expect(report.vendors[0]!.lines).toMatchObject([{ kind: 'opening', id: null, number: 'Saldo awal', bucket: 'over90', amount: 600_000 }])
    expect(report.vendors[0]).toMatchObject({ total: 600_000, amounts: { over90: 600_000 } })
    expect(report.total).toBe((await ledgerAt('2026-03-01')).total)
    expect((await send<Contact>(`/api/contacts/${who.id}`)).body.balance).toBe(600_000)
  })

  it('subtracts credit not used: a payment left over and a vendor credit with a balance, and refunds move it', async () => {
    const who = await vendor('Alpha')
    const due = await bill(who, 100_000, '2026-02-01', '2026-03-01')
    const payment = (await pay(who, 130_000, '2026-02-20', [{ billId: due.id, amount: 100_000 }])).body.payment
    const note = await credit(who, 70_000, '2026-02-25')
    const report = await aging('2026-04-30')
    expect(report.vendors[0]!.lines.map((l) => [l.kind, l.bucket, l.amount, l.id])).toEqual([['payment', 'credit', -30_000, payment.id], ['vendor_credit', 'credit', -70_000, note!.id]])
    expect(report.vendors[0]).toMatchObject({ total: -100_000, amounts: { credit: -100_000 } })
    expect(report.total).toBe((await ledgerAt('2026-04-30')).total)
    expect((await send(`/api/vendor-credits/${note!.id}/refunds`, 'POST', { date: '2026-03-05', accountId: cash.id, amount: 20_000 })).status).toBe(201)
    expect((await aging('2026-04-30')).vendors[0]!.total).toBe(-80_000)
    expect((await aging('2026-03-04')).vendors[0]!.total).toBe(-100_000)
  })

  it('refuses a missing or invalid date and needs a session', async () => {
    expect((await send('/api/payables/aging')).status).toBe(400)
    expect((await send('/api/payables/aging?date=2026-13-01')).status).toBe(400)
    expect((await call('/api/payables/aging?date=2026-06-30', { method: 'GET' })).status).toBe(401)
  })
})

describe('overdue on the vendors', () => {
  it('is what is still open on bills past their due date, in the detail and the list, and sorts', async () => {
    const alpha = await vendor('Alpha')
    const beta = await vendor('Beta')
    const late = await bill(alpha, 100_000, '2026-02-01', '2026-02-15')
    await bill(alpha, 70_000, '2026-02-02', '2099-01-01')
    await bill(beta, 500_000, '2026-02-03', '2026-02-20')
    await pay(alpha, 30_000, '2026-03-01', [{ billId: late.id, amount: 30_000 }])
    expect((await send<Contact>(`/api/contacts/${alpha.id}`)).body).toMatchObject({ balance: 140_000, overdue: 70_000 })
    const list = (await send<{ items: Contact[] }>('/api/vendors?sort=-overdue')).body.items
    expect(list.map((c) => [c.display_name, c.overdue])).toEqual([['Beta', 500_000], ['Alpha', 70_000]])
    await pay(alpha, 70_000, '2026-03-02', [{ billId: late.id, amount: 70_000 }])
    expect((await send<Contact>(`/api/contacts/${alpha.id}`)).body.overdue).toBe(0)
  })
})

describe('home summary', () => {
  it('gives the totals today and the five oldest overdue bills', async () => {
    const alpha = await vendor('Alpha', { openingBalance: 50_000 })
    const beta = await vendor('Beta')
    const first = await bill(alpha, 100_000, '2026-02-01', '2026-02-10')
    await bill(beta, 200_000, '2026-02-02', '2026-02-05')
    for (let day = 11; day <= 15; day++) await bill(beta, 10_000, '2026-02-03', `2026-02-${day}`)
    await bill(alpha, 70_000, '2026-02-04', '2099-01-01')
    await pay(alpha, 40_000, '2026-03-01', [{ billId: first.id, amount: 40_000 }])
    const { body } = await send<PayablesHome>('/api/payables/summary')
    expect(body).toMatchObject({ total: 50_000 + 100_000 + 200_000 + 50_000 + 70_000 - 40_000, openCount: 8, openBalance: 100_000 - 40_000 + 200_000 + 50_000 + 70_000, overdueCount: 7, overdueBalance: 60_000 + 200_000 + 50_000 })
    expect(body.overdue.map((row) => [row.contact_name, row.due_date, row.balance])).toEqual([['Beta', '2026-02-05', 200_000], ['Alpha', '2026-02-10', 60_000], ['Beta', '2026-02-11', 10_000], ['Beta', '2026-02-12', 10_000], ['Beta', '2026-02-13', 10_000]])
    expect(body.total).toBe((await aging(body.today)).total)
  })

  it('needs a session', async () => {
    expect((await call('/api/payables/summary', { method: 'GET' })).status).toBe(401)
  })
})

describe('palette search', () => {
  it('finds bills, payments made, vendor credits, and expenses by number, the vendor\'s own number, reference, or vendor name', async () => {
    const who = await vendor('PT Sinar Terang')
    const other = await vendor('CV Lain')
    const made = await bill(who, 150_000, '2026-02-01')
    const keyed = (await send<{ bill: Bill }>('/api/bills', 'POST', { contactId: who.id, date: '2026-02-02', vendorReference: 'FAK/2026/88', status: 'posted', lines: [{ accountId: supplies.id, description: 'Bahan', quantity: 1000, unitPrice: 20_000 }] })).body.bill
    await bill(other, 20_000, '2026-02-03')
    await pay(who, 30_000, '2026-02-10')
    await credit(who, 10_000, '2026-02-11')
    await send('/api/expenses', 'POST', { date: '2026-02-13', paymentAccountId: cash.id, reference: 'STRUK-77', contactId: who.id, lines: [{ accountId: supplies.id, description: 'Listrik', amount: 8_000 }] })
    await send('/api/expenses', 'POST', { date: '2026-02-14', paymentAccountId: cash.id, reference: 'STRUK-77', lines: [{ accountId: supplies.id, description: 'Air', amount: 3_000 }] })
    const find = async (q: string) => (await send<{ items: PurchasesHit[] }>(`/api/purchases/search?q=${encodeURIComponent(q)}`)).body.items
    expect((await find(made.number)).map((hit) => [hit.kind, hit.label])).toEqual([['bill', made.number]])
    expect((await find('fak/2026')).map((hit) => [hit.kind, hit.label])).toEqual([['bill', keyed.number]])
    expect((await find('sinar')).map((hit) => hit.kind).sort()).toEqual(['bill', 'bill', 'expense', 'payment', 'vendor_credit'])
    expect((await find('STRUK-77')).map((hit) => hit.kind)).toEqual(['expense', 'expense'])
    expect((await find('fak/2026'))[0]!.description).toContain('PT Sinar Terang · FAK/2026/88')
    expect(await find('zzz')).toEqual([])
    expect((await send<{ items: PurchasesHit[] }>('/api/purchases/search')).body.items).toEqual([])
    expect(await find('%')).toEqual([])
  })
})

describe('Ringkasan saldo pemasok', () => {
  it('gives each vendor the opening, what grew and shrank the payable, and the closing, and leaves out the idle', async () => {
    const alpha = await vendor('Alpha', { openingBalance: 100_000 })
    const beta = await vendor('Beta')
    await vendor('Gamma')
    await bill(alpha, 300_000, '2026-02-10')
    await bill(beta, 80_000, '2026-03-05')
    await pay(alpha, 150_000, '2026-03-10')
    const { body } = await send<VendorBalances>('/api/payables/vendor-balances?from=2026-03-01&to=2026-03-31')
    expect(body.rows).toEqual([
      { contact_id: alpha.id, name: 'Alpha', opening: 400_000, increase: 0, decrease: 150_000, closing: 250_000 },
      { contact_id: beta.id, name: 'Beta', opening: 0, increase: 80_000, decrease: 0, closing: 80_000 },
    ])
    expect((await send<VendorBalances>('/api/payables/vendor-balances?from=2026-03-01&to=2026-03-31&zero=1')).body.rows.map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma'])
    expect(body.rows.reduce((sum, r) => sum + r.closing, 0)).toBe((await aging('2026-03-31')).total)
    expect((await send('/api/payables/vendor-balances?from=2026-04-01&to=2026-03-01')).status).toBe(400)
  })
})

describe('Rekening pemasok', () => {
  it('lists every entry on the vendor\'s payable with a running balance, and what is open at the end', async () => {
    const who = await vendor('Alpha', { openingBalance: 50_000 })
    const other = await vendor('Beta')
    const first = await bill(who, 200_000, '2026-02-10', '2026-03-10')
    await bill(other, 999_000, '2026-02-11')
    await pay(who, 80_000, '2026-03-05', [{ billId: first.id, amount: 80_000 }])
    await bill(who, 30_000, '2026-04-02', '2026-05-02')
    const { status, body } = await send<VendorStatement>(`/api/payables/statement?contact=${who.id}&from=2026-02-01&to=2026-03-31`)
    expect(status).toBe(200)
    expect(body.vendor).toMatchObject({ id: who.id, name: 'Alpha' })
    expect(body.opening).toBe(50_000)
    expect(body.lines.map((l) => [l.date, l.source_type, l.number, l.increase, l.decrease, l.balance])).toEqual([
      ['2026-02-10', 'bill', first.number, 200_000, 0, 250_000],
      ['2026-03-05', 'payment_made', expect.any(String), 0, 80_000, 170_000],
    ])
    expect(body).toMatchObject({ increase: 200_000, decrease: 80_000, closing: 170_000 })
    expect(body.open!.total).toBe(170_000)
    expect(body.open!.lines.map((l) => [l.kind, l.amount])).toEqual([['bill', 120_000], ['opening', 50_000]])
    const before = (await send<VendorStatement>(`/api/payables/statement?contact=${who.id}&from=2026-04-10&to=2026-04-20`)).body
    expect(before).toMatchObject({ opening: 200_000, lines: [], closing: 200_000 })
  })

  it('answers 404 for a customer or an unknown contact and 400 for a bad request', async () => {
    const customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Pelanggan' })).body.contact
    expect((await send(`/api/payables/statement?contact=${customer.id}&from=2026-01-01&to=2026-01-31`)).status).toBe(404)
    expect((await send('/api/payables/statement?contact=999&from=2026-01-01&to=2026-01-31')).status).toBe(404)
    expect((await send('/api/payables/statement?contact=x&from=2026-01-01&to=2026-01-31')).status).toBe(400)
    expect((await send('/api/payables/statement?contact=1&from=2026-02-01&to=2026-01-31')).status).toBe(400)
  })
})

describe('the aging, the ledger, and the vendors\' balances always agree (AC-F4-01)', () => {
  it('holds at many dates through a random mix of documents on different dates', async () => {
    const vendors = [await vendor('Alpha', { openingBalance: 300_000 }), await vendor('Beta'), await vendor('Gamma', { openingBalance: 120_000 })]
    let seed = 20261119
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
    const pick = <T,>(items: T[]) => items[random(items.length)]!
    const day = () => `2026-0${2 + random(5)}-${String(1 + random(28)).padStart(2, '0')}`
    const bills: { id: number }[] = []
    const notes: number[] = []

    for (let step = 0; step < 70; step++) {
      const action = random(10)
      const who = pick(vendors)
      if (action < 3) {
        const date = day()
        const due = `2026-0${2 + random(7)}-${String(1 + random(28)).padStart(2, '0')}`
        const made = await bill(who, 10_000 + random(200_000), date, random(3) ? (due < date ? date : due) : null)
        bills.push({ id: made.id })
      } else if (action < 6) {
        const open = (await send<{ bills: { id: number; available: number }[]; opening: { available: number } }>(`/api/payments-made/open?contact=${who.id}`)).body
        const allocations: { billId: number | null; amount: number }[] = []
        for (const item of open.bills) if (random(2)) allocations.push({ billId: item.id, amount: 1 + random(item.available) })
        if (open.opening.available > 0 && random(2)) allocations.push({ billId: null, amount: 1 + random(open.opening.available) })
        const amount = allocations.reduce((sum, a) => sum + a.amount, 0) + (random(3) ? 0 : random(50_000))
        if (amount > 0) expect((await pay(who, amount, day(), allocations)).status).toBe(201)
      } else if (action < 7) notes.push((await credit(who, 5_000 + random(80_000), day()))!.id)
      else if (action < 8 && notes.length) {
        const id = pick(notes)
        const note = (await send<{ balance: number }>(`/api/vendor-credits/${id}`)).body
        if (note.balance > 0) expect((await send(`/api/vendor-credits/${id}/refunds`, 'POST', { date: '2026-08-15', accountId: cash.id, amount: 1 + random(note.balance) })).status).toBe(201)
      } else if (action < 9 && notes.length) {
        const id = pick(notes)
        const note = (await send<{ balance: number }>(`/api/vendor-credits/${id}`)).body
        const open = (await send<{ bills: { id: number; available: number }[] }>(`/api/vendor-credits/${id}/open`)).body
        const item = open.bills[0]
        if (item && note.balance > 0) await send(`/api/vendor-credits/${id}/apply`, 'PUT', { allocations: [{ billId: item.id, amount: Math.min(item.available, 1 + random(note.balance)) }] })
      }
    }

    for (const date of ['2026-01-31', '2026-02-15', '2026-03-31', '2026-04-20', '2026-05-31', '2026-06-15', '2026-07-31', '2026-08-31', '2026-09-30', '2026-12-31']) {
      const report = await aging(date)
      const ledger = await ledgerAt(date)
      expect(report.total, `total at ${date}`).toBe(ledger.total)
      expect(Object.values(report.amounts).reduce((sum, n) => sum + n, 0), `buckets at ${date}`).toBe(report.total)
      for (const row of report.vendors) {
        expect(row.total, `${row.name} at ${date}`).toBe(ledger.byContact.get(row.contact_id) ?? 0)
        expect(row.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(row.total)
        for (const line of row.lines) if (line.kind === 'bill') expect(line.amount, `${line.number} at ${date}`).toBeGreaterThan(0)
      }
      for (const [contact, balance] of ledger.byContact) if (balance !== 0) expect(report.vendors.find((v) => v.contact_id === contact)?.total, `vendor ${contact} at ${date}`).toBe(balance)
      const balances = (await send<VendorBalances>(`/api/payables/vendor-balances?from=2026-01-01&to=${date}&zero=1`)).body
      expect(balances.rows.reduce((sum, row) => sum + row.closing, 0), `summary at ${date}`).toBe(report.total)
    }
    expect(bills.length).toBeGreaterThan(5)
  })
})

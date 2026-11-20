import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item } from '@/features/items/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { Bill } from '@/features/purchases/contract'
import type { CreditNote, Invoice, Receipt } from '@/features/sales/contract'
import { replayMismatches, valuations } from './testing'

let cookie: string
let accounts: Account[]
let vendor: Contact
let customer: Contact
let kopi: Item
let teh: Item

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const named = (code: string) => accounts.find((account) => account.code === code)!
const inventory = () => named('1-10500')
const cogs = () => named('5-10000')

const line = (item: Item, over: Record<string, unknown> = {}) => ({ itemId: item.id, accountId: named('4-10000').id, description: item.name, quantity: 4_000, unitPrice: 50_000, ...over })
const buyLine = (item: Item, quantity: number, unitPrice: number) => ({ itemId: item.id, accountId: inventory().id, description: item.name, quantity, unitPrice })
const buy = (lines: unknown[], date = '2026-02-10') => send<{ bill: Bill }>('/api/bills', 'POST', { contactId: vendor.id, date, status: 'posted', lines })
const sell = (lines: unknown[], date = '2026-02-12', over: Record<string, unknown> = {}) => send<{ invoice: Invoice }>('/api/invoices', 'POST', { contactId: customer.id, date, status: 'posted', lines, ...over })
const receipt = (lines: unknown[], date = '2026-02-12') => send<{ receipt: Receipt }>('/api/receipts', 'POST', { date, depositAccountId: accounts.find((a) => a.type === 'cash' && a.children === 0)!.id, lines })
const creditNote = (lines: unknown[], date = '2026-02-20') => send<{ creditNote: CreditNote }>('/api/credit-notes', 'POST', { contactId: customer.id, date, lines })
const entries = async (type: string, id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=${type}&id=${id}`)).body.items
const movements = () => inDb((sql) => sql.exec<{ id: number; item_id: number; date: string; seq: number; direction: string; quantity: number; total_cost: number; qty_after: number; value_after: number; source_type: string; cost_basis: string }>(
  'SELECT id, item_id, date, seq, direction, quantity, total_cost, qty_after, value_after, source_type, cost_basis FROM stock_movements ORDER BY id').toArray())
const snapshot = () => inDb((sql) => ({
  movements: sql.exec('SELECT * FROM stock_movements ORDER BY id').toArray(),
  entries: sql.exec('SELECT source_type, source_id, line_no, account_id, debit, credit FROM ledger_entries ORDER BY id').toArray(),
}))
const consistent = async () => {
  expect(await inDb((sql) => valuations(sql).filter((v) => v.valuation !== v.balance))).toEqual([])
  expect(await inDb((sql) => replayMismatches(sql))).toEqual([])
}
const costOf = (list: SourceEntry[]) => list.find((e) => e.account_id === cogs().id)

async function newItem(name: string) {
  return (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name, sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id })).body.item
}

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju' })).body.contact
  kopi = await newItem('Kopi')
  teh = await newItem('Teh')
})

describe('availability', () => {
  it('is the lowest quantity on hand from the date onward, not counting the document being edited', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-10')
    const invoice = (await sell([line(kopi, { quantity: 4_000 })], '2026-02-12')).body.invoice
    await receipt([line(kopi, { quantity: 3_000 })], '2026-02-15')
    const at = async (date: string, exclude = '') => (await send<{ items: Record<string, number> }>(`/api/inventory/availability?items=${kopi.id},${teh.id}&date=${date}${exclude}`)).body.items
    expect(await at('2026-02-11')).toEqual({ [kopi.id]: 3_000, [teh.id]: 0 })
    expect(await at('2026-02-11', `&exclude=invoice:${invoice.id}`)).toMatchObject({ [kopi.id]: 7_000 })
    expect(await at('2026-02-20')).toMatchObject({ [kopi.id]: 3_000 })
    expect(await at('2026-02-09')).toMatchObject({ [kopi.id]: 0 })
    expect((await send('/api/inventory/availability?items=x&date=2026-02-11')).status).toBe(400)
    expect((await send(`/api/inventory/availability?items=${kopi.id}&date=nope`)).status).toBe(400)
  })
})

describe('invoices of inventory items', () => {
  it('take the goods out at the average cost and post it as their own cost entries', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)])
    const { status, body } = await sell([line(kopi, { quantity: 4_000 })])
    expect(status).toBe(201)
    expect((await movements()).at(-1)).toMatchObject({ direction: 'out', quantity: 4_000, total_cost: 120_000, qty_after: 6_000, value_after: 180_000, cost_basis: 'average', source_type: 'invoice' })
    const cost = await entries('cogs_invoice', body.invoice.id)
    expect(cost.map((e) => [e.account_id, e.debit, e.credit])).toEqual([[cogs().id, 120_000, 0], [inventory().id, 0, 120_000]])
    // The invoice's own journal is the sale alone.
    expect((await entries('invoice', body.invoice.id)).some((e) => e.account_id === inventory().id)).toBe(false)
    await consistent()
  })

  it('cost a receipt too, and a credit note brings the goods back at the average of its date', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)])
    const sold = (await receipt([line(kopi, { quantity: 4_000 })])).body.receipt
    expect((await entries('cogs_receipt', sold.id)).map((e) => [e.account_id, e.debit, e.credit])).toEqual([[cogs().id, 120_000, 0], [inventory().id, 0, 120_000]])
    const back = (await creditNote([line(kopi, { quantity: 1_000 })])).body.creditNote
    expect((await movements()).at(-1)).toMatchObject({ direction: 'in', quantity: 1_000, total_cost: 30_000, qty_after: 7_000, value_after: 210_000, cost_basis: 'average' })
    expect((await entries('cogs_credit_note', back.id)).map((e) => [e.account_id, e.debit, e.credit])).toEqual([[cogs().id, 0, 30_000], [inventory().id, 30_000, 0]])
    await consistent()
  })

  it('move no goods on a credit note line with "kembalikan ke stok" off, and none for a service item or a draft', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)])
    await creditNote([line(kopi, { quantity: 1_000, restock: false })])
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    await sell([line(service)])
    await sell([line(kopi)], '2026-02-12', { status: 'draft' })
    expect(await movements()).toHaveLength(1)
    await consistent()
  })

  it('refuse more than is on hand on that date, with nothing written (AC-F7-03)', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-10')
    const before = await snapshot()
    const refused = await sell([line(kopi, { quantity: 10_001 })])
    expect(refused.status).toBe(409)
    expect(refused.body.error).toContain('Kopi')
    expect((await sell([line(kopi, { quantity: 1_000 })], '2026-02-09')).status).toBe(409)
    expect(await snapshot()).toEqual(before)
    expect((await send<{ total: number }>('/api/invoices')).body.total).toBe(0)
  })

  it('count a purchase and a sale of the same day in either order of entry', async () => {
    const early = await sell([line(kopi, { quantity: 1_000 })], '2026-02-10')
    expect(early.status).toBe(409)
    await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-10')
    expect((await sell([line(kopi, { quantity: 1_000 })], '2026-02-10')).status).toBe(201)
    await consistent()
  })

  it('give later sales a new cost when a purchase is entered before them, and post their cost entries again (AC-F7-02)', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-05')
    const first = (await sell([line(kopi, { quantity: 4_000 })], '2026-02-12')).body.invoice
    const second = (await receipt([line(kopi, { quantity: 6_000 })], '2026-02-15')).body.receipt
    expect(costOf(await entries('cogs_invoice', first.id))).toMatchObject({ debit: 120_000 })
    expect(costOf(await entries('cogs_receipt', second.id))).toMatchObject({ debit: 180_000 })
    await buy([buyLine(kopi, 10_000, 50_000)], '2026-02-10')
    // Average on the 12th: (300,000 + 500,000) / 20,000 = 40 per unit.
    expect(costOf(await entries('cogs_invoice', first.id))).toMatchObject({ debit: 160_000 })
    expect(costOf(await entries('cogs_receipt', second.id))).toMatchObject({ debit: 240_000 })
    expect((await movements()).filter((m) => m.direction === 'out').map((m) => m.total_cost)).toEqual([160_000, 240_000])
    await consistent()
  })

  it('refuse a backdated sale that would starve a later one, and a bill edit or delete that takes the stock from a sale', async () => {
    const bill = (await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-05')).body.bill
    await sell([line(kopi, { quantity: 8_000 })], '2026-02-12')
    expect((await sell([line(kopi, { quantity: 3_000 })], '2026-02-08')).status).toBe(409)
    expect(await send(`/api/bills/${bill.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect((await send(`/api/bills/${bill.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-05', status: 'posted', lines: [buyLine(kopi, 7_000, 30_000)], version: bill.version })).status).toBe(409)
    await consistent()
  })

  it('replay nothing when only the memo changes, and re-cost the sale when its quantity changes', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)])
    const created = (await sell([line(kopi, { quantity: 4_000 })])).body.invoice
    const before = await snapshot()
    const edited = await send<{ invoice: Invoice }>(`/api/invoices/${created.id}`, 'PUT', { contactId: customer.id, date: '2026-02-12', status: 'posted', notes: 'Catatan', reference: 'PO-1', lines: [line(kopi, { quantity: 4_000, unitPrice: 55_000 })], version: created.version })
    expect(edited.status).toBe(200)
    // Only the line ids the rows point at change (the lines are written again on every save).
    const unlinked = (rows: Record<string, unknown>[]) => rows.map(({ source_line_id, ...row }) => row)
    expect(unlinked((await snapshot()).movements as Record<string, unknown>[])).toEqual(unlinked(before.movements as Record<string, unknown>[]))
    const more = await send<{ invoice: Invoice }>(`/api/invoices/${created.id}`, 'PUT', { contactId: customer.id, date: '2026-02-12', status: 'posted', lines: [line(kopi, { quantity: 5_000 })], version: edited.body.invoice.version })
    expect(more.status).toBe(200)
    expect(costOf(await entries('cogs_invoice', created.id))).toMatchObject({ debit: 150_000 })
    await consistent()
  })

  it('take their cost entries and movements away when deleted or saved back as a draft', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)])
    const created = (await sell([line(kopi, { quantity: 4_000 })])).body.invoice
    const draft = await send<{ invoice: Invoice }>(`/api/invoices/${created.id}`, 'PUT', { contactId: customer.id, date: '2026-02-12', status: 'draft', lines: [line(kopi)], version: created.version })
    expect(draft.status).toBe(200)
    expect(await entries('cogs_invoice', created.id)).toEqual([])
    expect(await movements()).toHaveLength(1)
    await send(`/api/invoices/${created.id}`, 'PUT', { contactId: customer.id, date: '2026-02-12', status: 'posted', lines: [line(kopi)], version: draft.body.invoice.version })
    expect(await entries('cogs_invoice', created.id)).toHaveLength(2)
    expect((await send(`/api/invoices/${created.id}`, 'DELETE')).status).toBe(200)
    expect(await entries('cogs_invoice', created.id)).toEqual([])
    expect(await movements()).toHaveLength(1)
    await consistent()
  })

  it('re-cost sales when the opening stock changes', async () => {
    const opening = (await send<{ version: number | null }>('/api/inventory/opening-stock')).body
    const saved = (await send<{ version: number }>('/api/inventory/opening-stock', 'PUT', { version: opening.version, lines: [{ itemId: kopi.id, quantity: 10_000, value: 300_000 }] })).body
    const sale = (await sell([line(kopi, { quantity: 4_000 })], '2026-02-12')).body.invoice
    expect(costOf(await entries('cogs_invoice', sale.id))).toMatchObject({ debit: 120_000 })
    expect((await send('/api/inventory/opening-stock', 'PUT', { version: saved.version, lines: [{ itemId: kopi.id, quantity: 10_000, value: 400_000 }] })).status).toBe(200)
    expect(costOf(await entries('cogs_invoice', sale.id))).toMatchObject({ debit: 160_000 })
    await consistent()
  })

  it('never touch an entry on or before the lock date when a purchase is backdated (AC-F7-04)', async () => {
    await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-02')
    const early = (await sell([line(kopi, { quantity: 2_000 })], '2026-02-04')).body.invoice
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-05', reason: '' })
    const late = (await sell([line(kopi, { quantity: 2_000 })], '2026-02-12')).body.invoice
    const lockedBefore = await entries('cogs_invoice', early.id)
    expect((await buy([buyLine(kopi, 10_000, 60_000)], '2026-02-06')).status).toBe(201)
    expect(await entries('cogs_invoice', early.id)).toEqual(lockedBefore)
    expect(costOf(await entries('cogs_invoice', late.id))).toMatchObject({ debit: 93_333 })
    // A purchase on a locked date is refused before it touches stock.
    const stock = await movements()
    expect((await buy([buyLine(kopi, 1_000, 1_000)], '2026-02-03')).status).toBe(400)
    expect(await movements()).toEqual(stock)
    await consistent()
  })

  it('are refused before a recompute that would pass the limit, naming how many movements it touches (AC-F7-06)', async () => {
    const first = (await buy([buyLine(kopi, 10_000, 30_000)], '2026-02-10')).body.bill
    await inDb((sql) => {
      for (let n = 0; n < 10_001; n++) {
        sql.exec(`INSERT INTO stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, given_cost, cost_basis, qty_after, value_after, source_type, source_id)
          VALUES (?, '2026-03-01', ?, 'out', 1, 0, 0, 0, 'average', 0, 0, 'invoice', 1000000)`, kopi.id, 1000 + n)
      }
    })
    const before = await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM stock_movements').one().n)
    const refused = await send('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-09', status: 'posted', lines: [buyLine(kopi, 1_000, 1_000)] })
    expect(refused.status).toBe(409)
    expect(refused.body.error).toMatch(/10\.?00[12] gerakan stok/)
    expect(await inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM stock_movements').one().n)).toBe(before)
    expect((await send<{ total: number }>('/api/bills')).body.total).toBe(1)
    expect(first.id).toBeGreaterThan(0)
  })
})

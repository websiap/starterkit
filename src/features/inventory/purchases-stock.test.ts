import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item } from '@/features/items/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { TaxRate } from '@/features/items/contract'
import type { Bill, VendorCredit } from '@/features/purchases/contract'
import { replayMismatches, valuations } from './testing'

let cookie: string
let accounts: Account[]
let vendor: Contact
let kopi: Item
let teh: Item

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const named = (code: string) => accounts.find((account) => account.code === code)!
const inventory = () => named('1-10500')

const line = (item: Item, over: Record<string, unknown> = {}) => ({ itemId: item.id, accountId: named('6-10000').id, description: item.name, quantity: 10_000, unitPrice: 30_000, ...over })
const bill = (lines: unknown[], over: Record<string, unknown> = {}) => send<{ bill: Bill }>('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines, ...over })
const credit = (lines: unknown[], over: Record<string, unknown> = {}) => send<{ vendorCredit: VendorCredit }>('/api/vendor-credits', 'POST', { contactId: vendor.id, date: '2026-02-20', lines, ...over })
const entries = async (type: string, id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=${type}&id=${id}`)).body.items
const movements = () => inDb((sql) => sql.exec<{ item_id: number; date: string; direction: string; quantity: number; total_cost: number; given_cost: number; qty_after: number; value_after: number; source_type: string; source_id: number; source_line_id: number | null }>(
  'SELECT item_id, date, direction, quantity, total_cost, given_cost, qty_after, value_after, source_type, source_id, source_line_id FROM stock_movements ORDER BY id').toArray())
/** AC-F7-01 and AC-F7-05 together: every inventory account equals its valuation and every stored balance is a replay's. */
const consistent = async () => {
  expect(await inDb((sql) => valuations(sql).filter((v) => v.valuation !== v.balance))).toEqual([])
  expect(await inDb((sql) => replayMismatches(sql))).toEqual([])
}

async function newItem(name: string) {
  return (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name, sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id })).body.item
}

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
  kopi = await newItem('Kopi')
  teh = await newItem('Teh')
})

describe('bills of inventory items', () => {
  it('bring the goods into stock at the line cost, on the inventory account whatever account the form said', async () => {
    const { status, body } = await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000 }), line(teh, { quantity: 2_500, unitPrice: 40_000 })])
    expect(status).toBe(201)
    expect(await movements()).toEqual([
      { item_id: kopi.id, date: '2026-02-10', direction: 'in', quantity: 10_000, total_cost: 300_000, given_cost: 300_000, qty_after: 10_000, value_after: 300_000, source_type: 'bill', source_id: body.bill.id, source_line_id: expect.any(Number) },
      { item_id: teh.id, date: '2026-02-10', direction: 'in', quantity: 2_500, total_cost: 100_000, given_cost: 100_000, qty_after: 2_500, value_after: 100_000, source_type: 'bill', source_id: body.bill.id, source_line_id: expect.any(Number) },
    ])
    expect(body.bill.lines.map((l) => l.account_id)).toEqual([inventory().id, inventory().id])
    const posted = await entries('bill', body.bill.id)
    expect(posted.filter((e) => e.account_id === inventory().id).map((e) => e.debit)).toEqual([300_000, 100_000])
    await consistent()
  })

  it('cost the line after its share of the document discount, and the rest of the discount goes to the discount account', async () => {
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'non_inventory', name: 'Plastik', sellable: false, purchasable: true, costAccountId: named('6-10000').id })).body.item
    const { body } = await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000 }), line(service, { quantity: 1_000, unitPrice: 100_000, accountId: named('6-10000').id })], { discountKind: 'amount', discountValue: 40_000 })
    // 400,000 of lines, 40,000 off: the coffee takes 30,000 (300/400), the plastic 10,000.
    const [coffee] = await movements()
    expect(coffee).toMatchObject({ total_cost: 270_000, qty_after: 10_000, value_after: 270_000 })
    const posted = await entries('bill', body.bill.id)
    expect(posted.find((e) => e.account_id === inventory().id)).toMatchObject({ debit: 270_000 })
    expect(posted.filter((e) => e.credit > 0 && e.account_id !== named('2-10100').id).reduce((sum, e) => sum + e.credit, 0)).toBe(10_000)
    expect(posted.reduce((sum, e) => sum + e.debit - e.credit, 0)).toBe(0)
    await consistent()
  })

  it('cost the line before tax, with tax added or already in the prices', async () => {
    const ppn = (await send<{ items: TaxRate[] }>('/api/tax-rates')).body.items.find((t) => t.code === 'PPN11')!
    const added = await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000, taxRateId: ppn.id })])
    expect(added.body.bill.total).toBe(333_000)
    expect((await movements())[0]).toMatchObject({ total_cost: 300_000 })
    const inclusive = await bill([line(teh, { quantity: 10_000, unitPrice: 33_300, taxRateId: ppn.id })], { pricesIncludeTax: true })
    expect(inclusive.body.bill.total).toBe(333_000)
    expect((await movements())[1]).toMatchObject({ item_id: teh.id, total_cost: 300_000 })
    await consistent()
  })

  it('replay nothing when an edit leaves the stock lines alone, and move the stock when quantity, cost, or date change', async () => {
    const created = (await bill([line(kopi)])).body.bill
    const before = await inDb((sql) => sql.exec('SELECT id, seq FROM stock_movements').toArray())
    const edited = await send<{ bill: Bill }>(`/api/bills/${created.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', notes: 'Catatan baru', vendorReference: 'INV-9', lines: [line(kopi)], version: created.version })
    expect(edited.status).toBe(200)
    expect(await inDb((sql) => sql.exec('SELECT id, seq FROM stock_movements').toArray())).toEqual(before)
    const more = await send<{ bill: Bill }>(`/api/bills/${created.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-12', status: 'posted', lines: [line(kopi, { quantity: 12_000, unitPrice: 31_000 })], version: edited.body.bill.version })
    expect(more.status).toBe(200)
    expect(await movements()).toMatchObject([{ date: '2026-02-12', quantity: 12_000, total_cost: 372_000, qty_after: 12_000, value_after: 372_000 }])
    await consistent()
  })

  it('move no stock as drafts, and a posted bill saved back as a draft takes its goods out again', async () => {
    const draft = (await bill([line(kopi)], { status: 'draft' })).body.bill
    expect(await movements()).toEqual([])
    const posted = await send<{ bill: Bill }>(`/api/bills/${draft.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [line(kopi)], version: draft.version })
    expect(await movements()).toHaveLength(1)
    await send(`/api/bills/${draft.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'draft', lines: [line(kopi)], version: posted.body.bill.version })
    expect(await movements()).toEqual([])
    await consistent()
  })

  it('take their goods out when deleted, unless the goods are already gone', async () => {
    const created = (await bill([line(kopi)])).body.bill
    expect((await credit([line(kopi, { quantity: 4_000, unitPrice: 30_000 })])).status).toBe(201)
    expect(await send(`/api/bills/${created.id}`, 'DELETE')).toMatchObject({ status: 409 })
    expect(await movements()).toHaveLength(2)
    const other = (await bill([line(teh)])).body.bill
    expect((await send(`/api/bills/${other.id}`, 'DELETE')).status).toBe(200)
    expect((await movements()).map((m) => m.item_id)).toEqual([kopi.id, kopi.id])
    await consistent()
  })

  it('refuse an edit that would leave later returns without stock, naming the item and the date', async () => {
    const created = (await bill([line(kopi)])).body.bill
    await credit([line(kopi, { quantity: 8_000, unitPrice: 30_000 })])
    const lower = await send(`/api/bills/${created.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [line(kopi, { quantity: 5_000 })], version: created.version })
    expect(lower.status).toBe(409)
    expect(lower.body.error).toContain('Kopi')
    expect(await movements()).toMatchObject([{ quantity: 10_000 }, { quantity: 8_000 }])
  })

  it('are refused on a locked date before they touch stock', async () => {
    await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-15', reason: '' })
    expect(await bill([line(kopi)])).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await movements()).toEqual([])
  })
})

describe('vendor credits of inventory items', () => {
  it('take the goods out at the value they credit, and the average follows', async () => {
    await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000 })])
    await bill([line(kopi, { quantity: 10_000, unitPrice: 40_000 })], { date: '2026-02-12' })
    const { status, body } = await credit([line(kopi, { quantity: 5_000, unitPrice: 50_000 })])
    expect(status).toBe(201)
    expect((await movements()).at(-1)).toMatchObject({ direction: 'out', quantity: 5_000, total_cost: 250_000, given_cost: 250_000, qty_after: 15_000, value_after: 450_000 })
    const posted = await entries('vendor_credit', body.vendorCredit.id)
    expect(posted.find((e) => e.account_id === inventory().id)).toMatchObject({ credit: 250_000 })
    expect(body.vendorCredit.lines[0]).toMatchObject({ account_id: inventory().id, restock: true })
    await consistent()
  })

  it('credit the cost of goods sold, and move no goods, when "kembalikan ke stok" is off', async () => {
    await bill([line(kopi)])
    const { body } = await credit([line(kopi, { quantity: 1_000, unitPrice: 5_000, restock: false })])
    expect(await movements()).toHaveLength(1)
    expect(body.vendorCredit.lines[0]).toMatchObject({ account_id: named('5-10000').id, restock: false })
    expect((await entries('vendor_credit', body.vendorCredit.id)).find((e) => e.account_id === named('5-10000').id)).toMatchObject({ credit: 5_000 })
    await consistent()
  })

  it('take the exact remaining value when they empty the stock, and post the difference against the adjustment account', async () => {
    await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000 })])
    const { body } = await credit([line(kopi, { quantity: 10_000, unitPrice: 35_000 })])
    expect((await movements()).at(-1)).toMatchObject({ direction: 'out', total_cost: 300_000, given_cost: 350_000, qty_after: 0, value_after: 0 })
    const difference = await entries('inventory_return_difference', body.vendorCredit.id)
    expect(difference.map((e) => [e.account_id, e.debit, e.credit])).toEqual([[inventory().id, 50_000, 0], [named('5-10200').id, 0, 50_000]])
    await consistent()
  })

  it('post the difference again when an earlier bill changes whether the return empties the stock', async () => {
    await bill([line(kopi, { quantity: 10_000, unitPrice: 30_000 })])
    const { body } = await credit([line(kopi, { quantity: 10_000, unitPrice: 35_000 })])
    expect((await entries('inventory_return_difference', body.vendorCredit.id))).toHaveLength(2)
    await bill([line(kopi, { quantity: 5_000, unitPrice: 20_000 })], { date: '2026-02-15' })
    expect((await movements()).find((m) => m.direction === 'out')).toMatchObject({ total_cost: 350_000, given_cost: 350_000, qty_after: 5_000, value_after: 50_000 })
    expect(await entries('inventory_return_difference', body.vendorCredit.id)).toEqual([])
    await consistent()
  })

  it('refuse a return of more than is on hand, and a delete takes the difference entries with it', async () => {
    await bill([line(kopi, { quantity: 10_000 })])
    expect(await credit([line(kopi, { quantity: 10_001 })])).toMatchObject({ status: 409 })
    const { body } = await credit([line(kopi, { quantity: 10_000, unitPrice: 35_000 })])
    expect((await send(`/api/vendor-credits/${body.vendorCredit.id}`, 'DELETE')).status).toBe(200)
    expect(await entries('inventory_return_difference', body.vendorCredit.id)).toEqual([])
    expect(await movements()).toHaveLength(1)
    await consistent()
  })
})

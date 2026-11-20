import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item, ItemSummary } from '@/features/items/contract'
import type { Account } from '@/features/ledger/contract'
import type { ItemMovements, StockSummary, Valuation } from './contract'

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
const newItem = async (name: string, over: Record<string, unknown> = {}) => (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name, sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id, ...over })).body.item
const buy = (item: Item, quantity: number, unitPrice: number, date: string) => send('/api/bills', 'POST', { contactId: vendor.id, date, status: 'posted', lines: [{ itemId: item.id, accountId: named('1-10500').id, description: item.name, quantity, unitPrice }] })
const sell = (item: Item, quantity: number, date: string) => send('/api/invoices', 'POST', { contactId: customer.id, date, status: 'posted', lines: [{ itemId: item.id, accountId: named('4-10000').id, description: item.name, quantity, unitPrice: 50_000 }] })

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju' })).body.contact
  kopi = await newItem('Kopi', { reorderPoint: 7_000 })
  teh = await newItem('Teh')
  await buy(kopi, 10_000, 30_000, '2026-02-05')
  await sell(kopi, 4_000, '2026-02-12')
  await buy(teh, 2_500, 40_000, '2026-02-20')
})

describe('valuation', () => {
  it('values each item at its last balance up to the date and equals the ledger', async () => {
    const { body } = await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-28')
    expect(body.groups).toHaveLength(1)
    expect(body.groups[0]).toMatchObject({ account_id: named('1-10500').id, value: 280_000, ledger: 280_000 })
    expect(body.groups[0]!.items).toEqual([
      { item_id: kopi.id, code: null, name: 'Kopi', unit_name: null, quantity: 6_000, average: 30_000, value: 180_000 },
      { item_id: teh.id, code: null, name: 'Teh', unit_name: null, quantity: 2_500, average: 40_000, value: 100_000 },
    ])
    expect(body).toMatchObject({ value: 280_000, ledger: 280_000, sources: [] })
  })

  it('reads the state of an earlier date, leaving out items that had nothing yet', async () => {
    const { body } = await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-10')
    expect(body.groups[0]!.items.map((i) => [i.name, i.quantity, i.value])).toEqual([['Kopi', 10_000, 300_000]])
    expect(body.groups[0]).toMatchObject({ value: 300_000, ledger: 300_000 })
    expect((await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-01')).body.groups).toEqual([])
  })

  it('lists items with nothing on hand only when asked', async () => {
    await sell(kopi, 6_000, '2026-02-25')
    expect((await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-28')).body.groups[0]!.items.map((i) => i.name)).toEqual(['Teh'])
    expect((await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-28&zero=1')).body.groups[0]!.items.map((i) => i.name)).toEqual(['Kopi', 'Teh'])
  })

  it('shows a difference from the ledger with what caused it: entries on the account that moved no stock', async () => {
    // Entries from before F7 are put straight into the table: posting refuses them today.
    await inDb((sql) => {
      const equity = accounts.find((a) => a.type === 'equity' && !a.system_key)!.id
      sql.exec(`INSERT INTO ledger_entries (source_type, source_id, line_no, date, account_id, debit, credit, fx_debit, fx_credit, currency_code, exchange_rate, memo, posted_at) VALUES
        ('journal', 77, 1, '2026-02-15', ?, 25000, 0, 25000, 0, 'IDR', '1', 'Persediaan lama', '2026-02-15'), ('journal', 77, 2, '2026-02-15', ?, 0, 25000, 0, 25000, 'IDR', '1', '', '2026-02-15')`, named('1-10500').id, equity)
    })
    const { body } = await send<Valuation>('/api/inventory/reports/valuation?date=2026-02-28')
    expect(body).toMatchObject({ value: 280_000, ledger: 305_000 })
    expect(body.sources).toEqual([{ account_id: named('1-10500').id, source_type: 'journal', source_id: 77, number: null, date: '2026-02-15', amount: 25_000, memo: 'Persediaan lama' }])
  })
})

describe('stock summary', () => {
  it('gives the balance before, what came in and went out, and the balance after, per item', async () => {
    const { body } = await send<StockSummary>('/api/inventory/reports/summary?from=2026-02-10&to=2026-02-28')
    expect(body.rows).toEqual([
      { item_id: kopi.id, code: null, name: 'Kopi', unit_name: null, opening_qty: 10_000, opening_value: 300_000, in_qty: 0, in_value: 0, out_qty: 4_000, out_value: 120_000, closing_qty: 6_000, closing_value: 180_000 },
      { item_id: teh.id, code: null, name: 'Teh', unit_name: null, opening_qty: 0, opening_value: 0, in_qty: 2_500, in_value: 100_000, out_qty: 0, out_value: 0, closing_qty: 2_500, closing_value: 100_000 },
    ])
  })

  it('leaves out items with nothing in the period, and validates the period', async () => {
    expect((await send<StockSummary>('/api/inventory/reports/summary?from=2026-01-01&to=2026-01-31')).body.rows).toEqual([])
    expect((await send('/api/inventory/reports/summary?from=2026-03-01&to=2026-02-01')).status).toBe(400)
    expect((await send('/api/inventory/reports/summary')).status).toBe(400)
  })
})

describe('item movements', () => {
  it('lists movements oldest first with the document number and the balance after each', async () => {
    const { body } = await send<ItemMovements>(`/api/inventory/reports/movements?item=${kopi.id}&from=2026-02-01&to=2026-02-28`)
    expect(body.item).toMatchObject({ id: kopi.id, name: 'Kopi' })
    expect(body).toMatchObject({ opening_qty: 0, opening_value: 0, truncated: false })
    expect(body.rows.map((r) => [r.date, r.source_type, r.number, r.direction, r.quantity, r.total_cost, r.qty_after, r.value_after])).toEqual([
      ['2026-02-05', 'bill', 'TG-00001', 'in', 10_000, 300_000, 10_000, 300_000],
      ['2026-02-12', 'invoice', 'INV-00001', 'out', 4_000, 120_000, 6_000, 180_000],
    ])
  })

  it('starts from the balance before the period, and keeps the newest rows when there are too many', async () => {
    const later = (await send<ItemMovements>(`/api/inventory/reports/movements?item=${kopi.id}&from=2026-02-10`)).body
    expect(later).toMatchObject({ opening_qty: 10_000, opening_value: 300_000 })
    expect(later.rows).toHaveLength(1)
    const limited = (await send<ItemMovements>(`/api/inventory/reports/movements?item=${kopi.id}&limit=1`)).body
    expect(limited).toMatchObject({ truncated: true })
    expect(limited.rows.map((r) => r.source_type)).toEqual(['invoice'])
  })

  it('refuses what is not an inventory item or a valid request', async () => {
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    expect((await send(`/api/inventory/reports/movements?item=${service.id}`)).status).toBe(404)
    expect((await send('/api/inventory/reports/movements?item=x')).status).toBe(400)
    expect((await send(`/api/inventory/reports/movements?item=${kopi.id}&from=nope`)).status).toBe(400)
  })
})

describe('the item list', () => {
  it('shows quantity on hand and value for inventory items, and finds those at or below the reorder point', async () => {
    const list = (await send<{ items: ItemSummary[]; total: number }>('/api/items?sort=name')).body
    expect(list.items.map((i) => [i.name, i.on_hand, i.stock_value, i.low_stock])).toEqual([['Kopi', 6_000, 180_000, true], ['Teh', 2_500, 100_000, false]])
    expect((await send<{ items: ItemSummary[] }>('/api/items?stock=low')).body.items.map((i) => i.name)).toEqual(['Kopi'])
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    expect((await send<Item>(`/api/items/${service.id}`)).body).toMatchObject({ on_hand: null, stock_value: null, low_stock: false })
    expect((await send<Item>(`/api/items/${kopi.id}`)).body).toMatchObject({ on_hand: 6_000, stock_value: 180_000, low_stock: true, reorder_point: 7_000 })
  })
})

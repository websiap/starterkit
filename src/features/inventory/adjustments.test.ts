import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item } from '@/features/items/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { Bill } from '@/features/purchases/contract'
import type { Invoice } from '@/features/sales/contract'
import type { Adjustment } from './contract'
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
const adjustmentAccount = () => named('5-10200')

const buy = (item: Item, quantity: number, unitPrice: number, date = '2026-02-10') => send<{ bill: Bill }>('/api/bills', 'POST', { contactId: vendor.id, date, status: 'posted', lines: [{ itemId: item.id, accountId: inventory().id, description: item.name, quantity, unitPrice }] })
const adjust = (lines: unknown[], over: Record<string, unknown> = {}) => send<{ adjustment: Adjustment }>('/api/inventory/adjustments', 'POST', { date: '2026-02-15', kind: 'quantity', reason: 'Stok opname', lines, ...over })
const entries = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=adjustment&id=${id}`)).body.items
const shape = (list: SourceEntry[]) => list.map((e) => [e.account_id, e.debit, e.credit])
const movementsOf = (id: number) => inDb((sql) => sql.exec<{ direction: string; quantity: number; total_cost: number; cost_basis: string; qty_after: number; value_after: number }>(
  "SELECT direction, quantity, total_cost, cost_basis, qty_after, value_after FROM stock_movements WHERE source_type = 'adjustment' AND source_id = ? ORDER BY id", id).toArray())
const consistent = async () => {
  expect(await inDb((sql) => valuations(sql).filter((v) => v.valuation !== v.balance))).toEqual([])
  expect(await inDb((sql) => replayMismatches(sql))).toEqual([])
}
const newItem = async (name: string) => (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name, sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id })).body.item

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju' })).body.contact
  kopi = await newItem('Kopi')
  teh = await newItem('Teh')
  await buy(kopi, 10_000, 30_000)
})

describe('stock adjustments', () => {
  it('take goods out at the average cost and post the loss against the adjustment account', async () => {
    const { status, body } = await adjust([{ itemId: kopi.id, quantityChange: -2_000 }])
    expect(status).toBe(201)
    expect(body.adjustment).toMatchObject({ number: 'PS-00001', kind: 'quantity', account_id: adjustmentAccount().id, lines: [{ item_id: kopi.id, quantity_change: -2_000, value_change: null, value_moved: -60_000 }] })
    expect(await movementsOf(body.adjustment.id)).toEqual([{ direction: 'out', quantity: 2_000, total_cost: 60_000, cost_basis: 'average', qty_after: 8_000, value_after: 240_000 }])
    expect(shape(await entries(body.adjustment.id))).toEqual([[inventory().id, 0, 60_000], [adjustmentAccount().id, 60_000, 0]])
    await consistent()
  })

  it('bring goods in at the average cost, or at the value the line gives', async () => {
    const found = (await adjust([{ itemId: kopi.id, quantityChange: 2_000 }])).body.adjustment
    expect(await movementsOf(found.id)).toMatchObject([{ direction: 'in', total_cost: 60_000, cost_basis: 'average', qty_after: 12_000, value_after: 360_000 }])
    expect(shape(await entries(found.id))).toEqual([[inventory().id, 60_000, 0], [adjustmentAccount().id, 0, 60_000]])
    const priced = (await adjust([{ itemId: kopi.id, quantityChange: 3_000, valueChange: 150_000 }])).body.adjustment
    expect(await movementsOf(priced.id)).toMatchObject([{ direction: 'in', total_cost: 150_000, cost_basis: 'given', qty_after: 15_000, value_after: 510_000 }])
    await consistent()
  })

  it('change only the value when they are value adjustments, and refuse it where there is no stock or the value would go below zero', async () => {
    const up = (await adjust([{ itemId: kopi.id, quantityChange: 0, valueChange: 50_000 }], { kind: 'value', reason: 'Ongkos kirim' })).body.adjustment
    expect(await movementsOf(up.id)).toMatchObject([{ direction: 'in', quantity: 0, total_cost: 50_000, qty_after: 10_000, value_after: 350_000 }])
    expect(shape(await entries(up.id))).toEqual([[inventory().id, 50_000, 0], [adjustmentAccount().id, 0, 50_000]])
    const down = (await adjust([{ itemId: kopi.id, quantityChange: 0, valueChange: -20_000 }], { kind: 'value' })).body.adjustment
    expect(await movementsOf(down.id)).toMatchObject([{ direction: 'out', quantity: 0, total_cost: 20_000, value_after: 330_000 }])
    expect(await adjust([{ itemId: kopi.id, quantityChange: 0, valueChange: -400_000 }], { kind: 'value' })).toMatchObject({ status: 409 })
    expect(await adjust([{ itemId: teh.id, quantityChange: 0, valueChange: 10_000 }], { kind: 'value' })).toMatchObject({ status: 409 })
    await consistent()
  })

  it('refuse more than is on hand with nothing written, and items that are not inventory items', async () => {
    const before = await inDb((sql) => ({ movements: sql.exec('SELECT * FROM stock_movements').toArray(), adjustments: sql.exec('SELECT * FROM inventory_adjustments').toArray() }))
    const refused = await adjust([{ itemId: kopi.id, quantityChange: -10_001 }])
    expect(refused).toMatchObject({ status: 409, body: { field: 'lines' } })
    expect(refused.body.error).toContain('Kopi')
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    expect(await adjust([{ itemId: service.id, quantityChange: 1_000 }])).toMatchObject({ status: 400, body: { field: 'lines.0.itemId' } })
    expect(await adjust([{ itemId: kopi.id, quantityChange: 0 }])).toMatchObject({ status: 400, body: { field: 'lines.0.quantityChange' } })
    expect(await adjust([{ itemId: kopi.id, quantityChange: -1_000, valueChange: 5 }])).toMatchObject({ status: 400 })
    expect(await adjust([{ itemId: kopi.id, quantityChange: 1_000 }], { date: '2026-01-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await inDb((sql) => ({ movements: sql.exec('SELECT * FROM stock_movements').toArray(), adjustments: sql.exec('SELECT * FROM inventory_adjustments').toArray() }))).toEqual(before)
  })

  it('give a decrease a new cost, and post its journal again, when a purchase is entered before it (AC-F7-02)', async () => {
    const lost = (await adjust([{ itemId: kopi.id, quantityChange: -2_000 }], { date: '2026-02-15' })).body.adjustment
    expect(shape(await entries(lost.id))).toEqual([[inventory().id, 0, 60_000], [adjustmentAccount().id, 60_000, 0]])
    await buy(kopi, 10_000, 50_000, '2026-02-12')
    // Average on the 15th: (300,000 + 500,000) / 20,000 = 40 per unit.
    expect(shape(await entries(lost.id))).toEqual([[inventory().id, 0, 80_000], [adjustmentAccount().id, 80_000, 0]])
    expect((await send<Adjustment>(`/api/inventory/adjustments/${lost.id}`)).body.lines[0]).toMatchObject({ value_moved: -80_000 })
    await consistent()
  })

  it('also follow a sale in the same recompute', async () => {
    const lost = (await adjust([{ itemId: kopi.id, quantityChange: -2_000 }], { date: '2026-02-15' })).body.adjustment
    const sale = (await send<{ invoice: Invoice }>('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-16', status: 'posted', lines: [{ itemId: kopi.id, accountId: named('4-10000').id, description: 'Kopi', quantity: 4_000, unitPrice: 50_000 }] })).body.invoice
    await buy(kopi, 10_000, 50_000, '2026-02-12')
    expect(shape(await entries(lost.id))).toEqual([[inventory().id, 0, 80_000], [adjustmentAccount().id, 80_000, 0]])
    const cost = (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=cogs_invoice&id=${sale.id}`)).body.items
    expect(cost.find((e) => e.account_id === named('5-10000').id)).toMatchObject({ debit: 160_000 })
    await consistent()
  })

  it('are edited in place, and deleted with their movements and journal, unless the goods they added are used', async () => {
    const found = (await adjust([{ itemId: kopi.id, quantityChange: 2_000 }])).body.adjustment
    const edited = await send<{ adjustment: Adjustment }>(`/api/inventory/adjustments/${found.id}`, 'PUT', { date: '2026-02-15', kind: 'quantity', reason: 'Koreksi', memo: 'Hitung ulang', lines: [{ itemId: kopi.id, quantityChange: 1_000 }], version: found.version })
    expect(edited.status).toBe(200)
    expect(edited.body.adjustment).toMatchObject({ number: 'PS-00001', reason: 'Koreksi', version: 2 })
    expect(shape(await entries(found.id))).toEqual([[inventory().id, 30_000, 0], [adjustmentAccount().id, 0, 30_000]])
    expect((await send(`/api/inventory/adjustments/${found.id}`, 'PUT', { date: '2026-02-15', kind: 'quantity', lines: [{ itemId: kopi.id, quantityChange: 1_000 }], version: 1 })).status).toBe(409)
    // A sale takes goods the adjustment added: it cannot go.
    await send('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-16', status: 'posted', lines: [{ itemId: kopi.id, accountId: named('4-10000').id, description: 'Kopi', quantity: 10_500, unitPrice: 50_000 }] })
    expect(await send(`/api/inventory/adjustments/${found.id}`, 'DELETE')).toMatchObject({ status: 409 })
    const other = (await adjust([{ itemId: teh.id, quantityChange: 0, valueChange: null }], { kind: 'quantity' }))
    expect(other.status).toBe(400)
    const gone = (await adjust([{ itemId: kopi.id, quantityChange: -500 }], { date: '2026-02-11' })).body.adjustment
    expect((await send(`/api/inventory/adjustments/${gone.id}`, 'DELETE')).status).toBe(200)
    expect(await entries(gone.id)).toEqual([])
    expect(await movementsOf(gone.id)).toEqual([])
    await consistent()
  })

  it('use the account chosen on the setting, or the one named, and refuse an account that cannot take them', async () => {
    const chosen = named('6-10000')
    await send('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: chosen.id })
    const first = (await adjust([{ itemId: kopi.id, quantityChange: -1_000 }])).body.adjustment
    expect(first.account_id).toBe(chosen.id)
    const other = accounts.find((a) => a.type === 'expense' && a.children === 0 && a.id !== chosen.id)!
    expect((await adjust([{ itemId: kopi.id, quantityChange: -1_000 }], { accountId: other.id })).body.adjustment.account_id).toBe(other.id)
    expect(await adjust([{ itemId: kopi.id, quantityChange: -1_000 }], { accountId: inventory().id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect(await adjust([{ itemId: kopi.id, quantityChange: -1_000 }], { accountId: accounts.find((a) => a.type === 'cash')!.id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    // An account the adjustments use cannot be deactivated.
    expect(await send(`/api/ledger/accounts/${chosen.id}/active`, 'POST', { active: false, confirm: true })).toMatchObject({ status: 400 })
  })

  it('ask for the account to be chosen when there is none to use', async () => {
    await send(`/api/ledger/accounts/${adjustmentAccount().id}/active`, 'POST', { active: false, confirm: true })
    expect(await adjust([{ itemId: kopi.id, quantityChange: -1_000 }])).toMatchObject({ status: 409, body: { error: expect.stringContaining('Pengelolaan') } })
  })

  it('are listed with the lines counted, and found by number or reason', async () => {
    await adjust([{ itemId: kopi.id, quantityChange: -1_000 }, { itemId: kopi.id, quantityChange: -500 }], { reason: 'Rusak' })
    await adjust([{ itemId: kopi.id, quantityChange: 0, valueChange: 5_000 }], { kind: 'value', reason: 'Ongkos' })
    expect((await send<{ items: { number: string; lines: number; kind: string }[]; total: number }>('/api/inventory/adjustments?q=rusak')).body).toMatchObject({ total: 1, items: [{ number: 'PS-00001', lines: 2, kind: 'quantity' }] })
    expect((await send<{ total: number }>('/api/inventory/adjustments?kind=value')).body.total).toBe(1)
    expect((await send('/api/inventory/adjustments/9999')).status).toBe(404)
  })
})

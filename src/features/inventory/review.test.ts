// Regressions found in the F7 code review.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item } from '@/features/items/contract'
import type { Account } from '@/features/ledger/contract'
import type { Bill } from '@/features/purchases/contract'
import type { Invoice } from '@/features/sales/contract'
import { RECOMPUTE_LIMIT } from './engine'
import { replayMismatches, valuations } from './testing'

let cookie: string
let accounts: Account[]
let vendor: Contact
let customer: Contact
let kopi: Item

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const named = (code: string) => accounts.find((account) => account.code === code)!

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju' })).body.contact
  kopi = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name: 'Kopi', sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id })).body.item
})

const buyLine = (quantity: number) => ({ itemId: kopi.id, accountId: named('1-10500').id, description: 'Kopi', quantity, unitPrice: 30_000 })

describe('the recompute limit', () => {
  it('does not stop an edit that leaves the stock lines as they are, however long the history after it', async () => {
    const bill = (await send<{ bill: Bill }>('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [buyLine(10_000)] })).body.bill
    // A long history after the bill: only the count matters here, so the rows are plain filler.
    await inDb((sql) => sql.exec(`INSERT INTO stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, cost_basis, qty_after, value_after, source_type, source_id)
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) SELECT ?, '2026-06-01', 1000 + i, 'in', 0, 0, 0, 'given', 0, 0, 'filler', i FROM n`, RECOMPUTE_LIMIT + 1, kopi.id))

    const memo = await send<{ bill: Bill }>(`/api/bills/${bill.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', notes: 'Hanya catatan', lines: [buyLine(10_000)], version: bill.version })
    expect(memo.status).toBe(200)

    // A change of the stock itself would replay all of them, and is refused with the count.
    const more = await send(`/api/bills/${bill.id}`, 'PUT', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [buyLine(12_000)], version: memo.body.bill.version })
    expect(more.status).toBe(409)
    expect(more.body.error).toMatch(new RegExp(`batas ${RECOMPUTE_LIMIT}`))
  })
})

describe('"kembalikan ke stok" on documents that have no such column', () => {
  it('is ignored on an invoice: goods sold always leave stock', async () => {
    await send('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [buyLine(10_000)] })
    const sold = await send<{ invoice: Invoice }>('/api/invoices', 'POST', { contactId: customer.id, date: '2026-02-12', status: 'posted',
      lines: [{ itemId: kopi.id, accountId: named('4-10000').id, description: 'Kopi', quantity: 4_000, unitPrice: 50_000, restock: false }] })
    expect(sold.status).toBe(201)
    const out = await inDb((sql) => sql.exec<{ quantity: number; total_cost: number }>("SELECT quantity, total_cost FROM stock_movements WHERE source_type = 'invoice'").toArray())
    expect(out).toEqual([{ quantity: 4_000, total_cost: 120_000 }])
    expect(await inDb((sql) => valuations(sql).filter((v) => v.valuation !== v.balance))).toEqual([])
    expect(await inDb((sql) => replayMismatches(sql))).toEqual([])
  })

  it('is ignored on a bill: bought goods always enter stock', async () => {
    const bill = await send<{ bill: Bill }>('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines: [{ ...buyLine(10_000), restock: false }] })
    expect(bill.status).toBe(201)
    expect(await inDb((sql) => sql.exec("SELECT quantity FROM stock_movements WHERE source_type = 'bill'").toArray())).toEqual([{ quantity: 10_000 }])
    expect(await inDb((sql) => valuations(sql).filter((v) => v.valuation !== v.balance))).toEqual([])
  })
})

describe('the chosen adjustment account', () => {
  it('cannot be deactivated or change type while it is the setting, though no adjustment uses it yet', async () => {
    const chosen = named('6-10000')
    await send('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: chosen.id })
    expect(await send(`/api/ledger/accounts/${chosen.id}/active`, 'POST', { active: false, confirm: true })).toMatchObject({ status: 400 })
    // Freed from the setting, it can go.
    await send('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: null })
    expect((await send(`/api/ledger/accounts/${chosen.id}/active`, 'POST', { active: false, confirm: true })).status).toBe(200)
  })
})

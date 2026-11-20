import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Item } from '@/features/items/contract'
import type { Account, OpeningBalances } from '@/features/ledger/contract'
import type { OpeningStock } from './contract'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string
let accounts: Account[]

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const named = (code: string) => accounts.find((account) => account.code === code)!
const stock = () => send<OpeningStock>('/api/inventory/opening-stock')
const saveStock = (version: number | null, lines: { itemId: number; quantity: number; value: number }[]) => send<OpeningStock>('/api/inventory/opening-stock', 'PUT', { version, lines })
const item = async (name: string, over: Record<string, unknown> = {}) => (await send<{ item: Item }>('/api/items', 'POST', { kind: 'inventory', name, sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id, ...over })).body.item
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(db(), (_, state) => test(state.storage.sql))
const entries = () => inDb((sql) => sql.exec<{ account_id: number; debit: number; credit: number; item_id: number | null; quantity: number | null }>(
  "SELECT account_id, debit, credit, item_id, quantity FROM ledger_entries WHERE source_type = 'opening' ORDER BY line_no").toArray())
const movements = () => inDb((sql) => sql.exec<{ item_id: number; date: string; quantity: number; unit_cost: number; total_cost: number; qty_after: number; value_after: number; cost_basis: string; direction: string }>(
  'SELECT item_id, date, quantity, unit_cost, total_cost, qty_after, value_after, cost_basis, direction FROM stock_movements ORDER BY id').toArray())
const balanceOf = async (account: Account) => (await send<Account>(`/api/ledger/accounts/${account.id}`)).body.balance

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-02-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
})

describe('opening stock', () => {
  it('starts empty, dated on the books start', async () => {
    expect((await stock()).body).toMatchObject({ date: '2026-02-01', version: null, lines: [] })
  })

  it('is saved per item as a given movement, and the opening journal posts its value to the inventory account', async () => {
    const kopi = await item('Kopi')
    const teh = await item('Teh')
    const saved = await saveStock(null, [{ itemId: kopi.id, quantity: 10_000, value: 300_000 }, { itemId: teh.id, quantity: 2_500, value: 100_001 }])
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ version: 1, lines: [{ itemId: kopi.id, name: 'Kopi', quantity: 10_000, value: 300_000 }, { itemId: teh.id, name: 'Teh', quantity: 2_500, value: 100_001 }] })
    expect(await movements()).toEqual([
      { item_id: kopi.id, date: '2026-02-01', direction: 'in', quantity: 10_000, unit_cost: 30_000, total_cost: 300_000, qty_after: 10_000, value_after: 300_000, cost_basis: 'given' },
      { item_id: teh.id, date: '2026-02-01', direction: 'in', quantity: 2_500, unit_cost: 40_000, total_cost: 100_001, qty_after: 2_500, value_after: 100_001, cost_basis: 'given' },
    ])
    expect(await entries()).toEqual([
      { account_id: named('1-10500').id, debit: 300_000, credit: 0, item_id: kopi.id, quantity: 10_000 },
      { account_id: named('1-10500').id, debit: 100_001, credit: 0, item_id: teh.id, quantity: 2_500 },
      { account_id: accounts.find((a) => a.system_key === 'opening_equity')!.id, debit: 0, credit: 400_001, item_id: null, quantity: null },
    ])
    expect(await balanceOf(named('1-10500'))).toBe(400_001)
    expect((await send<Item>(`/api/items/${kopi.id}`)).body).toMatchObject({ has_movements: true, used: 2 })
  })

  it('is replaced as a whole: changed, removed items, and then nothing removes the journal', async () => {
    const kopi = await item('Kopi')
    const teh = await item('Teh')
    const first = (await saveStock(null, [{ itemId: kopi.id, quantity: 10_000, value: 300_000 }, { itemId: teh.id, quantity: 1_000, value: 20_000 }])).body
    const second = await saveStock(first.version, [{ itemId: kopi.id, quantity: 8_000, value: 200_000 }])
    expect(second.body.lines).toHaveLength(1)
    expect(await balanceOf(named('1-10500'))).toBe(200_000)
    expect((await movements()).map((m) => [m.item_id, m.qty_after, m.value_after])).toEqual([[kopi.id, 8_000, 200_000]])
    expect((await send(`/api/items/${teh.id}`, 'DELETE')).status).toBe(200)
    const gone = await saveStock(second.body.version, [])
    expect(gone.body).toMatchObject({ version: null, lines: [] })
    expect(await entries()).toEqual([])
    expect(await balanceOf(named('1-10500'))).toBe(0)
  })

  it('is kept when the screen saves its plain balances, and the balancing line counts both', async () => {
    const kopi = await item('Kopi')
    const cash = accounts.find((a) => a.type === 'cash' && a.children === 0)!
    const saved = (await saveStock(null, [{ itemId: kopi.id, quantity: 10_000, value: 300_000 }])).body
    const opening = await send<OpeningBalances>('/api/ledger/opening-balances')
    expect(opening.body).toMatchObject({ version: saved.version, lines: [] })
    const plain = await send<OpeningBalances>('/api/ledger/opening-balances', 'PUT', { version: saved.version, lines: [{ accountId: cash.id, debit: 500_000, credit: 0 }] })
    expect(plain.status).toBe(200)
    expect(plain.body.lines).toEqual([{ accountId: cash.id, contactId: null, debit: 500_000, credit: 0 }])
    expect(await balanceOf(named('1-10500'))).toBe(300_000)
    expect(await entries()).toEqual(expect.arrayContaining([{ account_id: named('1-10500').id, debit: 300_000, credit: 0, item_id: kopi.id, quantity: 10_000 }]))
    const totals = await inDb((sql) => sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one())
    expect(totals.debit).toBe(totals.credit)
    expect((await stock()).body.lines[0]).toMatchObject({ itemId: kopi.id, value: 300_000 })
    // Clearing the plain balances leaves the journal alive for the stock.
    const cleared = await send<OpeningBalances>('/api/ledger/opening-balances', 'PUT', { version: plain.body.version, lines: [] })
    expect(cleared.status).toBe(200)
    expect(await balanceOf(named('1-10500'))).toBe(300_000)
  })

  it('has no plain row on an inventory account on the opening balances screen', async () => {
    const saved = await send<OpeningBalances & { error?: string; field?: string }>('/api/ledger/opening-balances', 'PUT', { version: null, lines: [{ accountId: named('1-10500').id, debit: 1000, credit: 0 }] })
    expect(saved).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
  })

  it('refuses a stale version, a locked start date, and lines that are not inventory items or repeat', async () => {
    const kopi = await item('Kopi')
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    const saved = (await saveStock(null, [{ itemId: kopi.id, quantity: 1_000, value: 10_000 }])).body
    expect((await saveStock(null, [])).status).toBe(409)
    expect((await saveStock(saved.version, [{ itemId: service.id, quantity: 1_000, value: 10_000 }])).body).toMatchObject({ field: 'lines.0.itemId' })
    expect((await saveStock(saved.version, [{ itemId: 999_999, quantity: 1_000, value: 10_000 }])).body).toMatchObject({ field: 'lines.0.itemId' })
    expect((await saveStock(saved.version, [{ itemId: kopi.id, quantity: 1_000, value: 1 }, { itemId: kopi.id, quantity: 1_000, value: 2 }])).body).toMatchObject({ field: 'lines.1.itemId' })
    expect((await saveStock(saved.version, [{ itemId: kopi.id, quantity: 0, value: 1 }])).body).toMatchObject({ field: 'lines.0.quantity' })
    expect((await saveStock(saved.version, [{ itemId: kopi.id, quantity: 1_000, value: -1 }])).body).toMatchObject({ field: 'lines.0.value' })
    expect((await send('/api/inventory/opening-stock', 'PUT', { version: saved.version, lines: 'x' })).status).toBe(400)
    // Nothing changed through all of that.
    expect((await stock()).body.lines).toHaveLength(1)
    const lock = await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-01', reason: '' })
    expect(lock.status).toBe(200)
    expect(await saveStock(saved.version, [])).toMatchObject({ status: 400, body: { field: 'date' } })
    expect((await stock()).body.lines).toHaveLength(1)
  })

  it('refuses an inactive item unless it already has opening stock', async () => {
    const kopi = await item('Kopi')
    const teh = await item('Teh')
    await send(`/api/items/${teh.id}/active`, 'POST', { active: false })
    expect((await saveStock(null, [{ itemId: teh.id, quantity: 1_000, value: 1 }])).body).toMatchObject({ field: 'lines.0.itemId' })
    const saved = (await saveStock(null, [{ itemId: kopi.id, quantity: 1_000, value: 1 }])).body
    await send(`/api/items/${kopi.id}/active`, 'POST', { active: false })
    expect((await saveStock(saved.version, [{ itemId: kopi.id, quantity: 2_000, value: 2 }])).status).toBe(200)
  })

  it('lets nobody but a signed-in account save it', async () => {
    expect((await call('/api/inventory/opening-stock', { method: 'PUT', body: { version: null, lines: [] } })).status).toBe(401)
  })
})

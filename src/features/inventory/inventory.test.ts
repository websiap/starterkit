import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Item } from '@/features/items/contract'
import type { Account, Journal } from '@/features/ledger/contract'
import { LedgerError, postEntries } from '@/features/ledger/posting'
import type { InventoryAccounts } from './contract'
import { adjustmentAccount } from './server'

let cookie: string
let accounts: Account[]

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const named = (code: string) => accounts.find((account) => account.code === code)!
const refusal = (run: () => unknown) => { try { run() } catch (error) { if (error instanceof LedgerError) return error; throw error } throw new Error('expected a LedgerError') }

const stockItem = (over: Record<string, unknown> = {}) => ({ kind: 'inventory', name: 'Kopi Arabika', sellable: true, purchasable: true, sellPrice: 50_000, sellAccountId: named('4-10000').id, costPrice: 30_000, ...over })
const createItem = (over: Record<string, unknown> = {}) => send<{ item: Item }>('/api/items', 'POST', stockItem(over))
/** Gives an item a stock movement, the way the engine will (S3 onward). */
const addMovement = (itemId: number) => inDb((sql) => sql.exec(`INSERT INTO stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, given_cost, cost_basis, qty_after, value_after, source_type, source_id)
  VALUES (?, '2026-02-01', 1, 'in', 10000, 30000, 300000, 300000, 'given', 10000, 300000, 'bill', 1)`, itemId))

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
})

describe('inventory accounts setting', () => {
  it('starts unchosen, with "Penyesuaian Persediaan" as the fallback, and is chosen by an admin', async () => {
    expect(await send<InventoryAccounts>('/api/admin/inventory/accounts')).toMatchObject({ status: 200, body: { adjustmentAccountId: null, adjustmentFallbackId: named('5-10200').id } })
    await inDb((sql) => expect(adjustmentAccount(sql)).toBe(named('5-10200').id))
    const chosen = named('6-10000')
    expect((await send<InventoryAccounts>('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: chosen.id })).body.adjustmentAccountId).toBe(chosen.id)
    await inDb((sql) => expect(adjustmentAccount(sql)).toBe(chosen.id))
    expect((await send<InventoryAccounts>('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: null })).body.adjustmentAccountId).toBeNull()
    const member = await accountSession(cookie, 'staf')
    expect((await send('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: chosen.id }, member)).status).toBe(403)
    expect((await send('/api/admin/inventory/accounts', 'GET', undefined, member)).status).toBe(403)
  })

  it('refuses accounts of the wrong kind, headers, inactive ones, and ones that do not exist', async () => {
    const put = (adjustmentAccountId: unknown) => send('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId })
    expect(await put(named('1-10500').id)).toMatchObject({ status: 400, body: { field: 'adjustmentAccountId' } })
    expect(await put(999_999)).toMatchObject({ status: 404 })
    expect(await put('x')).toMatchObject({ status: 400 })
    expect(await put(undefined)).toMatchObject({ status: 400 })
    await send(`/api/ledger/accounts/${named('6-10000').id}/active`, 'POST', { active: false, confirm: true })
    expect(await put(named('6-10000').id)).toMatchObject({ status: 400 })
  })
})

describe('inventory items', () => {
  it('take the system inventory and cost accounts when the form names none, and cost their purchases to the inventory account', async () => {
    const { status, body } = await createItem({ reorderPoint: 5_500 })
    expect(status).toBe(201)
    expect(body.item).toMatchObject({ kind: 'inventory', inventory_account_id: named('1-10500').id, cogs_account_id: named('5-10000').id, cost_account_id: named('1-10500').id, reorder_point: 5_500, has_movements: false })
  })

  it('keep no inventory fields when they are not inventory items', async () => {
    const { body } = await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id, inventoryAccountId: named('1-10500').id, reorderPoint: 9 })
    expect(body.item).toMatchObject({ kind: 'service', inventory_account_id: null, cogs_account_id: null, reorder_point: 0 })
  })

  it('need an inventory account of type Persediaan and a cost account of type Harga Pokok Penjualan', async () => {
    expect(await createItem({ inventoryAccountId: named('1-10100')?.id ?? accounts.find((a) => a.type === 'cash')!.id })).toMatchObject({ status: 400, body: { field: 'inventoryAccountId' } })
    expect(await createItem({ cogsAccountId: accounts.find((a) => a.type === 'expense' && a.children === 0)!.id })).toMatchObject({ status: 400, body: { field: 'cogsAccountId' } })
    expect(await createItem({ inventoryAccountId: 999_999 })).toMatchObject({ status: 400, body: { field: 'inventoryAccountId' } })
    expect(await createItem({ reorderPoint: -1 })).toMatchObject({ status: 400, body: { field: 'reorderPoint' } })
    expect(await createItem({ reorderPoint: 1.5 })).toMatchObject({ status: 400, body: { field: 'reorderPoint' } })
  })

  it('may take another inventory account, and the account is locked once the item has movements', async () => {
    const other = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-10900', name: 'Persediaan Cadangan', type: 'inventory', parentId: null, description: '' })).body.account
    const item = (await createItem({ inventoryAccountId: other.id })).body.item
    expect(item).toMatchObject({ inventory_account_id: other.id, cost_account_id: other.id })
    const form = (over: Record<string, unknown>) => ({ ...stockItem(), inventoryAccountId: other.id, version: item.version, ...over })
    expect((await send<{ item: Item }>(`/api/items/${item.id}`, 'PUT', form({ inventoryAccountId: named('1-10500').id }))).body.item).toMatchObject({ inventory_account_id: named('1-10500').id })
    await addMovement(item.id)
    const moved = (await send<Item>(`/api/items/${item.id}`)).body
    expect(moved.has_movements).toBe(true)
    expect(await send(`/api/items/${item.id}`, 'PUT', form({ inventoryAccountId: other.id, version: moved.version }))).toMatchObject({ status: 400, body: { field: 'inventoryAccountId' } })
    expect((await send<{ item: Item }>(`/api/items/${item.id}`, 'PUT', form({ inventoryAccountId: named('1-10500').id, version: moved.version, reorderPoint: 2_000 }))).body.item.reorder_point).toBe(2_000)
  })

  it('cannot change kind or be deleted once they have movements, and a used service cannot become one', async () => {
    const item = (await createItem()).body.item
    await addMovement(item.id)
    const moved = (await send<Item>(`/api/items/${item.id}`)).body
    expect(moved.used).toBe(1)
    const plain = { name: 'Kopi Arabika', sellable: true, purchasable: false, sellAccountId: named('4-10000').id, version: moved.version }
    expect((await send(`/api/items/${item.id}`, 'PUT', { ...plain, kind: 'service' })).status).toBe(400)
    expect((await send(`/api/items/${item.id}`, 'DELETE')).status).toBe(400)

    const unused = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Belum dipakai', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    expect((await send<{ item: Item }>(`/api/items/${unused.id}`, 'PUT', { ...plain, name: 'Belum dipakai', kind: 'inventory', version: unused.version })).body.item.kind).toBe('inventory')

    const used = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Sudah dipakai', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    await inDb((sql) => postEntries(sql, { type: 'journal', id: 1, date: '2026-02-10', currency: 'IDR', rate: '1' }, [
      { accountId: accounts.find((a) => a.type === 'cash')!.id, debit: 1000, credit: 0 }, { accountId: named('4-10000').id, debit: 0, credit: 1000, itemId: used.id },
    ]))
    expect(await send(`/api/items/${used.id}`, 'PUT', { ...plain, name: 'Sudah dipakai', kind: 'inventory', version: used.version })).toMatchObject({ status: 400, body: { field: 'kind' } })
  })

  it('can be pasted in with the inventory kind, and take the system accounts', async () => {
    const records = [{ code: '', name: 'Gula', kind: 'Persediaan', category: '', unit: '', sellPrice: '15000', sellAccount: '', costPrice: '12000', costAccount: '', tax: '' }]
    expect((await send('/api/items/import/commit', 'POST', { records })).status).toBe(200)
    const gula = (await send<{ items: { id: number; name: string }[] }>('/api/items?q=Gula')).body.items[0]!
    expect((await send<Item>(`/api/items/${gula.id}`)).body).toMatchObject({ kind: 'inventory', inventory_account_id: named('1-10500').id, cogs_account_id: named('5-10000').id })
  })
})

describe('accounts that items with movements use', () => {
  it('cannot be deactivated or change type, but an account of an item without movements can', async () => {
    const item = (await createItem()).body.item
    const inventory = named('1-10500')
    const plainCogs = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '5-19000', name: 'HPP Lain', type: 'cost-of-goods-sold', parentId: null, description: '' })).body.account
    await addMovement(item.id)
    const update = (account: Account, type: string) => send(`/api/ledger/accounts/${account.id}`, 'PUT', { code: account.code, name: account.name, type, parentId: account.parent_id, description: '', version: account.version })
    expect(await send(`/api/ledger/accounts/${named('5-10000').id}/active`, 'POST', { active: false, confirm: true })).toMatchObject({ status: 400 })
    expect(await send(`/api/ledger/accounts/${inventory.id}/active`, 'POST', { active: false, confirm: true })).toMatchObject({ status: 400 })
    const cogs = named('5-10000')
    expect(await update(cogs, 'expense')).toMatchObject({ status: 400 })
    expect((await send(`/api/ledger/accounts/${plainCogs.id}/active`, 'POST', { active: false, confirm: true })).status).toBe(200)
    expect((await update({ ...plainCogs, version: plainCogs.version + 1 }, 'expense')).status).toBe(200)
  })
})

describe('only stock posts to an inventory account (AC-F7-07)', () => {
  const inventory = () => named('1-10500')
  const journal = (lines: { accountId: number; debit: number; credit: number }[], status = 'posted', version?: number) => ({ number: '', date: '2026-02-10', reference: '', memo: '', status, lines: lines.map((line) => ({ ...line, memo: '' })), ...(version ? { version } : {}) })
  const cash = () => accounts.find((a) => a.type === 'cash' && a.children === 0)!

  it('refuses a journal line on one, as a draft or posted', async () => {
    const lines = [{ accountId: inventory().id, debit: 1000, credit: 0 }, { accountId: cash().id, debit: 0, credit: 1000 }]
    expect(await send('/api/ledger/journals', 'POST', journal(lines))).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
    expect(await send('/api/ledger/journals', 'POST', journal(lines, 'draft'))).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
  })

  it('keeps a journal from before that already has a line on one editable, but takes no new such line', async () => {
    const ok = [{ accountId: named('6-10000').id, debit: 1000, credit: 0 }, { accountId: cash().id, debit: 0, credit: 1000 }]
    const created = (await send<{ journal: Journal }>('/api/ledger/journals', 'POST', journal(ok))).body.journal
    await inDb((sql) => {
      sql.exec('UPDATE journal_lines SET account_id = ? WHERE journal_id = ? AND line_no = 1', inventory().id, created.id)
      sql.exec("UPDATE ledger_entries SET account_id = ? WHERE source_type = 'journal' AND source_id = ? AND line_no = 1", inventory().id, created.id)
    })
    const old = [{ accountId: inventory().id, debit: 1500, credit: 0 }, { accountId: cash().id, debit: 0, credit: 1500 }]
    expect((await send('/api/ledger/journals/' + created.id, 'PUT', journal(old, 'posted', created.version))).status).toBe(200)
    const more = [...old, { accountId: inventory().id, debit: 10, credit: 0 }, { accountId: cash().id, debit: 0, credit: 10 }]
    expect((await send('/api/ledger/journals/' + created.id, 'PUT', journal(more, 'posted', created.version + 1))).status).toBe(200)
    const other = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-10900', name: 'Persediaan Cadangan', type: 'inventory', parentId: null, description: '' })).body.account
    expect(await send('/api/ledger/journals/' + created.id, 'PUT', journal([...old, { accountId: other.id, debit: 5, credit: 0 }, { accountId: cash().id, debit: 0, credit: 5 }], 'posted', created.version + 2))).toMatchObject({ status: 400 })
  })

  it('refuses a posting entry on one unless it is for the inventory item that account belongs to', async () => {
    const item = (await createItem()).body.item
    const service = (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Jasa', sellable: true, purchasable: false, sellAccountId: named('4-10000').id })).body.item
    const post = (itemId: number | null, id: number) => inDb((sql) => postEntries(sql, { type: 'journal', id, date: '2026-02-10', currency: 'IDR', rate: '1' }, [
      { accountId: inventory().id, debit: 1000, credit: 0, itemId }, { accountId: cash().id, debit: 0, credit: 1000 },
    ]))
    await expect(post(null, 11)).rejects.toThrow('Akun persediaan hanya dipakai oleh stok')
    await expect(post(service.id, 12)).rejects.toThrow('Akun persediaan hanya dipakai oleh stok')
    await post(item.id, 13)
    const other = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-10900', name: 'Persediaan Cadangan', type: 'inventory', parentId: null, description: '' })).body.account
    const second = (await createItem({ name: 'Teh', inventoryAccountId: other.id })).body.item
    await expect(inDb((sql) => postEntries(sql, { type: 'journal', id: 14, date: '2026-02-10', currency: 'IDR', rate: '1' }, [
      { accountId: inventory().id, debit: 1000, credit: 0, itemId: second.id }, { accountId: cash().id, debit: 0, credit: 1000 },
    ]))).rejects.toThrow()
    expect(refusal(() => { throw new LedgerError('x') }).message).toBe('x')
  })

  it('refuses it on a document line without the item, and a bank counter account', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'CV Pemasok' })).body.contact
    const item = (await createItem()).body.item
    const bill = (lines: unknown[]) => send('/api/bills', 'POST', { contactId: vendor.id, date: '2026-02-10', status: 'posted', lines })
    expect(await bill([{ accountId: inventory().id, description: 'Kopi', quantity: 1000, unitPrice: 30_000 }])).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
    // With the item the line passes the form's check; the bill's entries get the item in S3, until then the posting guard still refuses them.
    expect(await bill([{ accountId: inventory().id, itemId: item.id, description: 'Kopi', quantity: 1000, unitPrice: 30_000 }])).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
    await expect(inDb((sql) => postEntries(sql, { type: 'bill', id: 99, date: '2026-02-10', currency: 'IDR', rate: '1' }, [
      { accountId: inventory().id, debit: 30_000, credit: 0, itemId: item.id, quantity: 1000 }, { accountId: named('2-10100').id, debit: 0, credit: 30_000, contactId: vendor.id },
    ]))).resolves.toBeUndefined()
    const cash = accounts.find((a) => a.type === 'cash' && a.children === 0)!
    expect(await send('/api/expenses', 'POST', { date: '2026-02-12', paymentAccountId: cash.id, lines: [{ accountId: inventory().id, description: 'Kopi', amount: 100_000 }] })).toMatchObject({ status: 400, body: { field: 'lines.0.accountId' } })
    expect(await send('/api/bank-transactions', 'POST', { kind: 'money_out', date: '2026-02-12', accountId: cash.id, amount: 5_000, counterAccountId: inventory().id, description: 'Kopi' })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    const rule = { name: 'Aturan', accountId: null, direction: 'out', match: 'all', conditions: [{ field: 'description', op: 'contains', value: 'kopi' }], counterAccountId: inventory().id, contactId: null, memo: '', autoApply: false, active: true }
    expect(await send('/api/bank-rules', 'POST', rule)).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
  })
})

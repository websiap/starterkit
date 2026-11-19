import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import { postEntries } from '@/features/ledger/posting'
import type { Category, Item, ItemHit, ItemSummary, TaxRate, Unit } from './contract'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string

type Body = { error?: string; field?: string; item?: Item; category?: Category; unit?: Unit; deleted?: boolean }
async function send(path: string, method: string, body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<Body>() }
}
const list = async (query = '') => (await call(`/api/items${query}`, { cookie })).json<{ items: ItemSummary[]; total: number }>()
const accounts = async () => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
const byType = async (type: string) => (await accounts()).find((a) => a.type === type && a.children === 0 && !a.system_key)!
const taxes = async () => (await (await call('/api/tax-rates', { cookie })).json<{ items: TaxRate[] }>()).items

let income: Account, expense: Account, cash: Account
const create = (over: Record<string, unknown> = {}) => send('/api/items', 'POST', {
  kind: 'service', name: 'Konsultasi', sellable: true, purchasable: false, sellPrice: 150_000, sellAccountId: income.id, ...over,
})

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  income = await byType('income'); expense = await byType('expense'); cash = await byType('cash')
})

describe('items', () => {
  it('creates and reads an item, for every signed-in account', async () => {
    cookie = await accountSession(cookie, 'staf')
    const ppn = (await taxes()).find((t) => t.code === 'PPN11')!
    const created = await create({ code: 'JS-01', sellTaxId: ppn.id, sellDescription: 'Per jam', purchasable: true, costPrice: 40_000, costAccountId: expense.id })
    expect(created.status).toBe(201)
    expect(created.body.item).toMatchObject({ kind: 'service', code: 'JS-01', name: 'Konsultasi', sellable: true, purchasable: true, sell_price: 150_000, cost_price: 40_000, sell_tax_name: 'PPN 11%', active: true, used: 0, version: 1 })
    const { id } = created.body.item!
    expect((await (await call(`/api/items/${id}`, { cookie })).json<Item>()).sell_account_name).toContain(income.name)
    expect((await call('/api/items/9999', { cookie })).status).toBe(404)
    await create({ name: 'Kabel', kind: 'non_inventory' })
    expect((await list()).total).toBe(2)
    expect((await list('?kind=service')).items.map((i) => i.name)).toEqual(['Konsultasi'])
    expect((await list('?q=js-01')).items.map((i) => i.name)).toEqual(['Konsultasi'])
  })

  it('clears what an unsold or unbought item does not use', async () => {
    const { body } = await create({ purchasable: true, costPrice: 5_000, costAccountId: expense.id })
    const saved = await send(`/api/items/${body.item!.id}`, 'PUT', { kind: 'service', name: 'Konsultasi', sellable: false, sellPrice: 99, sellDescription: 'x', sellAccountId: income.id, purchasable: true, costPrice: 5_000, costAccountId: expense.id, version: 1 })
    expect(saved.body.item).toMatchObject({ sellable: false, sell_price: 0, sell_account_id: null, sell_description: '', purchasable: true, cost_price: 5_000 })
  })

  it('validates fields and names the field', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: ' ' }, 'name'], [{ kind: 'x' }, 'kind'], [{ code: 'a b' }, 'code'], [{ sellPrice: -1 }, 'sellPrice'], [{ sellPrice: 1.5 }, 'sellPrice'], [{ sellable: 'ya' }, 'sellable'],
      [{ sellAccountId: null }, 'sellAccountId'], [{ sellAccountId: cash.id }, 'sellAccountId'], [{ sellAccountId: 9999 }, 'sellAccountId'],
      [{ purchasable: true, costAccountId: income.id }, 'costAccountId'], [{ sellable: false, purchasable: false }, 'sellable'],
      [{ categoryId: 9999 }, 'categoryId'], [{ unitId: 9999 }, 'unitId'], [{ sellTaxId: 9999 }, 'sellTaxId'], [{ kind: 'inventory' }, 'kind'],
    ]
    for (const [over, field] of cases) expect(await create(over), field).toMatchObject({ status: 400, body: { field } })
    expect((await list()).total).toBe(0)
  })

  it('takes purchase accounts of expense, cost of goods sold, or asset types, and no header or inactive account', async () => {
    const cogs = (await accounts()).find((a) => a.system_key === 'cogs')!
    expect((await create({ name: 'A', sellable: false, purchasable: true, costAccountId: cogs.id })).status).toBe(201)
    expect((await create({ name: 'B', sellable: false, purchasable: true, costAccountId: cash.id })).status).toBe(201)
    const receivable = (await accounts()).find((a) => a.system_key === 'receivable')!
    expect(await create({ name: 'C', sellable: false, purchasable: true, costAccountId: receivable.id })).toMatchObject({ status: 400, body: { field: 'costAccountId' } })
    const header = (await accounts()).find((a) => a.children > 0)
    if (header) expect(await create({ name: 'D', sellAccountId: header.id })).toMatchObject({ status: 400, body: { field: 'sellAccountId' } })
    await send(`/api/ledger/accounts/${income.id}/active`, 'POST', { active: false, confirm: true })
    expect(await create({ name: 'E' })).toMatchObject({ status: 400, body: { field: 'sellAccountId' } })
  })

  it('keeps names and codes unique ignoring case', async () => {
    await create({ code: 'K-1' })
    expect(await create({ name: 'konsultasi', code: 'K-2' })).toMatchObject({ status: 409, body: { field: 'name' } })
    expect(await create({ name: 'Lain', code: 'k-1' })).toMatchObject({ status: 409, body: { field: 'code' } })
    expect((await create({ name: 'Lain', code: '' })).status).toBe(201)
    expect((await create({ name: 'Lain 2', code: '' })).status).toBe(201)
  })

  it('checks that a tax suits the side it is used on', async () => {
    await runInDurableObject(db(), (_, state) => state.storage.sql.exec("UPDATE tax_rates SET kind = 'input' WHERE code = 'PPN12'"))
    const input = (await taxes()).find((t) => t.code === 'PPN12')!
    expect(await create({ sellTaxId: input.id })).toMatchObject({ status: 400, body: { field: 'sellTaxId' } })
    expect((await create({ sellable: false, purchasable: true, costAccountId: expense.id, purchaseTaxId: input.id })).status).toBe(201)
  })

  it('updates with the version, refusing a stale one', async () => {
    const { item } = (await create()).body
    const form = (over: Record<string, unknown> = {}) => ({ kind: 'service', name: 'Konsultasi Baru', sellable: true, purchasable: false, sellPrice: 200_000, sellAccountId: income.id, version: 1, ...over })
    expect((await send(`/api/items/${item!.id}`, 'PUT', form())).body.item).toMatchObject({ name: 'Konsultasi Baru', sell_price: 200_000, version: 2 })
    expect((await send(`/api/items/${item!.id}`, 'PUT', form())).status).toBe(409)
    expect((await send('/api/items/9999', 'PUT', form())).status).toBe(404)
  })

  it('deletes an unused item and only deactivates a used one, whose kind may switch only between service and non-inventory', async () => {
    const unused = (await create({ name: 'Sementara' })).body.item!
    expect((await send(`/api/items/${unused.id}`, 'DELETE')).body.deleted).toBe(true)
    expect((await send(`/api/items/${unused.id}`, 'DELETE')).status).toBe(404)

    const used = (await create()).body.item!
    await runInDurableObject(db(), (_, state) => postEntries(state.storage.sql, { type: 'journal', id: 1, date: '2026-11-10', currency: 'IDR', rate: '1' }, [
      { accountId: cash.id, debit: 1000, credit: 0 }, { accountId: income.id, debit: 0, credit: 1000, itemId: used.id },
    ]))
    expect(await send(`/api/items/${used.id}`, 'DELETE')).toMatchObject({ status: 400 })
    expect((await (await call(`/api/items/${used.id}`, { cookie })).json<Item>()).used).toBe(1)
    const form = (over: Record<string, unknown>) => ({ kind: 'service', name: 'Konsultasi', sellable: true, purchasable: false, sellPrice: 150_000, sellAccountId: income.id, version: 1, ...over })
    expect((await send(`/api/items/${used.id}`, 'PUT', form({ kind: 'non_inventory' }))).body.item?.kind).toBe('non_inventory')
    expect((await send(`/api/items/${used.id}/active`, 'POST', { active: false })).body.item).toMatchObject({ active: false, version: 3 })
    expect((await send(`/api/items/${used.id}/active`, 'POST', { active: true })).body.item?.active).toBe(true)
    expect((await send(`/api/items/${used.id}/active`, 'POST', { active: 'x' })).status).toBe(400)
    expect((await send('/api/items/9999/active', 'POST', { active: true })).status).toBe(404)
  })

  it('searches active items for a purpose, with unsold and inactive ones left out', async () => {
    await create({ name: 'Kopi', sellPrice: 20_000 })
    await create({ name: 'Kopi Bubuk', sellable: false, purchasable: true, costAccountId: expense.id, costPrice: 9_000 })
    const old = (await create({ name: 'Kopi Lama' })).body.item!
    await send(`/api/items/${old.id}/active`, 'POST', { active: false })
    const hits = async (query: string) => (await (await call(`/api/items/search?${query}`, { cookie })).json<{ items: ItemHit[] }>()).items
    expect((await hits('q=kopi')).map((h) => h.label)).toEqual(['Kopi', 'Kopi Bubuk', 'Kopi Lama'])
    expect((await hits('q=kopi&purpose=sell')).map((h) => h.label)).toEqual(['Kopi'])
    expect((await hits('q=kopi&purpose=buy')).map((h) => [h.label, h.cost_price])).toEqual([['Kopi Bubuk', 9_000]])
    expect((await hits('q=%25')).length).toBe(0)
    expect((await hits('q=')).length).toBe(0)
    // A picker that has just opened asks for a purpose with nothing typed: it gets the first few, the palette gets none.
    expect((await hits('q=&purpose=sell')).map((h) => h.label)).toEqual(['Kopi'])
  })
})

describe('categories and units', () => {
  it('manages categories: unique names, rename, deactivate, delete only when unused', async () => {
    const made = await send('/api/item-categories', 'POST', { name: 'Minuman' })
    expect(made.status).toBe(201)
    expect(made.body.category).toMatchObject({ name: 'Minuman', active: true, items: 0 })
    expect(await send('/api/item-categories', 'POST', { name: 'minuman' })).toMatchObject({ status: 409, body: { field: 'name' } })
    expect(await send('/api/item-categories', 'POST', { name: ' ' })).toMatchObject({ status: 400, body: { field: 'name' } })
    const id = made.body.category!.id
    expect((await send(`/api/item-categories/${id}`, 'PUT', { name: 'Minuman Dingin', active: false })).body.category).toMatchObject({ name: 'Minuman Dingin', active: false })
    await create({ categoryId: id })
    expect(await send(`/api/item-categories/${id}`, 'DELETE')).toMatchObject({ status: 400 })
    expect((await (await call('/api/item-categories', { cookie })).json<{ items: Category[] }>()).items[0]).toMatchObject({ items: 1 })
    const other = (await send('/api/item-categories', 'POST', { name: 'Lain' })).body.category!
    expect((await send(`/api/item-categories/${other.id}`, 'DELETE')).body.deleted).toBe(true)
    expect((await send(`/api/item-categories/${other.id}`, 'DELETE')).status).toBe(404)
    expect((await send('/api/item-categories/9999', 'PUT', { name: 'x', active: true })).status).toBe(404)
  })

  it('has the seeded units and manages them the same way', async () => {
    const seeded = (await (await call('/api/units', { cookie })).json<{ items: Unit[] }>()).items.map((u) => u.name)
    expect(seeded).toEqual(['bulan', 'hari', 'jam', 'kg', 'liter', 'meter', 'paket', 'pcs', 'unit'])
    expect(await send('/api/units', 'POST', { name: 'PCS' })).toMatchObject({ status: 409 })
    const box = (await send('/api/units', 'POST', { name: 'dus' })).body.unit!
    expect((await send(`/api/units/${box.id}`, 'PUT', { name: 'karton' })).body.unit?.name).toBe('karton')
    await create({ unitId: box.id })
    expect(await send(`/api/units/${box.id}`, 'DELETE')).toMatchObject({ status: 400 })
    const unused = (await send('/api/units', 'POST', { name: 'rim' })).body.unit!
    expect((await send(`/api/units/${unused.id}`, 'DELETE')).body.deleted).toBe(true)
  })

})

describe('tax rates', () => {
  type TaxBody = { error?: string; field?: string; taxRate?: TaxRate; deleted?: boolean }
  const sendTax = async (path: string, method: string, body?: unknown) => {
    const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
    return { status: response.status, body: await response.json<TaxBody>() }
  }
  const form = (over: Record<string, unknown> = {}) => ({ name: 'PPN 1,1%', code: 'PPN1', rate: 110, kind: 'both', ...over })
  const account = async (root: string) => (await accounts()).find((a) => a.children === 0 && a.active && !a.system_key && ({ liability: ['tax-payable', 'other-current-liability'], asset: ['other-current-asset'] } as Record<string, string[]>)[root]!.includes(a.type))!

  it('lists the seeded tax rates, highest first, with their use', async () => {
    expect((await taxes()).map((t) => [t.name, t.rate, t.kind, t.used, t.is_default])).toEqual([['PPN 12%', 1200, 'both', 0, false], ['PPN 11%', 1100, 'both', 0, false], ['Bebas PPN', 0, 'both', 0, false]])
  })

  it('lets only admins change rates', async () => {
    const admin = cookie
    cookie = await accountSession(admin, 'staf')
    expect((await taxes()).length).toBe(3)
    expect((await sendTax('/api/admin/tax-rates', 'POST', form())).status).toBe(403)
    cookie = admin
    expect((await sendTax('/api/admin/tax-rates', 'POST', form())).status).toBe(201)
  })

  it('creates and updates a rate, clearing the account of the side it does not serve', async () => {
    const liability = await account('liability')
    const asset = await account('asset')
    const made = await sendTax('/api/admin/tax-rates', 'POST', form({ kind: 'output', outputAccountId: liability.id, inputAccountId: asset.id }))
    expect(made.status).toBe(201)
    expect(made.body.taxRate).toMatchObject({ name: 'PPN 1,1%', code: 'PPN1', rate: 110, kind: 'output', output_account_id: liability.id, input_account_id: null, active: true, is_default: false, used: 0 })
    const id = made.body.taxRate!.id
    expect((await sendTax(`/api/admin/tax-rates/${id}`, 'PUT', form({ rate: 250, kind: 'both', outputAccountId: liability.id, inputAccountId: asset.id }))).body.taxRate).toMatchObject({ rate: 250, kind: 'both', input_account_id: asset.id })
    expect((await sendTax('/api/admin/tax-rates/9999', 'PUT', form())).status).toBe(404)
  })

  it('validates fields and accounts of the right root type', async () => {
    const income = await byType('income')
    const liability = await account('liability')
    const asset = await account('asset')
    const cases: [Record<string, unknown>, string][] = [
      [{ name: ' ' }, 'name'], [{ code: 'a b' }, 'code'], [{ rate: 10_001 }, 'rate'], [{ rate: -1 }, 'rate'], [{ rate: 1.5 }, 'rate'], [{ kind: 'x' }, 'kind'],
      [{ outputAccountId: income.id }, 'outputAccountId'], [{ outputAccountId: asset.id }, 'outputAccountId'], [{ inputAccountId: liability.id }, 'inputAccountId'], [{ outputAccountId: 9999 }, 'outputAccountId'],
    ]
    for (const [over, field] of cases) expect(await sendTax('/api/admin/tax-rates', 'POST', form(over)), field).toMatchObject({ status: expect.any(Number), body: { field } })
    expect((await taxes()).length).toBe(3)
  })

  it('keeps names and codes unique ignoring case', async () => {
    expect(await sendTax('/api/admin/tax-rates', 'POST', form({ name: 'ppn 11%' }))).toMatchObject({ status: 409, body: { field: 'name' } })
    expect(await sendTax('/api/admin/tax-rates', 'POST', form({ code: 'ppn11' }))).toMatchObject({ status: 409, body: { field: 'code' } })
  })

  it('has at most one default, which must be active and goes when the rate is deactivated', async () => {
    const [p12, p11] = await taxes()
    expect((await sendTax(`/api/admin/tax-rates/${p11!.id}`, 'PUT', form({ name: p11!.name, code: p11!.code, rate: 1100, isDefault: true }))).body.taxRate?.is_default).toBe(true)
    expect((await sendTax(`/api/admin/tax-rates/${p12!.id}`, 'PUT', form({ name: p12!.name, code: p12!.code, rate: 1200, isDefault: true }))).body.taxRate?.is_default).toBe(true)
    expect((await taxes()).filter((t) => t.is_default).map((t) => t.code)).toEqual(['PPN12'])
    expect((await sendTax(`/api/admin/tax-rates/${p12!.id}/active`, 'POST', { active: false })).body.taxRate).toMatchObject({ active: false, is_default: false })
    expect(await sendTax(`/api/admin/tax-rates/${p12!.id}`, 'PUT', form({ name: p12!.name, code: p12!.code, rate: 1200, isDefault: true }))).toMatchObject({ status: 400, body: { field: 'isDefault' } })
    expect((await sendTax(`/api/admin/tax-rates/${p12!.id}/active`, 'POST', { active: true })).body.taxRate?.active).toBe(true)
    expect((await sendTax(`/api/admin/tax-rates/${p12!.id}/active`, 'POST', { active: 'x' })).status).toBe(400)
    expect((await sendTax('/api/admin/tax-rates/9999/active', 'POST', { active: true })).status).toBe(404)
  })

  it('deletes an unused rate, deactivates a used one, and keeps the kind of a rate an item uses', async () => {
    const [, p11] = await taxes()
    const unused = (await sendTax('/api/admin/tax-rates', 'POST', form())).body.taxRate!
    expect((await sendTax(`/api/admin/tax-rates/${unused.id}`, 'DELETE')).body.deleted).toBe(true)
    expect((await sendTax(`/api/admin/tax-rates/${unused.id}`, 'DELETE')).status).toBe(404)

    await create({ sellTaxId: p11!.id, sellable: true })
    expect((await taxes()).find((t) => t.id === p11!.id)?.used).toBe(1)
    expect(await sendTax(`/api/admin/tax-rates/${p11!.id}`, 'DELETE')).toMatchObject({ status: 400 })
    expect(await sendTax(`/api/admin/tax-rates/${p11!.id}`, 'PUT', form({ name: p11!.name, code: p11!.code, rate: 1100, kind: 'input' }))).toMatchObject({ status: 400, body: { field: 'kind' } })
    expect((await sendTax(`/api/admin/tax-rates/${p11!.id}`, 'PUT', form({ name: p11!.name, code: p11!.code, rate: 1100, kind: 'output' }))).status).toBe(200)
    expect((await sendTax(`/api/admin/tax-rates/${p11!.id}/active`, 'POST', { active: false })).body.taxRate?.active).toBe(false)
  })
})

describe('items import', () => {
  const row = (over: Record<string, string> = {}) => ({ code: '', name: 'Barang', kind: 'Non-persediaan', category: '', unit: '', sellPrice: '', sellAccount: '', costPrice: '', costAccount: '', tax: '', ...over })
  const preview = async (records: unknown[]) => (await call('/api/items/import/preview', { method: 'POST', cookie, body: { records } })).json<{ issues: { row: number; field?: string; message: string }[] }>()
  const commit = (records: unknown[]) => call('/api/items/import/commit', { method: 'POST', cookie, body: { records } })

  it('adds items, creating new categories, reading prices in Indonesian notation, and defaulting accounts', async () => {
    const records = [
      row({ code: 'A-1', name: 'Kopi Susu', category: 'Minuman', unit: 'pcs', sellPrice: '18.000', tax: 'PPN 11%' }),
      row({ name: 'Cangkir', category: 'minuman', costPrice: '5000', costAccount: expense.code }),
      row({ name: 'Desain Logo', kind: 'Jasa', sellPrice: '1.500.000', costPrice: '300.000' }),
      row({ name: 'Kosong' }),
    ]
    expect((await preview(records)).issues).toEqual([])
    expect(await (await commit(records)).json()).toEqual({ created: 4 })
    const byName = async (q: string) => (await call(`/api/items?q=${encodeURIComponent(q)}`, { cookie }).then((r) => r.json<{ items: ItemSummary[] }>())).items[0]!
    expect(await byName('Kopi')).toMatchObject({ code: 'A-1', category_name: 'Minuman', unit_name: 'pcs', sell_price: 18_000, sellable: true, purchasable: false })
    expect(await byName('Cangkir')).toMatchObject({ category_name: 'Minuman', sellable: false, purchasable: true, cost_price: 5_000 })
    expect(await byName('Desain')).toMatchObject({ kind: 'service', sell_price: 1_500_000, cost_price: 300_000, sellable: true, purchasable: true })
    expect(await byName('Kosong')).toMatchObject({ sellable: true, sell_price: 0 })
    const kopi = await (await call(`/api/items/${(await byName('Kopi')).id}`, { cookie })).json<Item>()
    expect(kopi).toMatchObject({ sell_tax_name: 'PPN 11%', purchase_tax_id: null })
    expect((await (await call('/api/item-categories', { cookie })).json<{ items: Category[] }>()).items.map((c) => [c.name, c.items])).toEqual([['Minuman', 2]])
  })

  it('commits nothing when a row has a problem, and names the row and field', async () => {
    await create({ name: 'Ada', code: 'X-1' })
    const records = [
      row({ name: 'Baik', category: 'Baru' }), row({ name: 'ada' }), row({ name: 'Baik' }), row({ name: 'Kode', code: 'x-1' }), row({ name: 'Jenis', kind: 'Persediaan' }),
      row({ name: 'Satuan', unit: 'galon' }), row({ name: 'Harga', sellPrice: '1,5' }), row({ name: 'Akun', sellAccount: 'nope' }), row({ name: 'Pajak', tax: 'PPN 99%' }), row({ name: 'Tanpa jenis', kind: '' }),
      row({ name: 'Akun salah', sellAccount: cash.code }),
    ]
    expect((await preview(records)).issues).toEqual([
      { row: 1, field: 'name', message: 'ada sudah ada di daftar.' },
      { row: 2, field: 'name', message: 'Baik dobel dengan baris 1 tempelan.' },
      { row: 3, field: 'code', message: 'Kode x-1 sudah dipakai.' },
      { row: 4, field: 'kind', message: 'Barang persediaan belum tersedia. Pilih jasa atau non-persediaan.' },
      { row: 5, field: 'unit', message: 'Satuan galon tidak ada. Tambahkan dulu di halaman Satuan.' },
      { row: 6, field: 'sellPrice', message: expect.any(String) },
      { row: 7, field: 'sellAccount', message: 'Akun nope tidak ditemukan.' },
      { row: 8, field: 'tax', message: 'Tarif pajak PPN 99% tidak ditemukan atau nonaktif.' },
      { row: 9, field: 'kind', message: 'Jenis wajib: Jasa atau Non-persediaan.' },
      { row: 10, field: 'sellAccount', message: 'Akun penjualan harus bertipe pendapatan.' },
    ])
    const response = await commit(records)
    expect(response.status).toBe(400)
    expect((await list()).total).toBe(1)
    expect((await (await call('/api/item-categories', { cookie })).json<{ items: Category[] }>()).items).toEqual([])
    expect((await commit([])).status).toBe(400)
    expect((await commit(Array.from({ length: 1001 }, (_, i) => row({ name: `N${i}` })))).status).toBe(400)
  })
})

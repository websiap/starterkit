// The line checks the sales and purchase documents share, on both sides: what an item must be for, which tax rates
// apply, and which tax account a rate posts to.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import type { DocLineInput } from '@/features/ledger/documents'
import { LedgerError } from '@/features/ledger/posting'
import type { Item, TaxRate } from './contract'
import { resolveLines, taxAccountsOf } from './document-lines'

let cookie: string
let expense: Account
let income: Account
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
async function send<T>(path: string, method: string, body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T>() }
}
const line = (over: Partial<DocLineInput> = {}): DocLineInput => ({ itemId: null, description: 'Baris', accountId: expense.id, quantity: 1000, unitPrice: 10_000, discountRate: 0, taxRateId: null, ...over })
const item = async (over: Record<string, unknown>) => (await send<{ item: Item }>('/api/items', 'POST', { kind: 'service', name: 'Barang', sellable: false, purchasable: false, ...over })).body.item
const refusal = (run: () => unknown) => { try { run() } catch (error) { return error as LedgerError } throw new Error('not refused') }
const NONE = { table: 'invoice_lines', key: 'invoice_id' }

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts', 'GET')).body.items
  expense = accounts.find((a) => a.type === 'expense' && a.children === 0 && !a.system_key)!
  income = accounts.find((a) => a.type === 'income' && a.children === 0 && !a.system_key)!
})

describe('resolveLines', () => {
  it('asks a sold item to be sellable and a bought item to be purchasable', async () => {
    const sellOnly = await item({ name: 'Jual saja', sellable: true, sellPrice: 5_000, sellAccountId: income.id })
    const buyOnly = await item({ name: 'Beli saja', purchasable: true, costPrice: 3_000, costAccountId: expense.id })
    await inDb((sql) => {
      expect(resolveLines(sql, [line({ itemId: sellOnly.id })], NONE, undefined, 'sell')).toHaveLength(1)
      expect(resolveLines(sql, [line({ itemId: buyOnly.id })], NONE, undefined, 'buy')).toHaveLength(1)
      expect(refusal(() => resolveLines(sql, [line({ itemId: buyOnly.id })], NONE, undefined, 'sell'))).toMatchObject({ field: 'lines.0.itemId', message: 'Barang itu nonaktif atau tidak dijual.' })
      expect(refusal(() => resolveLines(sql, [line({ itemId: sellOnly.id })], NONE, undefined, 'buy'))).toMatchObject({ field: 'lines.0.itemId', message: 'Barang itu nonaktif atau tidak dibeli.' })
    })
  })

  it('refuses a tax rate meant for the other side, and keeps the rate a line is saved with', async () => {
    const taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates', 'GET')).body.items
    const both = taxes.find((t) => t.code === 'PPN11')!
    const out = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Keluaran saja', code: 'KL', rate: 500, kind: 'output' })).body.taxRate
    const inn = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Masukan saja', code: 'MS', rate: 700, kind: 'input' })).body.taxRate
    await inDb((sql) => {
      expect(resolveLines(sql, [line({ taxRateId: both.id })], NONE, undefined, 'sell')[0]!.taxRate).toBe(1100)
      expect(resolveLines(sql, [line({ taxRateId: both.id })], NONE, undefined, 'buy')[0]!.taxRate).toBe(1100)
      expect(resolveLines(sql, [line({ taxRateId: out.id })], NONE, undefined, 'sell')[0]!.taxRate).toBe(500)
      expect(resolveLines(sql, [line({ taxRateId: inn.id })], NONE, undefined, 'buy')[0]!.taxRate).toBe(700)
      expect(refusal(() => resolveLines(sql, [line({ taxRateId: inn.id })], NONE, undefined, 'sell'))).toMatchObject({ field: 'lines.0.taxRateId', message: 'Tarif pajak itu hanya untuk pembelian.' })
      expect(refusal(() => resolveLines(sql, [line({ taxRateId: out.id })], NONE, undefined, 'buy'))).toMatchObject({ field: 'lines.0.taxRateId', message: 'Tarif pajak itu hanya untuk penjualan.' })
    })
  })
})

describe('taxAccountsOf', () => {
  it('posts a sale to PPN Keluaran and a purchase to PPN Masukan, unless the rate names its own account', async () => {
    const taxes = (await send<{ items: TaxRate[] }>('/api/tax-rates', 'GET')).body.items
    const ppn = taxes.find((t) => t.code === 'PPN11')!
    const accounts = (await send<{ items: Account[] }>('/api/ledger/accounts', 'GET')).body.items
    const vatOut = accounts.find((a) => a.system_key === 'vat_out')!
    const vatIn = accounts.find((a) => a.system_key === 'vat_in')!
    const special = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-90000', name: 'Pajak Dibayar Khusus', type: 'other-current-asset', parentId: null, description: '' })).body.account
    const own = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Khusus', code: 'KH', rate: 300, kind: 'both', outputAccountId: vatOut.id, inputAccountId: special.id })).body.taxRate
    await inDb((sql) => {
      const lines = resolveLines(sql, [line({ taxRateId: ppn.id }), line({ taxRateId: own.id })], NONE, undefined, 'sell')
      expect([...taxAccountsOf(sql, lines, 'sell')].map(([rate, account]) => [rate, account.accountId])).toEqual([[1100, vatOut.id], [300, vatOut.id]])
      const bought = resolveLines(sql, [line({ taxRateId: ppn.id }), line({ taxRateId: own.id })], NONE, undefined, 'buy')
      expect([...taxAccountsOf(sql, bought, 'buy')].map(([rate, account]) => [rate, account.accountId])).toEqual([[1100, vatIn.id], [300, special.id]])
    })
  })

  it('refuses two accounts for one percentage', async () => {
    const other = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '2-90000', name: 'Pajak Khusus', type: 'other-current-liability', parentId: null, description: '' })).body.account
    const a = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Satu', code: 'S1', rate: 900, kind: 'output' })).body.taxRate
    const b = (await send<{ taxRate: TaxRate }>('/api/admin/tax-rates', 'POST', { name: 'Dua', code: 'S2', rate: 900, kind: 'output', outputAccountId: other.id })).body.taxRate
    await inDb((sql) => {
      const lines = resolveLines(sql, [line({ taxRateId: a.id }), line({ taxRateId: b.id })], NONE, undefined, 'sell')
      expect(refusal(() => taxAccountsOf(sql, lines, 'sell'))).toMatchObject({ field: 'lines.1.taxRateId' })
    })
  })
})

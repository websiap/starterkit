import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import type { Sequence } from '@/features/ledger/sequences'
import type { SalesAccounts } from './contract'
import { salesAccount } from './server'

let cookie: string
let accounts: Account[]

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const getAccounts = () => send<SalesAccounts>('/api/admin/sales/accounts')
const putAccounts = (discountAccountId: number | null, writeOffAccountId: number | null, as = cookie) => send<SalesAccounts>('/api/admin/sales/accounts', 'PUT', { discountAccountId, writeOffAccountId }, as)
const named = (code: string) => accounts.find((account) => account.code === code)!
const ofType = (type: string) => accounts.find((account) => account.type === type)!
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const refusal = (run: () => unknown) => { try { run() } catch (error) { if (error instanceof LedgerError) return error; throw error } throw new Error('expected a LedgerError') }

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
})

describe('sales accounts', () => {
  it('start unchosen, with the template accounts as fallbacks', async () => {
    expect(await getAccounts()).toMatchObject({ status: 200, body: { discountAccountId: null, writeOffAccountId: null, discountFallbackId: named('4-10200').id, writeOffFallbackId: named('6-10900').id } })
    await inDb((sql) => {
      expect(salesAccount(sql, 'discount')).toBe(named('4-10200').id)
      expect(salesAccount(sql, 'writeOff')).toBe(named('6-10900').id)
    })
  })

  it('are chosen by an admin, win over the fallback, and are cleared with null', async () => {
    const discount = named('4-10000')
    const writeOff = named('6-10000')
    expect(await putAccounts(discount.id, writeOff.id)).toMatchObject({ status: 200, body: { discountAccountId: discount.id, writeOffAccountId: writeOff.id } })
    await inDb((sql) => {
      expect(salesAccount(sql, 'discount')).toBe(discount.id)
      expect(salesAccount(sql, 'writeOff')).toBe(writeOff.id)
    })
    expect((await putAccounts(null, null)).body).toMatchObject({ discountAccountId: null, writeOffAccountId: null })
    await inDb((sql) => expect(salesAccount(sql, 'discount')).toBe(named('4-10200').id))
    const member = await accountSession(cookie, 'staf')
    expect((await putAccounts(discount.id, writeOff.id, member)).status).toBe(403)
    expect((await send('/api/admin/sales/accounts', 'GET', undefined, member)).status).toBe(403)
  })

  it('refuse an account of the wrong kind, a header, an inactive one, and one that does not exist', async () => {
    expect(await putAccounts(ofType('cash').id, null)).toMatchObject({ status: 400, body: { field: 'discountAccountId' } })
    expect(await putAccounts(null, named('4-10000').id)).toMatchObject({ status: 400, body: { field: 'writeOffAccountId' } })
    expect(await putAccounts(999_999, null)).toMatchObject({ status: 404, body: { field: 'discountAccountId' } })
    const parent = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90000', name: 'Beban Induk', type: 'expense', parentId: null, description: '' })).body.account
    await send('/api/ledger/accounts', 'POST', { code: '6-90100', name: 'Beban Anak', type: 'expense', parentId: parent.id, description: '' })
    expect(await putAccounts(null, parent.id)).toMatchObject({ status: 400, body: { field: 'writeOffAccountId' } })
    const idle = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90200', name: 'Beban Tidur', type: 'expense', parentId: null, description: '' })).body.account
    expect((await send(`/api/ledger/accounts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await putAccounts(null, idle.id)).toMatchObject({ status: 400, body: { field: 'writeOffAccountId' } })
    expect((await getAccounts()).body).toMatchObject({ discountAccountId: null, writeOffAccountId: null })
  })

  it('say where to choose when nothing is chosen and the template account is gone', async () => {
    expect((await send(`/api/ledger/accounts/${named('4-10200').id}/active`, 'POST', { active: false })).status).toBe(200)
    expect((await getAccounts()).body.discountFallbackId).toBeNull()
    await inDb((sql) => {
      expect(refusal(() => salesAccount(sql, 'discount'))).toMatchObject({ message: 'Akun diskon penjualan belum dipilih. Pilih di Pengelolaan → Penjualan.', status: 409 })
    })
  })

  it('are forgotten when their account is deleted', async () => {
    const spare = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90300', name: 'Beban Cadangan', type: 'expense', parentId: null, description: '' })).body.account
    expect((await putAccounts(null, spare.id)).body.writeOffAccountId).toBe(spare.id)
    expect((await send(`/api/ledger/accounts/${spare.id}`, 'DELETE')).status).toBe(200)
    expect((await getAccounts()).body.writeOffAccountId).toBeNull()
  })
})

describe('sales number sequences', () => {
  it('exist for every sales document, with their prefixes', async () => {
    const { items } = (await send<{ items: Sequence[] }>('/api/admin/ledger/sequences')).body
    expect(items.map((sequence) => [sequence.docType, sequence.prefix, sequence.label])).toEqual(expect.arrayContaining([
      ['estimate', 'PN-', 'Penawaran'], ['invoice', 'INV-', 'Faktur penjualan'], ['sales_receipt', 'KW-', 'Kuitansi penjualan'],
      ['payment_received', 'PB-', 'Pembayaran diterima'], ['credit_note', 'NK-', 'Nota kredit'],
    ]))
  })
})

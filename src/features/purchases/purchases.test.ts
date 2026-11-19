import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import type { Sequence } from '@/features/ledger/sequences'
import type { PurchasesAccounts } from './contract'
import { discountAccount } from './server'

let cookie: string
let accounts: Account[]

async function send<T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const getAccounts = () => send<PurchasesAccounts>('/api/admin/purchases/accounts')
const putAccounts = (discountAccountId: number | null, as = cookie) => send<PurchasesAccounts>('/api/admin/purchases/accounts', 'PUT', { discountAccountId }, as)
const named = (code: string) => accounts.find((account) => account.code === code)!
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const refusal = (run: () => unknown) => { try { run() } catch (error) { if (error instanceof LedgerError) return error; throw error } throw new Error('expected a LedgerError') }

async function setup(template: 'dagang' | 'jasa') {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
}

describe('purchases accounts', () => {
  beforeEach(() => setup('dagang'))

  it('start unchosen, with "Diskon Pembelian" as the fallback', async () => {
    expect(await getAccounts()).toMatchObject({ status: 200, body: { discountAccountId: null, discountFallbackId: named('5-10100').id } })
    await inDb((sql) => expect(discountAccount(sql)).toBe(named('5-10100').id))
  })

  it('are chosen by an admin, win over the fallback, and are cleared with null', async () => {
    const chosen = named('6-10000')
    expect(await putAccounts(chosen.id)).toMatchObject({ status: 200, body: { discountAccountId: chosen.id } })
    await inDb((sql) => expect(discountAccount(sql)).toBe(chosen.id))
    expect((await putAccounts(null)).body.discountAccountId).toBeNull()
    await inDb((sql) => expect(discountAccount(sql)).toBe(named('5-10100').id))
    const member = await accountSession(cookie, 'staf')
    expect((await putAccounts(chosen.id, member)).status).toBe(403)
    expect((await send('/api/admin/purchases/accounts', 'GET', undefined, member)).status).toBe(403)
  })

  it('refuse an account of the wrong kind, a header, an inactive one, and one that does not exist', async () => {
    expect(await putAccounts(accounts.find((a) => a.type === 'cash')!.id)).toMatchObject({ status: 400, body: { field: 'discountAccountId' } })
    expect(await putAccounts(999_999)).toMatchObject({ status: 404, body: { field: 'discountAccountId' } })
    expect((await send('/api/admin/purchases/accounts', 'PUT', { discountAccountId: 'x' })).status).toBe(400)
    const parent = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90000', name: 'Beban Induk', type: 'expense', parentId: null, description: '' })).body.account
    await send('/api/ledger/accounts', 'POST', { code: '6-90100', name: 'Beban Anak', type: 'expense', parentId: parent.id, description: '' })
    expect(await putAccounts(parent.id)).toMatchObject({ status: 400 })
    const idle = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90200', name: 'Beban Tidur', type: 'expense', parentId: null, description: '' })).body.account
    expect((await send(`/api/ledger/accounts/${idle.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect(await putAccounts(idle.id)).toMatchObject({ status: 400 })
    expect((await getAccounts()).body.discountAccountId).toBeNull()
  })

  it('are forgotten when their account is deleted', async () => {
    const spare = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-90300', name: 'Beban Cadangan', type: 'expense', parentId: null, description: '' })).body.account
    expect((await putAccounts(spare.id)).body.discountAccountId).toBe(spare.id)
    expect((await send(`/api/ledger/accounts/${spare.id}`, 'DELETE')).status).toBe(200)
    expect((await getAccounts()).body.discountAccountId).toBeNull()
  })
})

describe('without a purchase discount account', () => {
  it('says where to choose when nothing is chosen and the template has none', async () => {
    await setup('jasa')
    expect((await getAccounts()).body).toMatchObject({ discountAccountId: null, discountFallbackId: null })
    await inDb((sql) => expect(refusal(() => discountAccount(sql))).toMatchObject({ message: 'Akun diskon pembelian belum dipilih. Pilih di Pengelolaan → Pembelian.', status: 409 }))
  })
})

describe('purchase number sequences', () => {
  it('exist for every purchase document, with their prefixes', async () => {
    await setup('jasa')
    const { items } = (await send<{ items: Sequence[] }>('/api/admin/ledger/sequences')).body
    expect(items.map((sequence) => [sequence.docType, sequence.prefix, sequence.label])).toEqual(expect.arrayContaining([
      ['bill', 'TG-', 'Tagihan pembelian'], ['payment_made', 'BT-', 'Pembayaran tagihan'], ['vendor_credit', 'NKP-', 'Nota kredit pemasok'], ['expense', 'BY-', 'Pengeluaran'],
    ]))
  })
})

import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account, SourceEntry } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { BankAccountCard, BankTransaction, BankTransactionSummary, BankingHit } from './contract'

type Body = { error?: string; field?: string; transaction?: BankTransaction; deleted?: boolean }

let cookie: string
let accounts: Account[]
let cash: Account
let bank: Account
let income: Account
let expense: Account
let capital: Account
let drawing: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & { error?: string; field?: string }>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const account = (code: string) => accounts.find((a) => a.code === code)!
const form = (over: Record<string, unknown> = {}) => ({ kind: 'money_out', date: '2026-03-10', accountId: cash.id, counterAccountId: expense.id, amount: 50_000, memo: 'Beli alat tulis', ...over })
const create = (over: Record<string, unknown> = {}) => send('/api/bank-transactions', 'POST', form(over))
const entriesOf = async (id: number) => (await send<{ items: SourceEntry[] }>(`/api/ledger/entries?type=bank_transaction&id=${id}`)).body.items
const shape = (entries: SourceEntry[]) => entries.map((e) => [e.account_code, e.debit, e.credit])
const balance = async (id: number) => (await send<{ items: BankAccountCard[] }>('/api/banking/accounts')).body.items.find((a) => a.id === id)!.balance

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  cash = accounts.find((a) => a.type === 'cash')!
  bank = accounts.find((a) => a.type === 'bank')!
  income = accounts.find((a) => a.type === 'other-income') ?? accounts.find((a) => a.type === 'income')!
  expense = account('6-10700')
  capital = account('3-10000')
  drawing = account('3-10100')
})

describe('the five kinds', () => {
  it('posts money in and money out against the counter account, numbered KB-', async () => {
    const inflow = (await create({ kind: 'money_in', counterAccountId: income.id, amount: 75_000, memo: 'Bunga' })).body.transaction!
    expect(inflow).toMatchObject({ number: 'KB-00001', kind: 'money_in', amount: 75_000, version: 1, account_name: `${cash.code} ${cash.name}` })
    expect(shape(await entriesOf(inflow.id))).toEqual([[cash.code, 75_000, 0], [income.code, 0, 75_000]])
    const outflow = (await create()).body.transaction!
    expect(outflow.number).toBe('KB-00002')
    expect(shape(await entriesOf(outflow.id))).toEqual([[cash.code, 0, 50_000], [expense.code, 50_000, 0]])
    expect(await balance(cash.id)).toBe(25_000)
  })

  it('transfers from one cash or bank account to another', async () => {
    const { status, body } = await create({ kind: 'transfer', accountId: bank.id, counterAccountId: cash.id, amount: 200_000, memo: '' })
    expect(status).toBe(201)
    expect(shape(await entriesOf(body.transaction!.id))).toEqual([[bank.code, 0, 200_000], [cash.code, 200_000, 0]])
    expect((await entriesOf(body.transaction!.id))[0]!.memo).toBe(`Transfer antar akun ${body.transaction!.number}`)
    expect(await balance(cash.id)).toBe(200_000)
    expect(await balance(bank.id)).toBe(-200_000)
    expect(await create({ kind: 'transfer', accountId: bank.id, counterAccountId: bank.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    expect(await create({ kind: 'transfer', accountId: bank.id, counterAccountId: expense.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
  })

  it('records an owner contribution and a drawing on equity accounts only', async () => {
    const put = (await create({ kind: 'owner_contribution', accountId: bank.id, counterAccountId: capital.id, amount: 5_000_000 })).body.transaction!
    expect(shape(await entriesOf(put.id))).toEqual([[bank.code, 5_000_000, 0], [capital.code, 0, 5_000_000]])
    const take = (await create({ kind: 'owner_drawing', accountId: bank.id, counterAccountId: drawing.id, amount: 1_000_000 })).body.transaction!
    expect(shape(await entriesOf(take.id))).toEqual([[bank.code, 0, 1_000_000], [drawing.code, 1_000_000, 0]])
    expect(await create({ kind: 'owner_contribution', counterAccountId: income.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    expect(await create({ kind: 'owner_drawing', counterAccountId: expense.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
  })
})

describe('refusals', () => {
  it('refuses receivable, payable, cash, and bank counter accounts, and a cash account that is not cash or bank', async () => {
    for (const type of ['accounts-receivable', 'accounts-payable']) {
      expect(await create({ counterAccountId: accounts.find((a) => a.type === type)!.id }), type).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    }
    expect(await create({ counterAccountId: bank.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId', error: 'Pindah uang antar akun kas atau bank memakai transfer.' } })
    expect(await create({ accountId: expense.id, counterAccountId: income.id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect(await create({ amount: 0 })).toMatchObject({ status: 400, body: { field: 'amount' } })
    expect(await create({ kind: 'gift' })).toMatchObject({ status: 400, body: { field: 'kind' } })
    expect(await create({ contactId: 999 })).toMatchObject({ status: 400, body: { field: 'contactId' } })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM bank_transactions').one().n).toBe(0))
  })

  it('refuses a header or inactive account through posting, and rolls back the row and its number', async () => {
    const header = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-19900', name: 'Beban Induk', type: 'expense' })).body.account
    expect((await send('/api/ledger/accounts', 'POST', { code: '6-19901', name: 'Beban Anak', type: 'expense', parentId: header.id })).status).toBe(201)
    expect(await create({ counterAccountId: header.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    const idle = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '1-10009', name: 'Kas Lama', type: 'cash' })).body.account
    expect((await send(`/api/ledger/accounts/${idle.id}/active`, 'POST', { active: false, confirm: true })).status).toBe(200)
    expect(await create({ accountId: idle.id })).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect((await create()).body.transaction!.number).toBe('KB-00001')
  })

  it('refuses a date before the books start or on the lock date', async () => {
    expect(await create({ date: '2025-12-31' })).toMatchObject({ status: 400, body: { field: 'date' } })
    const kept = (await create({ date: '2026-02-01' })).body.transaction!
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-02-28', reason: '' })).status).toBe(200)
    expect(await create({ date: '2026-02-28' })).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/bank-transactions/${kept.id}`, 'PUT', form({ date: '2026-03-01', version: kept.version }))).toMatchObject({ status: 400, body: { field: 'date' } })
    expect(await send(`/api/bank-transactions/${kept.id}`, 'DELETE')).toMatchObject({ status: 400, body: { field: 'date' } })
  })
})

describe('editing and deleting', () => {
  it('re-posts an edit, refuses a stale version and a new kind, and deletes with its entries', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'Toko ATK' })).body.contact
    const saved = (await create({ contactId: vendor.id })).body.transaction!
    expect(saved).toMatchObject({ contact_id: vendor.id, contact_name: 'Toko ATK' })
    const edited = (await send<Body>(`/api/bank-transactions/${saved.id}`, 'PUT', form({ accountId: bank.id, amount: 60_000, version: saved.version, number: 'KK-77' }))).body.transaction!
    expect(edited).toMatchObject({ number: 'KK-77', amount: 60_000, version: 2, contact_id: null })
    expect(shape(await entriesOf(saved.id))).toEqual([[bank.code, 0, 60_000], [expense.code, 60_000, 0]])
    expect(await send(`/api/bank-transactions/${saved.id}`, 'PUT', form({ version: saved.version }))).toMatchObject({ status: 409 })
    expect(await send(`/api/bank-transactions/${saved.id}`, 'PUT', form({ kind: 'money_in', counterAccountId: income.id, version: edited.version }))).toMatchObject({ status: 400, body: { field: 'kind' } })
    expect(await send(`/api/bank-transactions/${saved.id}`, 'PUT', form())).toMatchObject({ status: 400, body: { field: 'version' } })
    expect(await create({ number: 'KK-77' })).toMatchObject({ status: 400, body: { field: 'number' } })
    expect((await send(`/api/bank-transactions/${saved.id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect(await entriesOf(saved.id)).toEqual([])
    expect((await send(`/api/bank-transactions/${saved.id}`)).status).toBe(404)
  })

  it('keeps a contact and an account in use from being deleted', async () => {
    const vendor = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'vendor', displayName: 'Toko ATK' })).body.contact
    const spare = (await send<{ account: Account }>('/api/ledger/accounts', 'POST', { code: '6-19998', name: 'Beban Sementara', type: 'expense' })).body.account
    const saved = (await create({ contactId: vendor.id, counterAccountId: spare.id })).body.transaction!
    expect((await send(`/api/contacts/${vendor.id}`, 'DELETE')).status).not.toBe(200)
    expect((await send(`/api/ledger/accounts/${spare.id}`, 'DELETE')).status).toBe(400)
    await send(`/api/bank-transactions/${saved.id}`, 'DELETE')
    expect((await send(`/api/contacts/${vendor.id}`, 'DELETE')).status).toBe(200)
  })
})

describe('lists, the overview, and search', () => {
  it('lists by kind, account (both sides of a transfer), period, and text', async () => {
    await create({ memo: 'Alat tulis' })
    await create({ kind: 'money_in', counterAccountId: income.id, date: '2026-04-02', memo: 'Bunga' })
    await create({ kind: 'transfer', accountId: bank.id, counterAccountId: cash.id, memo: 'Isi kas' })
    await create({ kind: 'owner_drawing', accountId: bank.id, counterAccountId: drawing.id })
    const list = async (q: string) => (await send<ListPage<BankTransactionSummary>>(`/api/bank-transactions${q}`)).body
    expect((await list('')).total).toBe(4)
    expect((await list('?kind=money_in')).items.map((t) => t.memo)).toEqual(['Bunga'])
    expect((await list(`?account=${cash.id}`)).total).toBe(3)
    expect((await list(`?account=${bank.id}`)).total).toBe(2)
    expect((await list('?from=2026-04-01')).total).toBe(1)
    expect((await list('?q=isi')).items.map((t) => t.kind)).toEqual(['transfer'])
  })

  it('shows every cash and bank account with its balance, and finds transactions for the palette', async () => {
    await create({ kind: 'owner_contribution', accountId: bank.id, counterAccountId: capital.id, amount: 1_000_000, reference: 'SETOR-1' })
    const cards = (await send<{ items: BankAccountCard[] }>('/api/banking/accounts')).body.items
    expect(cards.every((card) => card.type === 'cash' || card.type === 'bank')).toBe(true)
    expect(cards.find((card) => card.id === bank.id)).toMatchObject({ balance: 1_000_000, active: true })
    const hits = (await send<{ items: BankingHit[] }>('/api/banking/search?q=setor')).body.items
    expect(hits).toEqual([expect.objectContaining({ kind: 'bank_transaction', label: 'KB-00001' })])
    expect(hits[0]!.description).toContain('Setoran modal')
    expect((await send<{ items: BankingHit[] }>('/api/banking/search?q=')).body.items).toEqual([])
  })
})

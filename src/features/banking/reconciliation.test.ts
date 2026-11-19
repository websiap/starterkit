import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import type { ReconcilePlan, ReconciliationDetail, ReconciliationRow } from './contract'

type Body = { error?: string; field?: string; deleted?: boolean }

let cookie: string
let accounts: Account[]
let bank: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & Body>() }
}
const income = () => accounts.find((a) => a.type === 'other-income')!
const expense = () => accounts.find((a) => a.code === '6-10700')!
/** A money-in or money-out transaction on the bank account; resolves its id. */
async function move(kind: 'money_in' | 'money_out', date: string, amount: number) {
  const { body } = await send<{ transaction: { id: number; version: number } }>('/api/bank-transactions', 'POST', { kind, date, accountId: bank.id, counterAccountId: kind === 'money_in' ? income().id : expense().id, amount })
  return body.transaction
}
const plan = async (date: string, account = bank.id) => send<ReconcilePlan>(`/api/reconciliations/plan?account=${account}&date=${date}`)
const keys = (items: ReconcilePlan['items']) => items.map((item) => ({ sourceType: item.source_type, sourceId: item.source_id }))
const finish = (date: string, balance: number, items: { sourceType: string; sourceId: number }[], account = bank.id) =>
  send<{ reconciliation: ReconciliationDetail }>('/api/reconciliations', 'POST', { accountId: account, statementDate: date, statementBalance: balance, items })
const history = async () => (await send<{ items: ReconciliationRow[] }>(`/api/reconciliations?account=${bank.id}`)).body.items

let deposit: { id: number; version: number }
let charge: { id: number; version: number }
let interest: { id: number; version: number }
let transfer: { id: number; version: number }

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  bank = accounts.find((a) => a.type === 'bank')!
  deposit = await move('money_in', '2026-01-02', 5_000_000)
  charge = await move('money_out', '2026-01-03', 6500)
  interest = await move('money_in', '2026-01-04', 1250)
  transfer = await move('money_out', '2026-01-10', 1_000_000)
})

describe('what a reconciliation can clear', () => {
  it('lists the sources on the account up to the date, oldest first, with their totals there', async () => {
    const { status, body } = await plan('2026-01-05')
    expect(status).toBe(200)
    expect(body.previous).toBeNull()
    expect(body.items.map((item) => [item.number, item.date, item.amount, item.matched])).toEqual([['KB-00001', '2026-01-02', 5_000_000, false], ['KB-00002', '2026-01-03', -6500, false], ['KB-00003', '2026-01-04', 1250, false]])
    expect((await plan('2026-01-31')).body.items).toHaveLength(4)
  })

  it('has the lines matched or categorized on the statement ticked already', async () => {
    await send(`/api/bank-statements/commit?account=${bank.id}`, 'POST', { records: [{ date: '03/01/2026', description: 'BIAYA ADM', credit: '', debit: '6.500', balance: '' }] })
    const line = (await send<{ items: { id: number }[] }>(`/api/bank-statements/account/${bank.id}?x=1`)).body.items[0]!
    expect((await send(`/api/bank-statements/lines/${line.id}/match`, 'POST', { sourceType: 'bank_transaction', sourceId: charge.id })).status).toBe(200)
    expect((await plan('2026-01-05')).body.items.map((item) => item.matched)).toEqual([false, true, false])
  })

  it('refuses a date that is not usable, and an account that is not cash or bank', async () => {
    expect(await plan('2025-12-31')).toMatchObject({ status: 400, body: { field: 'statementDate' } })
    expect(await plan('2999-01-01')).toMatchObject({ status: 400, body: { field: 'statementDate' } })
    expect(await plan('nope')).toMatchObject({ status: 400, body: { field: 'statementDate' } })
    expect(await plan('2026-01-05', income().id)).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect((await plan('2026-01-05', 9999)).status).toBe(404)
    expect((await send('/api/reconciliations/plan?date=2026-01-05')).status).toBe(400)
  })
})

describe('finishing a reconciliation', () => {
  it('stores what was cleared, which is the statement balance less the previous one (AC-F5-04)', async () => {
    const first = (await plan('2026-01-05')).body
    const done = await finish('2026-01-05', 4_994_750, keys(first.items))
    expect(done.status).toBe(201)
    expect(done.body.reconciliation).toMatchObject({ statement_date: '2026-01-05', statement_balance: 4_994_750, previous_balance: 0, cleared: 4_994_750, item_count: 3, changed: 0, latest: true })
    // The next one starts where this left off and offers only what is still open.
    const next = (await plan('2026-01-31')).body
    expect(next.previous).toEqual({ date: '2026-01-05', balance: 4_994_750 })
    expect(next.items.map((item) => item.number)).toEqual(['KB-00004'])
    const second = await finish('2026-01-31', 3_994_750, keys(next.items))
    expect(second.body.reconciliation).toMatchObject({ previous_balance: 4_994_750, cleared: -1_000_000 })
    const rows = await history()
    expect(rows.map((row) => [row.statement_date, row.latest])).toEqual([['2026-01-31', true], ['2026-01-05', false]])
    for (const row of rows) expect(row.cleared).toBe(row.statement_balance - row.previous_balance)
  })

  it('refuses while the difference is not zero, and leaves nothing behind', async () => {
    const items = keys((await plan('2026-01-05')).body.items)
    const off = await finish('2026-01-05', 4_994_751, items)
    expect(off).toMatchObject({ status: 400, body: { field: 'statementBalance' } })
    expect(off.body.error).toContain('selisih')
    expect(await finish('2026-01-05', 4_994_750, items.slice(0, 2))).toMatchObject({ status: 400, body: { field: 'statementBalance' } })
    expect(await finish('2026-01-05', 0, [])).toMatchObject({ status: 400, body: { field: 'items' } })
    expect(await history()).toEqual([])
  })

  it('refuses a source that was cleared, is later than the date, or is not on the account; and a date not after the last', async () => {
    const items = keys((await plan('2026-01-05')).body.items)
    expect((await finish('2026-01-05', 4_994_750, items)).status).toBe(201)
    expect(await finish('2026-01-31', 4_994_750, items)).toMatchObject({ status: 409, body: { field: 'items' } })
    expect(await finish('2026-01-31', 3_994_750, [{ sourceType: 'bank_transaction', sourceId: 999 }])).toMatchObject({ status: 409 })
    expect(await plan('2026-01-05')).toMatchObject({ status: 400, body: { field: 'statementDate' } })
    expect(await plan('2026-01-04')).toMatchObject({ status: 400, body: { field: 'statementDate' } })
    const later = [{ sourceType: 'bank_transaction', sourceId: transfer.id }]
    expect((await finish('2026-01-06', -1_000_000, later)).status).toBe(409)
  })

  it('offers the opening balance as an item of the first reconciliation', async () => {
    expect((await send('/api/ledger/opening-balances', 'PUT', { version: null, lines: [{ accountId: bank.id, debit: 20_000_000 }] })).status).toBe(200)
    const { body } = await plan('2026-01-05')
    expect(body.items.map((item) => [item.source_type, item.amount])).toEqual([['opening', 20_000_000], ['bank_transaction', 5_000_000], ['bank_transaction', -6500], ['bank_transaction', 1250]])
    expect((await finish('2026-01-05', 24_994_750, keys(body.items))).status).toBe(201)
  })
})

describe('items that change after a reconciliation (AC-F5-04)', () => {
  it('shows an edited or deleted item as changed, in the list and in the detail', async () => {
    const items = keys((await plan('2026-01-05')).body.items)
    const { body } = await finish('2026-01-05', 4_994_750, items)
    const id = body.reconciliation.id
    expect((await send<ReconciliationDetail>(`/api/reconciliations/${id}`)).body.changed).toBe(0)
    expect((await send(`/api/bank-transactions/${charge.id}`, 'PUT', { kind: 'money_out', date: '2026-01-03', accountId: bank.id, counterAccountId: expense().id, amount: 999, version: charge.version })).status).toBe(200)
    expect((await history())[0]!.changed).toBe(1)
    expect((await send(`/api/bank-transactions/${interest.id}`, 'DELETE')).status).toBe(200)
    const detail = (await send<ReconciliationDetail>(`/api/reconciliations/${id}`)).body
    expect(detail.changed).toBe(2)
    expect(detail.cleared).toBe(4_994_750)
    expect(detail.items.map((item) => [item.number, item.amount, item.current_amount, item.changed])).toEqual([
      ['KB-00001', 5_000_000, 5_000_000, false], ['KB-00002', -6500, -999, true], ['KB-00003', 1250, 0, true],
    ])
    expect((await send('/api/reconciliations/9999')).status).toBe(404)
  })
})

describe('undoing a reconciliation', () => {
  it('is for admins, newest first, and makes its items open again without touching the ledger', async () => {
    const first = await finish('2026-01-05', 4_994_750, keys((await plan('2026-01-05')).body.items))
    const second = await finish('2026-01-31', 3_994_750, keys((await plan('2026-01-31')).body.items))
    const member = await accountSession(cookie, 'staf')
    const undo = (id: number, as = cookie) => send(`/api/admin/banking/reconciliations/${id}`, 'DELETE', undefined, as)
    expect((await undo(second.body.reconciliation.id, member)).status).toBe(403)
    expect(await undo(first.body.reconciliation.id)).toMatchObject({ status: 409 })
    expect((await undo(second.body.reconciliation.id)).body).toEqual({ deleted: true })
    expect((await plan('2026-01-31')).body.items.map((item) => item.number)).toEqual(['KB-00004'])
    expect((await undo(second.body.reconciliation.id)).status).toBe(404)
    expect((await undo(first.body.reconciliation.id)).status).toBe(200)
    expect((await plan('2026-01-05')).body.items).toHaveLength(3)
    expect(await history()).toEqual([])
    expect((await send<{ balance: number }>(`/api/ledger/accounts/${bank.id}`)).body.balance).toBe(3_994_750)
  })
})

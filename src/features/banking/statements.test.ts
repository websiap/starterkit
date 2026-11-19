import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { ImportIssue } from '@/ui/paste/mapping'
import type { BankAccountCard, StatementLineRow, StatementSummary } from './contract'

type Body = { error?: string; field?: string; issues?: ImportIssue[]; added?: number; batchId?: number; deleted?: boolean | number }

let cookie: string
let accounts: Account[]
let bank: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & Body>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const row = (date: string, description: string, credit = '', debit = '', balance = '') => ({ date, description, credit, debit, balance })
const MANDIRI = [
  row('02/01/2026', 'SETORAN TUNAI', '5.000.000,00', '', '5.000.000,00'),
  row('03/01/2026', 'BIAYA ADM', '', '6.500,00', '4.993.500,00'),
  row('05/01/2026', 'TRF KE PT ABC', '', '1.000.000,00', '3.993.500,00'),
]
const preview = (records: unknown[], account = bank.id) => send(`/api/bank-statements/preview?account=${account}`, 'POST', { records })
const commit = (records: unknown[], account = bank.id) => send(`/api/bank-statements/commit?account=${account}`, 'POST', { records })
const lines = async (q = '') => (await send<ListPage<StatementLineRow>>(`/api/bank-statements/account/${bank.id}?x=1${q}`)).body
const summary = async () => (await send<StatementSummary>(`/api/bank-statements/summary?account=${bank.id}`)).body

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  bank = accounts.find((a) => a.type === 'bank')!
})

describe('pasting a statement', () => {
  it('checks without writing, then saves every line with its sign and balance', async () => {
    expect(await preview(MANDIRI)).toEqual({ status: 200, body: { issues: [] } })
    expect((await lines()).total).toBe(0)
    expect(await commit(MANDIRI)).toMatchObject({ status: 201, body: { added: 3 } })
    const saved = (await lines('&sort=date')).items
    expect(saved.map((line) => [line.date, line.description, line.amount, line.balance, line.status])).toEqual([
      ['2026-01-02', 'SETORAN TUNAI', 5_000_000, 5_000_000, 'new'],
      ['2026-01-03', 'BIAYA ADM', -6500, 4_993_500, 'new'],
      ['2026-01-05', 'TRF KE PT ABC', -1_000_000, 3_993_500, 'new'],
    ])
    expect(await summary()).toEqual({ new: 3, categorized: 0, matched: 0, excluded: 0, all: 3, balance: 3_993_500, balance_date: '2026-01-05', books_balance: 0 })
    const card = (await send<{ items: BankAccountCard[] }>('/api/banking/accounts')).body.items.find((a) => a.id === bank.id)!
    expect(card).toMatchObject({ new_lines: 3, statement_balance: 3_993_500, statement_date: '2026-01-05', balance: 0 })
  })

  it('flags every line of the same statement pasted twice, and adds nothing (AC-F5-01)', async () => {
    await commit(MANDIRI)
    const { body } = await preview(MANDIRI)
    expect(body.issues!.map((issue) => [issue.row, issue.field])).toEqual([[0, undefined], [1, undefined], [2, undefined]])
    expect(await commit(MANDIRI)).toMatchObject({ status: 400, body: { issues: [{ row: 0 }, { row: 1 }, { row: 2 }] } })
    expect((await lines()).total).toBe(3)
    // A paste that overlaps the first one: only the old lines are flagged; the new one goes in once they are left out.
    const next = [MANDIRI[2]!, row('06/01/2026', 'BUNGA', '1.250,00', '', '3.994.750,00')]
    expect((await preview(next)).body.issues!.map((issue) => issue.row)).toEqual([0])
    expect(await commit([next[1]!])).toMatchObject({ status: 201, body: { added: 1 } })
  })

  it('keeps two equal lines of one paste, and flags only as many as are stored already', async () => {
    const twice = [row('07/01/2026', 'TRF DARI BUDI', '50.000'), row('07/01/2026', 'trf  dari budi', '50.000')]
    expect((await preview(twice)).body.issues).toEqual([])
    await commit([twice[0]!])
    expect((await preview(twice)).body.issues!.map((issue) => issue.row)).toEqual([0])
  })

  it('turns a statement printed newest first into date order, case and spaces ignored for duplicates', async () => {
    await commit([...MANDIRI].reverse())
    const saved = await inDb((sql) => sql.exec<{ date: string }>('SELECT date FROM statement_lines ORDER BY id').toArray().map((line) => line.date))
    expect(saved).toEqual(['2026-01-02', '2026-01-03', '2026-01-05'])
  })

  it('names bad cells, refuses a date before the books start, and refuses accounts that are not cash or bank', async () => {
    const { body } = await preview([row('31/12/2025', 'SALDO AWAL', '1'), row('kemarin', '', 'abc'), row('03/01/2026', 'X')])
    expect(body.issues!.map((issue) => [issue.row, issue.field])).toEqual([[0, 'date'], [1, 'date'], [1, 'description'], [1, 'credit'], [2, 'amount']])
    expect((await commit(MANDIRI, accounts.find((a) => a.type === 'expense')!.id)).status).toBe(400)
    expect((await preview(MANDIRI, 99_999)).status).toBe(404)
    expect((await send('/api/bank-statements/preview', 'POST', { records: MANDIRI })).status).toBe(400)
    expect((await preview([])).status).toBe(400)
  })

  it('lists by status, text, and period', async () => {
    await commit(MANDIRI)
    expect((await lines('&status=new')).total).toBe(3)
    expect((await lines('&status=excluded')).total).toBe(0)
    expect((await lines('&q=biaya')).items.map((line) => line.description)).toEqual(['BIAYA ADM'])
    expect((await lines('&from=2026-01-03&to=2026-01-04')).total).toBe(1)
  })
})

describe('removing pasted lines', () => {
  it('deletes a line, then the whole paste, and refuses a categorized line', async () => {
    const { batchId } = (await commit(MANDIRI)).body
    const [first, second] = (await lines('&sort=date')).items
    expect((await send(`/api/bank-statements/lines/${first!.id}`, 'DELETE')).body).toEqual({ deleted: true })
    await inDb((sql) => expect(sql.exec('SELECT line_count FROM statement_batches WHERE id = ?', batchId).one().line_count).toBe(2))
    await inDb((sql) => sql.exec("UPDATE statement_lines SET status = 'categorized', source_type = 'bank_transaction', source_id = 1 WHERE id = ?", second!.id))
    expect((await send(`/api/bank-statements/lines/${second!.id}`, 'DELETE')).status).toBe(409)
    expect((await send(`/api/bank-statements/batches/${batchId}`, 'DELETE')).status).toBe(409)
    await inDb((sql) => sql.exec("UPDATE statement_lines SET status = 'new', source_type = NULL, source_id = NULL WHERE id = ?", second!.id))
    expect((await send(`/api/bank-statements/batches/${batchId}`, 'DELETE')).body).toEqual({ deleted: 2 })
    expect((await lines()).total).toBe(0)
    expect((await send(`/api/bank-statements/batches/${batchId}`, 'DELETE')).status).toBe(404)
    expect((await send('/api/bank-statements/lines/999', 'DELETE')).status).toBe(404)
  })

  it('pastes the same statement again once its lines are deleted', async () => {
    const { batchId } = (await commit(MANDIRI)).body
    await send(`/api/bank-statements/batches/${batchId}`, 'DELETE')
    expect(await commit(MANDIRI)).toMatchObject({ status: 201, body: { added: 3 } })
  })
})

describe('categorizing and excluding lines', () => {
  const ids = async () => (await lines('&sort=date')).items.map((line) => line.id)
  const ledger = () => inDb((sql) => sql.exec<{ n: number; debit: number }>('SELECT count(*) AS n, coalesce(sum(debit), 0) AS debit FROM ledger_entries').one())
  const fee = () => accounts.find((a) => a.code === '6-10700')!
  const income = () => accounts.find((a) => a.type === 'other-income')!

  it('makes a money-in or money-out transaction from each line and links it; taking it back leaves the books as before (AC-F5-02)', async () => {
    await commit(MANDIRI)
    const [deposit, charge] = await ids()
    const before = await ledger()
    expect(await send('/api/bank-statements/categorize', 'POST', { lineIds: [charge], counterAccountId: fee().id })).toEqual({ status: 200, body: { categorized: 1 } })
    const line = (await lines('&status=categorized')).items[0]!
    expect(line).toMatchObject({ id: charge, status: 'categorized', broken: false, source_type: 'bank_transaction', source_number: 'KB-00001' })
    const made = (await send<{ kind: string; amount: number; date: string; memo: string; account_id: number }>(`/api/bank-transactions/${line.source_id}`)).body
    expect(made).toMatchObject({ kind: 'money_out', amount: 6500, date: '2026-01-03', memo: 'BIAYA ADM', account_id: bank.id })
    await send('/api/bank-statements/categorize', 'POST', { lineIds: [deposit], counterAccountId: income().id, memo: 'Setoran pemilik dicatat sebagai pendapatan' })
    expect((await summary())).toMatchObject({ new: 1, categorized: 2 })
    expect((await send(`/api/bank-statements/lines/${charge}/uncategorize`, 'POST')).status).toBe(200)
    expect((await send(`/api/bank-transactions/${line.source_id}`)).status).toBe(404)
    await send(`/api/bank-statements/lines/${deposit}/uncategorize`, 'POST')
    expect(await ledger()).toEqual(before)
    expect((await summary())).toMatchObject({ new: 3, categorized: 0 })
  })

  it('categorizes several lines at once, or none when one is refused', async () => {
    await commit(MANDIRI)
    const [, charge, transfer] = await ids()
    const receivable = accounts.find((a) => a.type === 'accounts-receivable')!
    expect(await send('/api/bank-statements/categorize', 'POST', { lineIds: [charge, transfer], counterAccountId: receivable.id })).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-01-04', reason: '' })).status).toBe(200)
    const locked = await send('/api/bank-statements/categorize', 'POST', { lineIds: [transfer, charge], counterAccountId: fee().id })
    expect(locked.status).toBe(400)
    expect(locked.body.error).toContain('BIAYA ADM')
    expect((await summary()).categorized).toBe(0)
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM bank_transactions').one().n).toBe(0))
    expect((await send('/api/bank-statements/categorize', 'POST', { lineIds: [transfer], counterAccountId: fee().id })).body).toEqual({ categorized: 1 })
    expect(await send('/api/bank-statements/categorize', 'POST', { lineIds: [transfer], counterAccountId: fee().id })).toMatchObject({ status: 409 })
    expect(await send('/api/bank-statements/categorize', 'POST', { lineIds: [], counterAccountId: fee().id })).toMatchObject({ status: 400, body: { field: 'lineIds' } })
  })

  it('reads a line as new again when its transaction is deleted or its amount edited', async () => {
    await commit(MANDIRI)
    const [, charge, transfer] = await ids()
    await send('/api/bank-statements/categorize', 'POST', { lineIds: [charge, transfer], counterAccountId: fee().id })
    const linked = (await lines('&status=categorized&sort=date')).items
    await send(`/api/bank-transactions/${linked[0]!.source_id}`, 'DELETE')
    const made = (await send<{ version: number }>(`/api/bank-transactions/${linked[1]!.source_id}`)).body
    await send(`/api/bank-transactions/${linked[1]!.source_id}`, 'PUT', { kind: 'money_out', date: '2026-01-05', accountId: bank.id, counterAccountId: fee().id, amount: 999, version: made.version })
    const now = (await lines('&sort=date')).items
    expect(now.map((line) => [line.status, line.broken, line.source_type])).toEqual([['new', false, null], ['new', false, null], ['new', true, 'bank_transaction']])
    expect(await summary()).toMatchObject({ new: 3, categorized: 0 })
    expect((await send<{ items: BankAccountCard[] }>('/api/banking/accounts')).body.items.find((a) => a.id === bank.id)!.new_lines).toBe(3)
    // A broken line is categorized anew; clearing it leaves the edited transaction alone.
    expect((await send(`/api/bank-statements/lines/${transfer}/uncategorize`, 'POST')).status).toBe(200)
    expect((await send(`/api/bank-transactions/${linked[1]!.source_id}`)).status).toBe(200)
  })

  it('excludes new lines and brings them back, posting nothing', async () => {
    await commit(MANDIRI)
    const [deposit, charge] = await ids()
    expect((await send('/api/bank-statements/exclude', 'POST', { lineIds: [deposit, charge] })).body).toEqual({ excluded: 2 })
    expect(await summary()).toMatchObject({ new: 1, excluded: 2 })
    expect(await send('/api/bank-statements/categorize', 'POST', { lineIds: [deposit], counterAccountId: fee().id })).toMatchObject({ status: 409 })
    expect(await send('/api/bank-statements/exclude', 'POST', { lineIds: [deposit] })).toMatchObject({ status: 409 })
    expect((await send(`/api/bank-statements/lines/${deposit}/include`, 'POST')).status).toBe(200)
    expect(await send(`/api/bank-statements/lines/${deposit}/include`, 'POST')).toMatchObject({ status: 409 })
    expect(await send(`/api/bank-statements/lines/${deposit}/uncategorize`, 'POST')).toMatchObject({ status: 409 })
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM ledger_entries').one().n).toBe(0))
  })
})

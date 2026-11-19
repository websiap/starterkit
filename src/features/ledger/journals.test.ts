import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal, JournalSummary, SourceEntry } from './contract'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string
let cash: Account
let bank: Account
let equity: Account
let expense: Account

type Body = { error?: string; field?: string; journal?: Journal }
async function send(path: string, method: string, body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<Body>() }
}
const line = (account: Account, debit: number, credit: number, memo = '') => ({ accountId: account.id, debit, credit, memo })
const form = (over: Record<string, unknown> = {}) => ({ number: '', date: '2026-11-10', reference: 'BKM-1', memo: 'Setoran modal', status: 'posted', lines: [line(cash, 1000, 0), line(equity, 0, 1000)], ...over })
const create = async (over: Record<string, unknown> = {}) => {
  const result = await send('/api/ledger/journals', 'POST', form(over))
  expect(result.status, JSON.stringify(result.body)).toBe(201)
  return result.body.journal!
}
const entries = async (id: number) => (await (await call(`/api/ledger/entries?type=journal&id=${id}`, { cookie })).json<{ items: SourceEntry[] }>()).items
const entryCount = () => runInDurableObject(db(), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM ledger_entries').one().n)
const journalCount = () => runInDurableObject(db(), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM journals').one().n)
const lock = (date: string) => runInDurableObject(db(), (_, state) => { state.storage.sql.exec('UPDATE ledger_books SET lock_date = ?', date) })

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  bank = list.find((a) => a.type === 'bank')!
  equity = list.find((a) => a.system_key === 'opening_equity')!
  expense = list.find((a) => a.type === 'expense')!
})

describe('journals', () => {
  it('posts a balanced journal with the next number, its lines, and its entries', async () => {
    const journal = await create()
    expect(journal).toMatchObject({ number: 'JU-00001', status: 'posted', total: 1000, currency_code: 'IDR', version: 1, created_by_name: expect.any(String) })
    expect(journal.lines.map((l) => [l.line_no, l.account_code, l.debit, l.credit])).toEqual([[1, cash.code, 1000, 0], [2, equity.code, 0, 1000]])
    expect((await entries(journal.id)).map((e) => [e.account_id, e.debit, e.credit, e.date])).toEqual([[cash.id, 1000, 0, '2026-11-10'], [equity.id, 0, 1000, '2026-11-10']])
    expect((await create()).number).toBe('JU-00002')
  })

  it('AC-F1-01: an unbalanced posted journal is refused with nothing written; as a draft it is saved without entries', async () => {
    const unbalanced = { lines: [line(cash, 1000, 0), line(equity, 0, 900)] }
    const refused = await send('/api/ledger/journals', 'POST', form(unbalanced))
    expect(refused).toMatchObject({ status: 400, body: { field: 'lines', error: expect.stringMatching(/seimbang/) } })
    expect(await journalCount()).toBe(0)

    const draft = await create({ ...unbalanced, status: 'draft' })
    expect(draft).toMatchObject({ status: 'draft', total: 1000 })
    expect(await entries(draft.id)).toEqual([])
    // The refused try did not use a number.
    expect(draft.number).toBe('JU-00001')
  })

  it('refuses one line, an empty or two-sided line, an unknown account, and a taken number', async () => {
    expect((await send('/api/ledger/journals', 'POST', form({ lines: [line(cash, 0, 0)] }))).body.field).toBe('lines.0.debit')
    expect((await send('/api/ledger/journals', 'POST', form({ lines: [line(cash, 1000, 0)] }))).body.field).toBe('lines')
    expect((await send('/api/ledger/journals', 'POST', form({ lines: [line(cash, 5, 5), line(equity, 0, 0)] }))).body.field).toBe('lines.0.credit')
    expect((await send('/api/ledger/journals', 'POST', form({ lines: [line(cash, 5, 0), { accountId: 99_999, debit: 0, credit: 5 }] }))).body.field).toBe('lines.1.accountId')
    await create({ number: 'MEMO-7' })
    expect((await send('/api/ledger/journals', 'POST', form({ number: 'memo-7' }))).body.field).toBe('number')
    expect(await journalCount()).toBe(1)
  })

  it('refuses posting to an inactive or header account on the line, writing nothing', async () => {
    await send(`/api/ledger/accounts/${bank.id}/active`, 'POST', { active: false })
    expect((await send('/api/ledger/journals', 'POST', form({ lines: [line(cash, 5, 0), line(bank, 0, 5)] }))).body).toMatchObject({ field: 'lines.1.accountId' })
    await send('/api/ledger/accounts', 'POST', { code: 'X-1', name: 'Kas Sub', type: 'cash', parentId: cash.id })
    expect((await send('/api/ledger/journals', 'POST', form())).body).toMatchObject({ field: 'lines.0.accountId' })
    expect(await journalCount()).toBe(0)
    // A draft may still name them.
    expect((await send('/api/ledger/journals', 'POST', form({ status: 'draft' }))).status).toBe(201)
  })

  it('AC-F1-02: editing a posted journal replaces its entries; saving it as a draft removes them', async () => {
    const journal = await create()
    const edited = await send(`/api/ledger/journals/${journal.id}`, 'PUT', form({ version: 1, date: '2026-11-12', lines: [line(expense, 300, 0), line(cash, 0, 300)] }))
    expect(edited).toMatchObject({ status: 200, body: { journal: { number: 'JU-00001', version: 2, total: 300, date: '2026-11-12' } } })
    expect((await entries(journal.id)).map((e) => [e.account_id, e.debit, e.credit, e.date])).toEqual([[expense.id, 300, 0, '2026-11-12'], [cash.id, 0, 300, '2026-11-12']])
    expect(await entryCount()).toBe(2)

    await send(`/api/ledger/journals/${journal.id}`, 'PUT', form({ version: 2, status: 'draft' }))
    expect(await entryCount()).toBe(0)
  })

  it('AC-F1-08: two saves with the same version: the second gets 409', async () => {
    const journal = await create()
    expect((await send(`/api/ledger/journals/${journal.id}`, 'PUT', form({ version: 1, memo: 'Pertama' }))).status).toBe(200)
    expect((await send(`/api/ledger/journals/${journal.id}`, 'PUT', form({ version: 1, memo: 'Kedua' }))).status).toBe(409)
    expect((await (await call(`/api/ledger/journals/${journal.id}`, { cookie })).json<Journal>()).memo).toBe('Pertama')
    expect((await send(`/api/ledger/journals/${journal.id}`, 'PUT', form())).status).toBe(400)
  })

  it('AC-F1-03: deleting a posted journal removes its entries; a locked one cannot be deleted or edited', async () => {
    const early = await create({ date: '2026-11-03' })
    const late = await create({ date: '2026-11-20' })
    expect((await send(`/api/ledger/journals/${late.id}`, 'DELETE')).status).toBe(200)
    expect(await entries(late.id)).toEqual([])
    expect((await send(`/api/ledger/journals/${late.id}`, 'DELETE')).status).toBe(404)

    await lock('2026-11-05')
    expect((await send(`/api/ledger/journals/${early.id}`, 'DELETE')).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${early.id}`, 'PUT', form({ version: 1, date: '2026-11-25' }))).body.field).toBe('date')
    expect((await send('/api/ledger/journals', 'POST', form({ date: '2026-11-05', status: 'draft' }))).body.field).toBe('date')
    expect((await send('/api/ledger/journals', 'POST', form({ date: '2026-10-31' }))).body.field).toBe('date')
    expect(await entries(early.id)).toHaveLength(2)
  })

  it('lists journals newest first, with search, status, and period filters', async () => {
    await create({ date: '2026-11-02', reference: 'BKM-1' })
    await create({ date: '2026-11-15', reference: 'SEWA', memo: 'Bayar sewa', status: 'draft' })
    await create({ date: '2026-11-09', reference: 'BKM-2' })
    const list = async (query: string) => (await (await call(`/api/ledger/journals${query}`, { cookie })).json<ListPage<JournalSummary>>())
    expect((await list('')).items.map((j) => j.date)).toEqual(['2026-11-15', '2026-11-09', '2026-11-02'])
    expect((await list('?q=sewa')).items.map((j) => j.reference)).toEqual(['SEWA'])
    expect((await list('?status=draft')).total).toBe(1)
    expect((await list('?from=2026-11-05&to=2026-11-10')).items.map((j) => j.reference)).toEqual(['BKM-2'])
  })
})

describe('receivables and payables', () => {
  it('refuses a receivable or payable account in a manual journal, even as a draft', async () => {
    const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
    for (const type of ['accounts-receivable', 'accounts-payable']) {
      const account = list.find((a) => a.type === type)!
      for (const status of ['posted', 'draft']) {
        const result = await send('/api/ledger/journals', 'POST', form({ status, lines: [line(cash, 1000, 0), line(account, 0, 1000)] }))
        expect(result, `${type} ${status}`).toMatchObject({ status: 400, body: { field: 'lines.1.accountId' } })
      }
    }
    expect(await journalCount()).toBe(0)
  })
})

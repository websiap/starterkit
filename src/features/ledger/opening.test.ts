import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, JournalSummary, OpeningBalances } from './contract'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string
let cash: Account
let bank: Account
let loan: Account
let equity: Account
let capital: Account

const get = async () => (await call('/api/ledger/opening-balances', { cookie })).json<OpeningBalances>()
async function save(version: number | null, lines: { accountId: number; debit?: number; credit?: number }[]) {
  const response = await call('/api/ledger/opening-balances', { method: 'PUT', cookie, body: { version, lines } })
  return { status: response.status, body: await response.json<OpeningBalances & { error?: string; field?: string }>() }
}
type Entry = { account_id: number; debit: number; credit: number; date: string }
const entries = () => runInDurableObject(db(), (_, state) =>
  state.storage.sql.exec<Entry>("SELECT account_id, debit, credit, date FROM ledger_entries WHERE source_type = 'opening' ORDER BY line_no").toArray())
const totals = () => runInDurableObject(db(), (_, state) => state.storage.sql.exec<{ debit: number; credit: number }>('SELECT sum(debit) AS debit, sum(credit) AS credit FROM ledger_entries').one())

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  bank = list.find((a) => a.type === 'bank')!
  loan = list.find((a) => a.type === 'long-term-liability' || a.type === 'other-current-liability')!
  equity = list.find((a) => a.system_key === 'opening_equity')!
  capital = list.find((a) => a.type === 'equity' && !a.system_key)!
})

describe('opening balances', () => {
  it('start empty, dated on the books start', async () => {
    expect(await get()).toMatchObject({ date: '2026-11-01', journalId: null, version: null, lines: [], equityAccountId: equity.id })
  })

  it('AC-F1-05: an unbalanced set puts the difference on Ekuitas Saldo Awal, and the books balance', async () => {
    const saved = await save(null, [{ accountId: cash.id, debit: 5_000_000 }, { accountId: bank.id, debit: 20_000_000 }, { accountId: loan.id, credit: 10_000_000 }])
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ version: 1, lines: [{ accountId: cash.id, debit: 5_000_000, credit: 0 }, { accountId: bank.id, debit: 20_000_000, credit: 0 }, { accountId: loan.id, debit: 0, credit: 10_000_000 }] })
    expect((await entries()).map((e) => [e.account_id, e.debit, e.credit, e.date])).toEqual([
      [cash.id, 5_000_000, 0, '2026-11-01'], [bank.id, 20_000_000, 0, '2026-11-01'], [loan.id, 0, 10_000_000, '2026-11-01'], [equity.id, 0, 15_000_000, '2026-11-01'],
    ])
    const sums = await totals()
    expect(sums.debit).toBe(sums.credit)
  })

  it('re-saving replaces every line; a balanced set has no difference line; empty removes it', async () => {
    await save(null, [{ accountId: cash.id, debit: 100 }])
    const again = await save(1, [{ accountId: bank.id, debit: 700 }, { accountId: capital.id, credit: 700 }])
    expect(again.body).toMatchObject({ version: 2, lines: [{ accountId: bank.id }, { accountId: capital.id }] })
    expect((await entries()).map((e) => e.account_id)).toEqual([bank.id, capital.id])
    // More credit than debit: the difference is a debit on Ekuitas Saldo Awal.
    await save(2, [{ accountId: loan.id, credit: 300 }])
    expect((await entries()).map((e) => [e.account_id, e.debit, e.credit])).toEqual([[loan.id, 0, 300], [equity.id, 300, 0]])

    const cleared = await save(3, [])
    expect(cleared.body).toMatchObject({ journalId: null, version: null, lines: [] })
    expect(await entries()).toEqual([])
  })

  it('refuses a stale version, a locked start date, a header account, both sides, the equity account, and a repeated account', async () => {
    await save(null, [{ accountId: cash.id, debit: 100 }])
    expect((await save(null, [{ accountId: cash.id, debit: 200 }])).status).toBe(409)
    expect((await save(1, [{ accountId: cash.id, debit: 5, credit: 5 }])).body.field).toBe('lines.0.credit')
    expect((await save(1, [{ accountId: equity.id, debit: 5 }])).body.field).toBe('lines.0.accountId')
    expect((await save(1, [{ accountId: cash.id, debit: 5 }, { accountId: cash.id, debit: 5 }])).body.field).toBe('lines.1.accountId')
    await call('/api/ledger/accounts', { method: 'POST', cookie, body: { code: 'X-1', name: 'Bank Sub', type: 'bank', parentId: bank.id } })
    expect((await save(1, [{ accountId: bank.id, debit: 5 }])).body.field).toBe('lines.0.accountId')

    await runInDurableObject(db(), (_, state) => { state.storage.sql.exec("UPDATE ledger_books SET lock_date = '2026-11-01'") })
    expect((await save(1, [{ accountId: cash.id, debit: 300 }])).body.field).toBe('date')
    expect((await entries()).map((e) => e.debit + e.credit)).toEqual([100, 100])
  })

  it('is not a manual journal: not listed, not editable as one', async () => {
    const { body } = await save(null, [{ accountId: cash.id, debit: 100 }])
    const list = await (await call('/api/ledger/journals', { cookie })).json<ListPage<JournalSummary>>()
    expect(list.total).toBe(0)
    expect((await call(`/api/ledger/journals/${body.journalId}`, { cookie })).status).toBe(404)
    expect((await call(`/api/ledger/journals/${body.journalId}`, { method: 'DELETE', cookie })).status).toBe(404)
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, Journal, LockState } from './contract'

let cookie: string
let cash: Account
let equity: Account

async function send(path: string, method: string, body?: unknown, as = cookie) {
  const response = await call(path, { method, cookie: as, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<{ error?: string; field?: string; journal?: Journal } & Partial<LockState>>() }
}
const setLock = (date: string | null, reason = '', as = cookie) => send('/api/admin/ledger/lock-date', 'PUT', { date, reason }, as)
const journal = (date: string, status = 'posted', version?: number) =>
  ({ date, status, ...(version ? { version } : {}), lines: [{ accountId: cash.id, debit: 100, credit: 0 }, { accountId: equity.id, debit: 0, credit: 100 }] })

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  const list = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  cash = list.find((a) => a.type === 'cash')!
  equity = list.find((a) => a.system_key === 'opening_equity')!
})

describe('lock date', () => {
  it('is set by admins only, recorded with who and why; moving it earlier or removing it needs a reason', async () => {
    const member = await accountSession(cookie, 'staf')
    expect((await setLock('2026-01-31', '', member)).status).toBe(403)

    expect(await setLock('2026-01-31')).toMatchObject({ status: 200, body: { lock_date: '2026-01-31' } })
    expect((await setLock('2026-02-28')).body.lock_date).toBe('2026-02-28')
    expect((await setLock('2026-01-15')).body).toMatchObject({ field: 'reason' })
    expect((await setLock(null)).body).toMatchObject({ field: 'reason' })
    expect((await setLock('2026-02-28')).body).toMatchObject({ field: 'date' })
    expect((await setLock('2999-01-01')).body).toMatchObject({ field: 'date' })
    const opened = await setLock(null, 'Koreksi faktur Januari')
    expect(opened.body.lock_date).toBeNull()
    expect(opened.body.history!.map((h) => [h.old_date, h.new_date, h.reason, h.changed_by_name])).toEqual([
      ['2026-02-28', null, 'Koreksi faktur Januari', expect.any(String)],
      ['2026-01-31', '2026-02-28', '', expect.any(String)],
      [null, '2026-01-31', '', expect.any(String)],
    ])
    const books = await (await call('/api/ledger/books', { cookie })).json<{ books: { lock_date: string | null } }>()
    expect(books.books.lock_date).toBeNull()
  })

  it('every write path refuses dates on or before it: create, edit from or to it, delete, drafts, opening balances', async () => {
    const before = (await send('/api/ledger/journals', 'POST', journal('2026-01-20'))).body.journal!
    const draft = (await send('/api/ledger/journals', 'POST', journal('2026-01-25', 'draft'))).body.journal!
    const after = (await send('/api/ledger/journals', 'POST', journal('2026-02-10'))).body.journal!
    expect((await send('/api/ledger/opening-balances', 'PUT', { version: null, lines: [{ accountId: cash.id, debit: 50 }] })).status).toBe(200)
    await setLock('2026-01-31')

    expect((await send('/api/ledger/journals', 'POST', journal('2026-01-31'))).body.field).toBe('date')
    expect((await send('/api/ledger/journals', 'POST', journal('2026-01-31', 'draft'))).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${before.id}`, 'PUT', journal('2026-02-15', 'posted', 1))).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${draft.id}`, 'PUT', journal('2026-01-25', 'posted', 1))).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${after.id}`, 'PUT', journal('2026-01-30', 'posted', 1))).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${before.id}`, 'DELETE')).body.field).toBe('date')
    expect((await send(`/api/ledger/journals/${draft.id}`, 'DELETE')).body.field).toBe('date')
    expect((await send('/api/ledger/opening-balances', 'PUT', { version: 1, lines: [] })).body.field).toBe('date')

    // After the lock date everything still works.
    expect((await send(`/api/ledger/journals/${after.id}`, 'PUT', journal('2026-02-11', 'posted', 1))).status).toBe(200)
    expect((await send('/api/ledger/journals', 'POST', journal('2026-02-01'))).status).toBe(201)

    // Opened again (with a reason), the old journal can change.
    await setLock(null, 'Salah input')
    expect((await send(`/api/ledger/journals/${before.id}`, 'DELETE')).status).toBe(200)
  })
})

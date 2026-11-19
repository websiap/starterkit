import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, BooksState, SearchHit } from './contract'

let cookie: string
const update = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta' }
const put = async (body: Record<string, unknown>, as = cookie) => {
  const response = await call('/api/admin/ledger/books', { method: 'PUT', cookie: as, body })
  return { status: response.status, body: await response.json<BooksState & { field?: string }>() }
}
const accounts = async () => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: { ...update, template: 'jasa' } })).status).toBe(201)
})

describe('books settings', () => {
  it('AC-F0-06: the base currency and start date change only while nothing is recorded; the fiscal month and time zone always', async () => {
    const member = await accountSession(cookie, 'staf')
    expect((await put({ ...update, baseCurrency: 'USD' }, member)).status).toBe(403)

    const changed = await put({ ...update, baseCurrency: 'USD', booksStartDate: '2026-02-01' })
    expect(changed).toMatchObject({ status: 200, body: { inUse: false, books: { base_currency: 'USD', books_start_date: '2026-02-01' } } })
    expect(changed.body.currencies.find((c) => c.code === 'USD')?.active).toBe(true)
    await put(update)

    // A draft is enough to keep them.
    const [cash, other] = (await accounts()).filter((a) => a.type === 'cash' || a.type === 'expense')
    expect((await call('/api/ledger/journals', { method: 'POST', cookie, body: { date: '2026-01-05', status: 'draft', lines: [{ accountId: cash!.id, debit: 1, credit: 0 }, { accountId: other!.id, debit: 0, credit: 1 }] } })).status).toBe(201)
    expect((await put({ ...update, baseCurrency: 'USD' })).body).toMatchObject({ field: 'baseCurrency' })
    expect((await put({ ...update, booksStartDate: '2025-12-01' })).body).toMatchObject({ field: 'booksStartDate' })
    expect((await put({ ...update, fiscalStartMonth: 7, timezone: 'Asia/Makassar' })).body).toMatchObject({ inUse: true, books: { fiscal_start_month: 7, timezone: 'Asia/Makassar', base_currency: 'IDR' } })
    expect((await put({ ...update, timezone: 'Mars/Base' })).body.field).toBe('timezone')
  })
})

describe('palette search', () => {
  it('finds accounts by code or name and journals by number or reference', async () => {
    const [cash, other] = (await accounts()).filter((a) => a.type === 'cash' || a.type === 'expense')
    await call('/api/ledger/journals', { method: 'POST', cookie, body: { date: '2026-01-05', reference: 'NOTA-77', status: 'posted', lines: [{ accountId: cash!.id, debit: 1, credit: 0 }, { accountId: other!.id, debit: 0, credit: 1 }] } })
    const search = async (q: string) => (await (await call(`/api/ledger/search?q=${encodeURIComponent(q)}`, { cookie })).json<{ items: SearchHit[] }>()).items
    expect((await search(cash!.code)).map((hit) => [hit.kind, hit.id])).toContainEqual(['account', cash!.id])
    expect((await search(cash!.name.toLowerCase())).some((hit) => hit.id === cash!.id)).toBe(true)
    expect((await search('ju-0000')).map((hit) => [hit.kind, hit.label])).toEqual([['journal', 'JU-00001']])
    expect((await search('nota-77')).map((hit) => hit.kind)).toEqual(['journal'])
    expect(await search('%')).toEqual([])
    expect(await search('')).toEqual([])
  })
})

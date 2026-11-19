import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Books, BooksState } from '@/features/ledger/contract'
import { SYSTEM_KEYS, TEMPLATES, templateAccounts } from '@/features/ledger/templates'
import { accountType } from '@/features/ledger/account-types'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
const db = () => env.DB.get(env.DB.idFromName('main'))
const count = (table: string) => runInDurableObject(db(), (_, state) => state.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)

describe('templates', () => {
  it('use known account types, unique codes, and every system account', () => {
    for (const key of Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[]) {
      const accounts = templateAccounts(key)
      expect(new Set(accounts.map((a) => a.code)).size).toBe(accounts.length)
      for (const account of accounts) expect(accountType(account.type), account.name).toBeDefined()
      expect(accounts.flatMap((a) => a.systemKey ?? []).sort()).toEqual([...SYSTEM_KEYS].sort())
    }
  })
})

describe('ledger setup', () => {
  it('reports no books before setup, with the currencies and today', async () => {
    const { cookie } = await bootstrapAdmin()
    const state = await (await call('/api/ledger/books', { cookie })).json<BooksState>()
    expect(state.books).toBeNull()
    expect(state.currencies.find((c) => c.code === 'IDR')).toMatchObject({ precision: 0, active: false })
    expect(state.today).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('is for admins only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const member = await accountSession(admin, 'staf')
    expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie: member, body: answers })).status).toBe(403)
    expect(await count('ledger_books')).toBe(0)
  })

  it('creates the books, the template accounts with every system account, and activates the base currency, once', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })
    expect(response.status).toBe(201)
    const { books } = await response.json<{ books: Books }>()
    expect(books).toMatchObject({ base_currency: 'IDR', books_start_date: '2026-11-01', fiscal_start_month: 1, timezone: 'Asia/Jakarta', lock_date: null })
    expect(await count('accounts')).toBe(templateAccounts('dagang').length)
    const keys = await runInDurableObject(db(), (_, state) => state.storage.sql.exec<{ system_key: string }>('SELECT system_key FROM accounts WHERE system_key IS NOT NULL ORDER BY system_key').toArray().map((r) => r.system_key))
    expect(keys).toEqual([...SYSTEM_KEYS].sort())
    const state = await (await call('/api/ledger/books', { cookie })).json<BooksState>()
    expect(state.currencies.find((c) => c.code === 'IDR')?.active).toBe(true)

    const again = await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: { ...answers, template: 'jasa' } })
    expect(again.status).toBe(409)
    expect(await count('accounts')).toBe(templateAccounts('dagang').length)
  })

  it('refuses invalid answers with the field, writing nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const [body, field] of [
      [{ ...answers, booksStartDate: '2026-02-30' }, 'booksStartDate'],
      [{ ...answers, baseCurrency: 'XXX' }, 'baseCurrency'],
      [{ ...answers, fiscalStartMonth: 13 }, 'fiscalStartMonth'],
      [{ ...answers, timezone: 'Mars/Base' }, 'timezone'],
      [{ ...answers, template: 'pabrik' }, 'template'],
    ] as const) {
      const response = await call('/api/admin/ledger/setup', { method: 'POST', cookie, body })
      expect(response.status).toBe(400)
      expect((await response.json<{ field?: string }>()).field).toBe(field)
    }
    expect(await count('ledger_books')).toBe(0)
    expect(await count('accounts')).toBe(0)
  })
})

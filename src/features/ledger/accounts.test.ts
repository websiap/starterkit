import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account, AccountEntries } from './contract'
import { postEntries } from './posting'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string

type Body = { error?: string; field?: string; confirm?: boolean; account?: Account }
async function send(path: string, method: string, body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<Body>() }
}
const accounts = async () => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
const byCode = async (code: string) => (await accounts()).find((a) => a.code === code)!
const form = (account: Account, over: Record<string, unknown> = {}) =>
  ({ code: account.code, name: account.name, type: account.type, parentId: account.parent_id, description: account.description, version: account.version, ...over })

/** Posts `amount` from account `debit` to account `credit` as journal `id`, dated in the books. */
const post = (id: number, debit: number, credit: number, amount: number, date = '2026-11-10') => runInDurableObject(db(), (_, state) =>
  postEntries(state.storage.sql, { type: 'journal', id, date, currency: 'IDR', rate: '1' }, [{ accountId: debit, debit: amount, credit: 0 }, { accountId: credit, debit: 0, credit: amount }]))

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe('accounts', () => {
  it('lists the chart by code with balances, entries, and sub-accounts', async () => {
    const cash = await byCode('1-10001')
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await post(1, cash.id, equity.id, 2_500_000)
    const list = await accounts()
    expect(list.map((a) => a.code)).toEqual([...list.map((a) => a.code)].sort((a, b) => a.localeCompare(b)))
    expect(list.find((a) => a.id === cash.id)).toMatchObject({ balance: 2_500_000, entries: 1, children: 0, active: true })
    expect(list.find((a) => a.id === equity.id)).toMatchObject({ balance: -2_500_000, entries: 1 })
  })

  it('lets members manage the shared chart', async () => {
    cookie = await accountSession(cookie, 'staf')
    expect((await send('/api/ledger/accounts', 'POST', { code: '1-19999', name: 'Kas Kecil', type: 'cash' })).status).toBe(201)
  })

  it('creates an account, refusing a taken code, a name taken under the same parent, and a parent of another root', async () => {
    const cash = await byCode('1-10001')
    const created = await send('/api/ledger/accounts', 'POST', { code: '1-10001-01', name: 'Kas Toko', type: 'cash', parentId: cash.id, description: 'Laci kasir' })
    expect(created.status).toBe(201)
    expect(created.body.account).toMatchObject({ code: '1-10001-01', parent_id: cash.id, description: 'Laci kasir', version: 1 })
    expect((await byCode('1-10001')).children).toBe(1)

    for (const [body, field] of [
      [{ code: '1-10001-01', name: 'Lain', type: 'cash' }, 'code'],
      [{ code: ' 1-10001-01 ', name: 'Lain', type: 'cash' }, 'code'],
      [{ code: '1-10001-02', name: 'kas toko', type: 'cash', parentId: cash.id }, 'name'],
      [{ code: '4-99', name: 'Pendapatan Kas', type: 'income', parentId: cash.id }, 'parentId'],
      [{ code: '1-99', name: 'Yatim', type: 'cash', parentId: 99_999 }, 'parentId'],
      [{ code: 'ada spasi', name: 'X', type: 'cash' }, 'code'],
      [{ code: '1-98', name: 'X', type: 'bukan-tipe' }, 'type'],
    ] as const) {
      const refused = await send('/api/ledger/accounts', 'POST', body)
      expect(refused.status, JSON.stringify(body)).toBe(400)
      expect(refused.body.field).toBe(field)
    }
    // The same name is fine under another parent.
    expect((await send('/api/ledger/accounts', 'POST', { code: '1-10001-03', name: 'Kas Toko', type: 'cash' })).status).toBe(201)
  })

  it('refuses a parent that already has entries (a header account cannot hold entries)', async () => {
    const cash = await byCode('1-10001')
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await post(1, cash.id, equity.id, 100)
    const refused = await send('/api/ledger/accounts', 'POST', { code: '1-10001-01', name: 'Kas Toko', type: 'cash', parentId: cash.id })
    expect(refused).toMatchObject({ status: 400, body: { field: 'parentId' } })
  })

  it('updates an account, refusing a stale version with 409', async () => {
    const cash = await byCode('1-10001')
    const saved = await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(cash, { name: 'Kas Besar' }))
    expect(saved).toMatchObject({ status: 200, body: { account: { name: 'Kas Besar', version: 2 } } })
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(cash, { name: 'Kas Lama' }))).status).toBe(409)
    expect((await byCode('1-10001')).name).toBe('Kas Besar')
    expect((await send('/api/ledger/accounts/99999', 'PUT', form(cash))).status).toBe(404)
  })

  it('refuses a parent that is the account itself or one of its sub-accounts', async () => {
    const cash = await byCode('1-10001')
    const child = (await send('/api/ledger/accounts', 'POST', { code: '1-10001-01', name: 'Kas Toko', type: 'cash', parentId: cash.id })).body.account!
    const grandchild = (await send('/api/ledger/accounts', 'POST', { code: '1-10001-01-1', name: 'Laci', type: 'cash', parentId: child.id })).body.account!
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(cash, { parentId: cash.id }))).body.field).toBe('parentId')
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(await byCode('1-10001'), { parentId: grandchild.id }))).body.field).toBe('parentId')
  })

  it('AC-F1-04: an account with entries cannot be deleted or change root type, but may change type within its root', async () => {
    const cash = await byCode('1-10001')
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await post(1, cash.id, equity.id, 100)
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(cash, { type: 'expense' }))).body).toMatchObject({ field: 'type' })
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(cash, { type: 'bank' }))).status).toBe(200)
  })

  it('AC-F1-04: a system account cannot be deactivated, deleted, or change type; it can be renamed', async () => {
    const receivable = (await accounts()).find((a) => a.system_key === 'receivable')!
    expect((await send(`/api/ledger/accounts/${receivable.id}/active`, 'POST', { active: false, confirm: true })).status).toBe(400)
    expect((await send(`/api/ledger/accounts/${receivable.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/ledger/accounts/${receivable.id}`, 'PUT', form(receivable, { type: 'other-current-asset' }))).body.field).toBe('type')
    expect((await send(`/api/ledger/accounts/${receivable.id}`, 'PUT', form(receivable, { name: 'Piutang Dagang' }))).status).toBe(200)
    expect((await byCode(receivable.code)).active).toBe(true)
  })

  it('an account with sub-accounts cannot be deleted or change root type', async () => {
    const cash = await byCode('1-10001')
    await send('/api/ledger/accounts', 'POST', { code: '1-10001-01', name: 'Kas Toko', type: 'cash', parentId: cash.id })
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/ledger/accounts/${cash.id}`, 'PUT', form(await byCode('1-10001'), { type: 'expense' }))).body.field).toBe('type')
  })

  it('deletes an unused account', async () => {
    const created = (await send('/api/ledger/accounts', 'POST', { code: '6-99', name: 'Beban Coba', type: 'expense' })).body.account!
    expect((await send(`/api/ledger/accounts/${created.id}`, 'DELETE')).status).toBe(200)
    expect((await send(`/api/ledger/accounts/${created.id}`, 'DELETE')).status).toBe(404)
    expect((await accounts()).some((a) => a.id === created.id)).toBe(false)
  })

  it('deactivating an account with a balance asks for confirmation; one without does not', async () => {
    const cash = await byCode('1-10001')
    const bank = (await accounts()).find((a) => a.type === 'bank')!
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await post(1, cash.id, equity.id, 100)
    expect(await send(`/api/ledger/accounts/${cash.id}/active`, 'POST', { active: false })).toMatchObject({ status: 409, body: { confirm: true } })
    expect((await byCode('1-10001')).active).toBe(true)
    expect((await send(`/api/ledger/accounts/${cash.id}/active`, 'POST', { active: false, confirm: true })).body.account?.active).toBe(false)
    expect((await send(`/api/ledger/accounts/${bank.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect((await send(`/api/ledger/accounts/${cash.id}/active`, 'POST', { active: true })).body.account?.active).toBe(true)
  })

  it('lists an account\'s entries in a period with the opening, running, and closing balances, paginated', async () => {
    const cash = await byCode('1-10001')
    const equity = (await accounts()).find((a) => a.system_key === 'opening_equity')!
    await post(1, cash.id, equity.id, 1000, '2026-11-02')
    await post(2, cash.id, equity.id, 200, '2026-11-05')
    await post(3, equity.id, cash.id, 50, '2026-11-06')
    await post(4, cash.id, equity.id, 7, '2026-11-20')
    const response = await call(`/api/ledger/accounts/${cash.id}/entries?from=2026-11-03&to=2026-11-10&size=1`, { cookie })
    const page = await response.json<AccountEntries>()
    expect(page).toMatchObject({ opening: 1000, closing: 1150, total: 2, page: 1, size: 1 })
    expect(page.items.map((e) => [e.date, e.debit, e.credit, e.balance, e.source_id])).toEqual([['2026-11-05', 200, 0, 1200, 2]])
    const second = await (await call(`/api/ledger/accounts/${cash.id}/entries?from=2026-11-03&to=2026-11-10&size=1&page=2`, { cookie })).json<AccountEntries>()
    expect(second.items.map((e) => e.balance)).toEqual([1150])
    const all = await (await call(`/api/ledger/accounts/${cash.id}/entries`, { cookie })).json<AccountEntries>()
    expect(all).toMatchObject({ opening: 0, closing: 1157, total: 4 })
    expect((await call(`/api/ledger/accounts/${cash.id}/entries?from=2026-12-01&to=2026-11-01`, { cookie })).status).toBe(400)
    expect((await call('/api/ledger/accounts/99999/entries', { cookie })).status).toBe(404)
  })
})

import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import { postEntries } from '@/features/ledger/posting'
import type { Contact, ContactHit, ContactSummary } from './contract'

const db = () => env.DB.get(env.DB.idFromName('main'))
let cookie: string

type Body = { error?: string; field?: string; confirm?: boolean; contact?: Contact; deleted?: boolean }
async function send(path: string, method: string, body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<Body>() }
}
const list = async (query = '') => (await (await call(`/api/contacts${query}`, { cookie })).json<{ items: ContactSummary[]; total: number }>())
const create = (over: Record<string, unknown> = {}) => send('/api/contacts', 'POST', { kind: 'customer', displayName: 'Toko Maju', ...over })
const account = async (key: string) => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items.find((a) => a.system_key === key)!

/** Posts `amount` between two accounts as journal `id`; the receivable or payable line carries the contact. */
const post = (id: number, debit: number, credit: number, amount: number, contactId: number | null, date = '2026-11-10') => runInDurableObject(db(), (_, state) =>
  postEntries(state.storage.sql, { type: 'journal', id, date, currency: 'IDR', rate: '1' }, [
    { accountId: debit, debit: amount, credit: 0, contactId }, { accountId: credit, debit: 0, credit: amount, contactId },
  ]))

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe('contacts', () => {
  it('creates, reads, and lists contacts for every signed-in account', async () => {
    cookie = await accountSession(cookie, 'staf')
    const created = await create({ displayName: 'Toko Maju', companyName: 'PT Maju Jaya', email: 'beli@maju.test', phone: '+62 812-3456-7890', npwp: '01.234.567.8-901.000', paymentTermsDays: 30, creditLimit: 5_000_000 })
    expect(created.status).toBe(201)
    expect(created.body.contact).toMatchObject({ kind: 'customer', display_name: 'Toko Maju', npwp: '012345678901000', payment_terms_days: 30, credit_limit: 5_000_000, active: true, balance: 0, used: 0, last_activity: null, version: 1 })
    const id = created.body.contact!.id
    expect((await (await call(`/api/contacts/${id}`, { cookie })).json<Contact>()).company_name).toBe('PT Maju Jaya')
    expect((await call('/api/contacts/9999', { cookie })).status).toBe(404)
    await create({ kind: 'vendor', displayName: 'CV Sumber' })
    expect((await list()).total).toBe(2)
    expect((await list('?kind=vendor')).items.map((c) => c.display_name)).toEqual(['CV Sumber'])
    expect((await list('?q=maju')).items.map((c) => c.display_name)).toEqual(['Toko Maju'])
  })

  it('validates fields and names the field', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ displayName: '  ' }, 'displayName'], [{ kind: 'staff' }, 'kind'], [{ email: 'bukan-email' }, 'email'], [{ phone: 'abc' }, 'phone'],
      [{ whatsapp: '123' }, 'whatsapp'], [{ npwp: '123' }, 'npwp'], [{ paymentTermsDays: -1 }, 'paymentTermsDays'], [{ creditLimit: 1.5 }, 'creditLimit'], [{ currencyCode: 'idr' }, 'currencyCode'],
    ]
    for (const [over, field] of cases) expect(await create(over), field).toMatchObject({ status: 400, body: { field } })
    expect(await create({ currencyCode: 'XXX' })).toMatchObject({ status: 400, body: { field: 'currencyCode' } })
    expect((await list()).total).toBe(0)
  })

  it('keeps a display name unique per kind, ignoring case', async () => {
    expect((await create()).status).toBe(201)
    expect(await create({ displayName: 'TOKO maju' })).toMatchObject({ status: 409, body: { field: 'displayName' } })
    expect((await create({ kind: 'vendor' })).status).toBe(201)
  })

  it('updates with the version, refusing a stale one and a change of kind', async () => {
    const { contact } = (await create()).body
    const form = (over: Record<string, unknown> = {}) => ({ kind: 'customer', displayName: 'Toko Maju Baru', version: contact!.version, ...over })
    const saved = await send(`/api/contacts/${contact!.id}`, 'PUT', form())
    expect(saved.body.contact).toMatchObject({ display_name: 'Toko Maju Baru', version: 2 })
    expect((await send(`/api/contacts/${contact!.id}`, 'PUT', form())).status).toBe(409)
    expect(await send(`/api/contacts/${contact!.id}`, 'PUT', form({ kind: 'vendor', version: 2 }))).toMatchObject({ status: 400, body: { field: 'kind' } })
    expect((await send('/api/contacts/9999', 'PUT', form())).status).toBe(404)
  })

  it('computes balances from entries: receivable for customers, payable for vendors', async () => {
    const receivable = await account('receivable')
    const payable = await account('payable')
    const income = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items.find((a) => a.type === 'income')!
    const cash = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items.find((a) => a.type === 'cash')!
    const customer = (await create()).body.contact!
    const vendor = (await create({ kind: 'vendor', displayName: 'CV Sumber' })).body.contact!
    await post(1, receivable.id, income.id, 1_500_000, customer.id, '2026-11-05')
    await post(2, cash.id, receivable.id, 400_000, customer.id, '2026-11-12')
    await post(3, cash.id, payable.id, 700_000, vendor.id, '2026-11-08')
    expect((await list()).items.map((c) => [c.display_name, c.balance])).toEqual([['CV Sumber', 700_000], ['Toko Maju', 1_100_000]])
    expect((await send(`/api/contacts/${customer.id}`, 'PUT', { kind: 'customer', displayName: 'Toko Maju', version: 1 })).body.contact).toMatchObject({ balance: 1_100_000, last_activity: '2026-11-12', used: 4 })
  })

  it('deletes an unused contact and only deactivates a used one', async () => {
    const receivable = await account('receivable')
    const income = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items.find((a) => a.type === 'income')!
    const unused = (await create({ displayName: 'Tanpa Transaksi' })).body.contact!
    expect((await send(`/api/contacts/${unused.id}`, 'DELETE')).body.deleted).toBe(true)
    expect((await send(`/api/contacts/${unused.id}`, 'DELETE')).status).toBe(404)

    const used = (await create()).body.contact!
    await post(1, receivable.id, income.id, 250_000, used.id)
    expect(await send(`/api/contacts/${used.id}`, 'DELETE')).toMatchObject({ status: 400 })
    // A balance needs a confirmation to deactivate.
    expect(await send(`/api/contacts/${used.id}/active`, 'POST', { active: false })).toMatchObject({ status: 409, body: { confirm: true } })
    const off = await send(`/api/contacts/${used.id}/active`, 'POST', { active: false, confirm: true })
    expect(off.body.contact).toMatchObject({ active: false, version: 2 })
    expect((await send(`/api/contacts/${used.id}/active`, 'POST', { active: true })).body.contact?.active).toBe(true)
    expect((await send(`/api/contacts/${used.id}/active`, 'POST', { active: 'x' })).status).toBe(400)
    // A contact only mentioned by a draft journal line is used too.
    const drafted = (await create({ displayName: 'Dalam Draf' })).body.contact!
    await runInDurableObject(db(), (_, state) => {
      const sql = state.storage.sql
      const { id } = sql.exec<{ id: number }>("INSERT INTO journals (number, date, currency_code, status) VALUES ('D-1', '2026-11-10', 'IDR', 'draft') RETURNING id").one()
      sql.exec('INSERT INTO journal_lines (journal_id, line_no, account_id, contact_id, debit) VALUES (?, 1, ?, ?, 1)', id, receivable.id, drafted.id)
    })
    expect((await send(`/api/contacts/${drafted.id}`, 'DELETE')).status).toBe(400)
  })

  it('pairs a customer with a vendor both ways and releases the pair', async () => {
    const customer = (await create()).body.contact!
    const vendor = (await create({ kind: 'vendor', pairId: customer.id })).body.contact!
    expect(vendor.pair_id).toBe(customer.id)
    expect((await (await call(`/api/contacts/${customer.id}`, { cookie })).json<Contact>())).toMatchObject({ pair_id: vendor.id, pair_name: 'Toko Maju' })
    expect(await create({ kind: 'vendor', displayName: 'Lain', pairId: customer.id })).toMatchObject({ status: 409, body: { field: 'pairId' } })
    expect(await create({ displayName: 'Sesama', pairId: customer.id })).toMatchObject({ status: 400, body: { field: 'pairId' } })
    expect(await create({ kind: 'vendor', displayName: 'Hantu', pairId: 9999 })).toMatchObject({ status: 400, body: { field: 'pairId' } })
    await send(`/api/contacts/${vendor.id}`, 'PUT', { kind: 'vendor', displayName: 'Toko Maju', pairId: null, version: vendor.version })
    expect((await (await call(`/api/contacts/${customer.id}`, { cookie })).json<Contact>()).pair_id).toBeNull()
    // Deleting a paired contact frees the other.
    await send(`/api/contacts/${vendor.id}`, 'PUT', { kind: 'vendor', displayName: 'Toko Maju', pairId: customer.id, version: 2 })
    await send(`/api/contacts/${vendor.id}`, 'DELETE')
    expect((await (await call(`/api/contacts/${customer.id}`, { cookie })).json<Contact>()).pair_id).toBeNull()
  })

  it('searches by name, company, phone, or email, active ones first, optionally by kind', async () => {
    await create({ displayName: 'Andi', phone: '0812-555-111' })
    await create({ kind: 'vendor', displayName: 'Andika Supply', companyName: 'PT Andika' })
    const off = (await create({ displayName: 'Andri Lama' })).body.contact!
    await send(`/api/contacts/${off.id}/active`, 'POST', { active: false })
    const hits = async (query: string) => (await (await call(`/api/contacts/search?q=${encodeURIComponent(query)}`, { cookie })).json<{ items: ContactHit[] }>()).items
    expect((await hits('and')).map((h) => h.label)).toEqual(['Andi', 'Andika Supply', 'Andri Lama'])
    expect((await hits('555')).map((h) => h.label)).toEqual(['Andi'])
    expect((await hits('%')).length).toBe(0)
    expect((await (await call('/api/contacts/search?q=and&kind=vendor', { cookie })).json<{ items: ContactHit[] }>()).items.map((h) => h.label)).toEqual(['Andika Supply'])
    expect((await hits('')).length).toBe(0)
  })
})

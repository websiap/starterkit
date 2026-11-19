import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import { LedgerError, postEntries } from '@/features/ledger/posting'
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
    // A picker that has just opened asks for one kind with nothing typed: it gets the first few, the palette gets none.
    expect((await (await call('/api/contacts/search?q=&kind=customer', { cookie })).json<{ items: ContactHit[] }>()).items.map((h) => h.label)).toEqual(['Andi', 'Andri Lama'])
  })

  it('lists customers and vendors apart and shows a contact\'s entries', async () => {
    const receivable = await account('receivable')
    const income = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items.find((a) => a.type === 'income')!
    const customer = (await create()).body.contact!
    await create({ kind: 'vendor', displayName: 'CV Sumber' })
    expect((await (await call('/api/customers', { cookie })).json<{ items: ContactSummary[] }>()).items.map((c) => c.display_name)).toEqual(['Toko Maju'])
    expect((await (await call('/api/vendors?q=sumber', { cookie })).json<{ items: ContactSummary[] }>()).items.map((c) => c.display_name)).toEqual(['CV Sumber'])
    expect((await (await call('/api/vendors?q=maju', { cookie })).json<{ total: number }>()).total).toBe(0)
    await post(1, receivable.id, income.id, 300_000, customer.id, '2026-11-03')
    await post(2, receivable.id, income.id, 100_000, customer.id, '2026-11-09')
    const entries = await (await call(`/api/contacts/${customer.id}/entries`, { cookie })).json<{ items: { date: string; debit: number; credit: number; account_code: string }[]; total: number }>()
    expect(entries.total).toBe(4)
    expect(entries.items.map((e) => e.date)).toEqual(['2026-11-09', '2026-11-09', '2026-11-03', '2026-11-03'])
    expect((await call('/api/contacts/9999/entries', { cookie })).status).toBe(404)
  })
})

describe('contacts import', () => {
  const rows = (...names: string[]) => names.map((name) => ({ name, company: '', email: '', phone: '', npwp: '', address: '', terms: '' }))
  const preview = async (records: unknown[], kind = 'customer') => (await call('/api/contacts/import/preview', { method: 'POST', cookie, body: { kind, records } })).json<{ issues: { row: number; field?: string; message: string }[] }>()
  const commit = (records: unknown[], kind = 'customer') => call('/api/contacts/import/commit', { method: 'POST', cookie, body: { kind, records } })

  it('adds every valid row and reads blank terms as 0 days', async () => {
    const records = [{ ...rows('Budi')[0]!, email: 'budi@x.test', phone: '0812 111 222', terms: '14', npwp: '01.234.567.8-901.000' }, ...rows('Sari')]
    expect((await preview(records)).issues).toEqual([])
    const response = await commit(records)
    expect(await response.json()).toEqual({ created: 2 })
    expect((await list('?sort=name')).items.map((c) => c.display_name)).toEqual(['Budi', 'Sari'])
    const budi = (await list('?q=budi')).items[0]!
    expect(await (await call(`/api/contacts/${budi.id}`, { cookie })).json()).toMatchObject({ payment_terms_days: 14, npwp: '012345678901000', kind: 'customer' })
  })

  it('commits nothing when one of 1,000 rows has a bad email, and names the row (AC-F2-04)', async () => {
    const records = Array.from({ length: 1000 }, (_, i) => ({ ...rows(`Kontak ${i}`)[0]!, email: i === 640 ? 'rusak' : `k${i}@x.test` }))
    const result = await preview(records)
    expect(result.issues).toEqual([{ row: 640, field: 'email', message: 'Format email tidak valid.' }])
    const response = await commit(records)
    expect(response.status).toBe(400)
    expect((await response.json<{ issues: unknown[] }>()).issues).toHaveLength(1)
    expect((await list()).total).toBe(0)
  })

  it('flags taken and repeated names, bad terms, and too many rows', async () => {
    await create({ displayName: 'Ada' })
    const records = [...rows('ada', 'Baru', 'BARU'), { ...rows('Termin')[0]!, terms: 'dua minggu' }]
    expect((await preview(records)).issues).toEqual([
      { row: 0, field: 'name', message: 'ada sudah ada di daftar.' },
      { row: 2, field: 'name', message: 'BARU dobel dengan baris 2 tempelan.' },
      { row: 3, field: 'terms', message: 'Termin pembayaran 0–365 hari.' },
    ])
    // The same name is free under the other kind.
    expect((await preview(rows('Ada'), 'vendor')).issues).toEqual([])
    expect((await commit(rows('A'), 'staff')).status).toBe(400)
    expect((await commit([])).status).toBe(400)
    expect((await commit(Array.from({ length: 1001 }, (_, i) => rows(`N${i}`)[0]))).status).toBe(400)
  })
})

describe('contacts and the books', () => {
  const all = async () => (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
  const income = async () => (await all()).find((a) => a.type === 'income')!
  const opening = async () => (await call('/api/ledger/opening-balances', { cookie })).json<{ version: number | null; lines: { accountId: number; contactId: number | null; debit: number; credit: number }[]; contacts: { id: number; display_name: string; kind: string }[] }>()
  const saveOpening = async (version: number | null, lines: unknown[]) => {
    const response = await call('/api/ledger/opening-balances', { method: 'PUT', cookie, body: { version, lines } })
    return { status: response.status, body: await response.json<{ error?: string; field?: string }>() }
  }
  const attempt = (entries: Parameters<typeof postEntries>[2]) => runInDurableObject(db(), (_, state) => {
    try { postEntries(state.storage.sql, { type: 'journal', id: 77, date: '2026-11-10', currency: 'IDR', rate: '1' }, entries); return null } catch (error) { return error instanceof LedgerError ? { message: error.message, field: error.field } : String(error) }
  })

  it('R-LEDGER-3: receivable lines name a customer and payable lines a vendor', async () => {
    const receivable = await account('receivable')
    const payable = await account('payable')
    const sales = await income()
    const customer = (await create()).body.contact!
    const vendor = (await create({ kind: 'vendor', displayName: 'CV Sumber' })).body.contact!
    const credit = (contactId?: number | null) => ({ accountId: sales.id, debit: 0, credit: 100, contactId })
    expect(await attempt([{ accountId: receivable.id, debit: 100, credit: 0 }, credit()])).toMatchObject({ field: 'entries.0.contactId', message: expect.stringContaining('pelanggan') })
    expect(await attempt([{ accountId: receivable.id, debit: 100, credit: 0, contactId: vendor.id }, credit()])).toMatchObject({ field: 'entries.0.contactId', message: expect.stringContaining('hanya untuk pelanggan') })
    expect(await attempt([{ accountId: receivable.id, debit: 100, credit: 0, contactId: 9999 }, credit()])).toMatchObject({ field: 'entries.0.contactId', message: 'Kontak tidak ditemukan.' })
    expect(await attempt([credit(), { accountId: payable.id, debit: 100, credit: 0, contactId: customer.id }])).toMatchObject({ field: 'entries.1.contactId', message: expect.stringContaining('pemasok') })
    expect(await attempt([credit(9999), { accountId: (await account('opening_equity')).id, debit: 100, credit: 0 }])).toMatchObject({ field: 'entries.0.contactId' })
    expect(await attempt([{ accountId: receivable.id, debit: 100, credit: 0, contactId: customer.id }, credit()])).toBeNull()
    expect(await attempt([{ accountId: payable.id, debit: 100, credit: 0, contactId: vendor.id }, credit(customer.id)])).toBeNull()
  })

  it('takes the opening balance with the contact form: a debit for a customer, a credit for a vendor, the rest on Ekuitas Saldo Awal', async () => {
    const receivable = await account('receivable')
    const payable = await account('payable')
    const equity = await account('opening_equity')
    const customer = await create({ openingBalance: 2_500_000 })
    expect(customer.status).toBe(201)
    expect(customer.body.contact).toMatchObject({ opening_balance: 2_500_000, balance: 2_500_000, used: 2 })
    const vendor = await create({ kind: 'vendor', displayName: 'CV Sumber', openingBalance: 900_000 })
    expect(vendor.body.contact).toMatchObject({ opening_balance: 900_000, balance: 900_000 })
    const lines = (await opening()).lines
    expect(lines).toEqual(expect.arrayContaining([
      { accountId: receivable.id, contactId: customer.body.contact!.id, debit: 2_500_000, credit: 0 },
      { accountId: payable.id, contactId: vendor.body.contact!.id, debit: 0, credit: 900_000 },
    ]))
    expect(lines.length).toBe(2)
    expect((await all()).find((a) => a.id === equity.id)!.balance).toBe(-1_600_000)
    expect((await opening()).contacts.map((c) => [c.display_name, c.kind])).toEqual([['CV Sumber', 'vendor'], ['Toko Maju', 'customer']])
  })

  it('changes and clears the opening balance on update, leaving it alone when the form sends none', async () => {
    const { contact } = (await create({ openingBalance: 1_000 })).body
    const form = (over: Record<string, unknown>) => ({ kind: 'customer', displayName: 'Toko Maju', version: contact!.version, ...over })
    const same = await send(`/api/contacts/${contact!.id}`, 'PUT', form({}))
    expect(same.body.contact).toMatchObject({ opening_balance: 1_000, version: 2 })
    const more = await send(`/api/contacts/${contact!.id}`, 'PUT', form({ openingBalance: 4_000, version: 2 }))
    expect(more.body.contact).toMatchObject({ opening_balance: 4_000, balance: 4_000 })
    expect((await opening()).lines).toHaveLength(1)
    const none = await send(`/api/contacts/${contact!.id}`, 'PUT', form({ openingBalance: 0, version: 3 }))
    expect(none.body.contact).toMatchObject({ opening_balance: 0, balance: 0, used: 0 })
    expect((await opening()).lines).toEqual([])
    expect((await send(`/api/contacts/${contact!.id}`, 'PUT', form({ openingBalance: -1, version: 4 }))).body.field).toBe('openingBalance')
  })

  it('undoes the contact too when its opening balance is refused (locked start of the books)', async () => {
    await call('/api/admin/ledger/lock-date', { method: 'PUT', cookie, body: { date: '2026-11-05', reason: '' } })
    const refused = await create({ openingBalance: 1_000 })
    expect(refused).toMatchObject({ status: 400, body: { field: 'openingBalance' } })
    expect((await list()).total).toBe(0)
    expect((await create()).status).toBe(201)
  })

  it('AC-F2-01: receivable and payable equal the sum of their contacts, from opening balances, entries, and import', async () => {
    const receivable = await account('receivable')
    const payable = await account('payable')
    const sales = await income()
    const cash = (await all()).find((a) => a.type === 'cash')!
    const a = (await create({ displayName: 'Andi', openingBalance: 1_200_000 })).body.contact!
    const b = (await create({ displayName: 'Budi' })).body.contact!
    const v = (await create({ kind: 'vendor', displayName: 'CV Sumber', openingBalance: 300_000 })).body.contact!
    await post(1, receivable.id, sales.id, 750_000, b.id, '2026-11-12')
    await post(2, cash.id, receivable.id, 200_000, a.id, '2026-11-13')
    await post(3, cash.id, payable.id, 50_000, v.id, '2026-11-14')
    await call('/api/contacts/import/commit', { method: 'POST', cookie, body: { kind: 'customer', records: [{ name: 'Citra', opening: '90.000' }, { name: 'Dewi' }] } })
    const customers = (await (await call('/api/customers?size=100', { cookie })).json<{ items: ContactSummary[] }>()).items
    const vendors = (await (await call('/api/vendors?size=100', { cookie })).json<{ items: ContactSummary[] }>()).items
    const sum = (rows: ContactSummary[]) => rows.reduce((total, row) => total + row.balance, 0)
    const balances = await all()
    expect(sum(customers)).toBe(1_200_000 - 200_000 + 750_000 + 90_000)
    expect(balances.find((x) => x.id === receivable.id)!.balance).toBe(sum(customers))
    expect(-balances.find((x) => x.id === payable.id)!.balance).toBe(sum(vendors))
    expect(sum(vendors)).toBe(300_000 + 50_000)
  })

  it('takes contacts on the opening balance screen, with a customer or vendor on each receivable or payable line', async () => {
    const receivable = await account('receivable')
    const payable = await account('payable')
    const one = (await create({ displayName: 'Andi' })).body.contact!
    const two = (await create({ displayName: 'Budi' })).body.contact!
    const vendor = (await create({ kind: 'vendor', displayName: 'CV Sumber' })).body.contact!
    expect(await saveOpening(null, [{ accountId: receivable.id, debit: 10 }])).toMatchObject({ status: 400, body: { field: 'lines.0.contactId' } })
    expect(await saveOpening(null, [{ accountId: receivable.id, contactId: vendor.id, debit: 10 }])).toMatchObject({ status: 400, body: { field: 'lines.0.contactId' } })
    expect(await saveOpening(null, [{ accountId: receivable.id, contactId: one.id, debit: 10 }, { accountId: receivable.id, contactId: one.id, debit: 5 }])).toMatchObject({ status: 400, body: { field: 'lines.1.contactId' } })
    const ok = await saveOpening(null, [{ accountId: receivable.id, contactId: one.id, debit: 10 }, { accountId: receivable.id, contactId: two.id, debit: 20 }, { accountId: payable.id, contactId: vendor.id, credit: 5 }])
    expect(ok.status).toBe(200)
    expect((await opening()).lines.map((l) => [l.contactId, l.debit, l.credit])).toEqual([[one.id, 10, 0], [two.id, 20, 0], [vendor.id, 0, 5]])
    expect((await send(`/api/contacts/${one.id}`, 'DELETE')).status).toBe(400)
  })

  it('imports opening balances with the contacts, naming the row of a bad one, all or nothing', async () => {
    const records = [{ name: 'Andi', opening: '1.500.000' }, { name: 'Budi', opening: 'banyak' }, { name: 'Citra', opening: '-5' }]
    const preview = await (await call('/api/contacts/import/preview', { method: 'POST', cookie, body: { kind: 'customer', records } })).json<{ issues: { row: number; field?: string }[] }>()
    expect(preview.issues.map((i) => [i.row, i.field])).toEqual([[1, 'opening'], [2, 'opening']])
    expect((await call('/api/contacts/import/commit', { method: 'POST', cookie, body: { kind: 'customer', records } })).status).toBe(400)
    expect((await list()).total).toBe(0)
    expect((await opening()).lines).toEqual([])
    const good = await call('/api/contacts/import/commit', { method: 'POST', cookie, body: { kind: 'customer', records: [records[0]] } })
    expect(await good.json()).toEqual({ created: 1 })
    expect((await opening()).lines).toHaveLength(1)
    await call('/api/admin/ledger/lock-date', { method: 'PUT', cookie, body: { date: '2026-11-05', reason: '' } })
    const locked = await (await call('/api/contacts/import/preview', { method: 'POST', cookie, body: { kind: 'customer', records: [{ name: 'Dewi', opening: '10' }, { name: 'Eka' }] } })).json<{ issues: { row: number; field?: string }[] }>()
    expect(locked.issues.map((i) => [i.row, i.field])).toEqual([[0, 'opening']])
  })
})

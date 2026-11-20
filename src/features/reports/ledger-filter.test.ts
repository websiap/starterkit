import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '../contacts/contract'
import type { Account, GeneralLedger } from '../ledger/contract'

// The general ledger's contact filter reads other plugins' documents (a cash sale and an expense name their contact on
// the document, not on their entries), so its test lives with the plugin that may read all of them.
let cookie: string
let accounts: Account[]
const account = (code: string) => accounts.find((a) => a.code === code)!
const ok = async <T>(path: string, body: unknown) => { const response = await call(path, { method: 'POST', cookie, body }); expect(response.status, path).toBe(201); return response.json<T>() }

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await (await call('/api/ledger/accounts', { cookie })).json<{ items: Account[] }>()).items
})

describe('general ledger filtered by contact', () => {
  it('includes the entries of a cash sale and an expense that name the contact on the document', async () => {
    const buyer = (await ok<{ contact: Contact }>('/api/contacts', { kind: 'customer', displayName: 'Pembeli Tetap' })).contact
    const other = (await ok<{ contact: Contact }>('/api/contacts', { kind: 'customer', displayName: 'Pembeli Lain' })).contact
    const shop = (await ok<{ contact: Contact }>('/api/contacts', { kind: 'vendor', displayName: 'Toko Alat' })).contact
    const cash = account('1-10001')
    await ok('/api/receipts', { contactId: buyer.id, date: '2026-02-10', depositAccountId: cash.id, lines: [{ accountId: account('4-10000').id, description: 'Jasa', quantity: 1000, unitPrice: 100_000 }] })
    await ok('/api/receipts', { contactId: other.id, date: '2026-02-11', depositAccountId: cash.id, lines: [{ accountId: account('4-10000').id, description: 'Jasa', quantity: 1000, unitPrice: 70_000 }] })
    await ok('/api/expenses', { contactId: shop.id, date: '2026-02-12', paymentAccountId: cash.id, lines: [{ accountId: account('6-10500').id, description: 'Alat', amount: 25_000 }] })
    await ok('/api/expenses', { date: '2026-02-13', paymentAccountId: cash.id, lines: [{ accountId: account('6-10500').id, description: 'Lain', amount: 9_000 }] })

    const read = async (contact: Contact) => (await (await call(`/api/ledger/reports/general-ledger?from=2026-02-01&to=2026-02-28&contact=${contact.id}`, { cookie })).json<GeneralLedger>()).accounts
      .map((a) => [a.code, a.debit, a.credit])
    expect(await read(buyer)).toEqual([['1-10001', 100_000, 0], ['4-10000', 0, 100_000]])
    expect(await read(shop)).toEqual([['1-10001', 0, 25_000], ['6-10500', 25_000, 0]])
    expect(await read(other)).toEqual([['1-10001', 70_000, 0], ['4-10000', 0, 70_000]])
  })
})

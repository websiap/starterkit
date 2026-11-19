import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Contact } from '@/features/contacts/contract'
import type { Account } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { Payment } from '@/features/sales/contract'
import type { BankTransaction, MatchCandidates, StatementLineRow, StatementSummary } from './contract'

type Body = { error?: string; field?: string }

let cookie: string
let accounts: Account[]
let bank: Account
let cash: Account
let customer: Contact

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & Body>() }
}
const account = (code: string) => accounts.find((a) => a.code === code)!
const row = (date: string, description: string, credit = '', debit = '') => ({ date, description, credit, debit })
async function paste(records: ReturnType<typeof row>[], on = bank) {
  expect((await send(`/api/bank-statements/commit?account=${on.id}`, 'POST', { records })).status).toBe(201)
  return (await send<ListPage<StatementLineRow>>(`/api/bank-statements/account/${on.id}?sort=date`)).body.items
}
const lineOf = async (id: number, on = bank) => (await send<ListPage<StatementLineRow>>(`/api/bank-statements/account/${on.id}?size=100`)).body.items.find((line) => line.id === id)!
const candidates = async (lineId: number, q = '') => (await send<MatchCandidates>(`/api/bank-statements/lines/${lineId}/candidates?q=${encodeURIComponent(q)}`)).body
const match = (lineId: number, sourceType: string, sourceId: number) => send(`/api/bank-statements/lines/${lineId}/match`, 'POST', { sourceType, sourceId })
const summary = async (on = bank) => (await send<StatementSummary>(`/api/bank-statements/summary?account=${on.id}`)).body
const receive = async (over: Record<string, unknown> = {}) => {
  const { status, body } = await send<{ payment: Payment }>('/api/payments', 'POST', { contactId: customer.id, date: '2026-02-10', depositAccountId: bank.id, amount: 1_000_000, allocations: [], ...over })
  expect(status, JSON.stringify(body)).toBe(201)
  return body.payment
}
const transact = async (over: Record<string, unknown>) => {
  const { status, body } = await send<{ transaction: BankTransaction }>('/api/bank-transactions', 'POST', { kind: 'money_out', date: '2026-02-10', accountId: bank.id, counterAccountId: account('6-10700').id, amount: 50_000, memo: '', ...over })
  expect(status, JSON.stringify(body)).toBe(201)
  return body.transaction
}

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  bank = accounts.find((a) => a.type === 'bank')!
  cash = accounts.find((a) => a.type === 'cash')!
  customer = (await send<{ contact: Contact }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'PT Maju Jaya' })).body.contact
})

describe('suggestions', () => {
  it('suggests a payment with a bank fee for the line of what arrived, and matches it (AC-F5-05)', async () => {
    const payment = await receive({ fee: 2_500, feeAccountId: account('6-10700').id })
    const [line] = await paste([row('11/02/2026', 'TRSF CR PT MAJU JAYA', '997.500,00')])
    const { candidates: found, contact } = await candidates(line!.id)
    expect(found).toEqual([expect.objectContaining({ source_type: 'payment_received', source_id: payment.id, number: payment.number, amount: 997_500, days: 1, suggested: true })])
    expect(contact).toEqual({ id: customer.id, name: 'PT Maju Jaya' })
    expect(await match(line!.id, 'payment_received', payment.id)).toEqual({ status: 200, body: { line: line!.id } })
    expect(await lineOf(line!.id)).toMatchObject({ status: 'matched', broken: false, source_type: 'payment_received', source_number: payment.number })
    expect(await summary()).toMatchObject({ new: 0, matched: 1 })
  })

  it('puts sources within seven days first, the one the description names first among them, and narrows by a search', async () => {
    const far = await transact({ date: '2026-03-01', memo: 'Langganan' })
    const near = await transact({ date: '2026-02-12', memo: 'Pulsa' })
    const named = await transact({ date: '2026-02-14', memo: 'Sewa' })
    await transact({ amount: 49_999 })
    const [line] = await paste([row('10/02/2026', `BIAYA ${named.number}`, '', '50.000,00')])
    const { candidates: found } = await candidates(line!.id)
    expect(found.map((c) => [c.source_id, c.suggested, c.mentioned])).toEqual([[named.id, true, true], [near.id, true, false], [far.id, false, false]])
    expect((await candidates(line!.id, 'langganan')).candidates.map((c) => c.source_id)).toEqual([far.id])
  })

  it('refuses a source of another amount, one not on the account, the opening balance, and a line already processed', async () => {
    const other = await transact({ amount: 40_000 })
    const elsewhere = await transact({ accountId: cash.id })
    const [line, second] = await paste([row('10/02/2026', 'BIAYA', '', '50.000,00'), row('10/02/2026', 'LAIN', '', '50.000,00')])
    expect(await match(line!.id, 'bank_transaction', other.id)).toMatchObject({ status: 400, body: { field: 'source' } })
    expect(await match(line!.id, 'bank_transaction', elsewhere.id)).toMatchObject({ status: 404, body: { field: 'source' } })
    expect(await match(line!.id, 'opening', 1)).toMatchObject({ status: 400 })
    expect(await match(line!.id, 'nope', 0)).toMatchObject({ status: 400, body: { field: 'source' } })
    await send('/api/bank-statements/exclude', 'POST', { lineIds: [second!.id] })
    const fine = await transact({})
    expect(await match(second!.id, 'bank_transaction', fine.id)).toMatchObject({ status: 409 })
    expect(await summary()).toMatchObject({ new: 1, matched: 0, excluded: 1 })
  })
})

describe('one line to one source', () => {
  it('matches a source at most once per account', async () => {
    const paid = await transact({})
    const [first, second] = await paste([row('10/02/2026', 'BIAYA A', '', '50.000,00'), row('10/02/2026', 'BIAYA B', '', '50.000,00')])
    expect((await match(first!.id, 'bank_transaction', paid.id)).status).toBe(200)
    expect((await candidates(second!.id)).candidates).toEqual([])
    expect(await match(second!.id, 'bank_transaction', paid.id)).toMatchObject({ status: 409, body: { field: 'source' } })
    expect((await send(`/api/bank-statements/lines/${first!.id}/unmatch`, 'POST')).status).toBe(200)
    expect((await send(`/api/bank-transactions/${paid.id}`)).status).toBe(200)
    expect((await candidates(second!.id)).candidates.map((c) => c.source_id)).toEqual([paid.id])
    expect((await send(`/api/bank-statements/lines/${first!.id}/unmatch`, 'POST')).status).toBe(409)
  })

  it('lets one transfer be matched by a line in each account, and by no third line (AC-F5-07)', async () => {
    const transfer = await transact({ kind: 'transfer', accountId: bank.id, counterAccountId: cash.id, amount: 500_000 })
    const [out, again] = await paste([row('10/02/2026', 'TARIK TUNAI', '', '500.000,00'), row('10/02/2026', 'TARIK TUNAI 2', '', '500.000,00')])
    const [into] = await paste([row('10/02/2026', 'SETOR DARI BANK', '500.000,00')], cash)
    expect((await match(out!.id, 'bank_transaction', transfer.id)).status).toBe(200)
    expect((await match(into!.id, 'bank_transaction', transfer.id)).status).toBe(200)
    expect(await match(again!.id, 'bank_transaction', transfer.id)).toMatchObject({ status: 409 })
    expect((await lineOf(into!.id, cash)).status).toBe('matched')
  })
})

describe('a source that changes', () => {
  it('frees the line when the matched source is edited to another amount or deleted', async () => {
    const payment = await receive({ amount: 300_000 })
    const [line] = await paste([row('10/02/2026', 'SETORAN', '300.000,00')])
    await match(line!.id, 'payment_received', payment.id)
    await send(`/api/payments/${payment.id}`, 'PUT', { contactId: customer.id, date: '2026-02-10', depositAccountId: bank.id, amount: 310_000, allocations: [], version: payment.version })
    expect(await lineOf(line!.id)).toMatchObject({ status: 'new', broken: true, source_number: payment.number })
    expect((await candidates(line!.id)).candidates).toEqual([])
    expect((await send(`/api/bank-statements/lines/${line!.id}/unmatch`, 'POST')).status).toBe(200)
    expect(await lineOf(line!.id)).toMatchObject({ status: 'new', broken: false, source_type: null })

    const second = await receive({ amount: 300_000 })
    await match(line!.id, 'payment_received', second.id)
    expect((await send(`/api/payments/${second.id}`, 'DELETE')).status).toBe(200)
    expect(await lineOf(line!.id)).toMatchObject({ status: 'new', broken: true })
  })
})

describe('creating the payment from a line', () => {
  it('ends with the line matched to the new payment and the account moved once (AC-F5-06)', async () => {
    const [line] = await paste([row('10/02/2026', 'TRSF PT MAJU JAYA', '750.000,00')])
    const payment = await receive({ date: line!.date, amount: line!.amount })
    expect((await match(line!.id, 'payment_received', payment.id)).status).toBe(200)
    const card = (await send<{ items: { id: number; balance: number; new_lines: number }[] }>('/api/banking/accounts')).body.items.find((a) => a.id === bank.id)!
    expect(card).toMatchObject({ balance: 750_000, new_lines: 0 })
  })
})

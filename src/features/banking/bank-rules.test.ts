import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Account } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import type { BankRule, RuleApplied, RulePreview, StatementLineRow } from './contract'

type Body = { error?: string; field?: string; added?: number; categorized?: number; skipped?: number; deleted?: boolean }

let cookie: string
let accounts: Account[]
let bank: Account

async function send<T = Body>(path: string, method = 'GET', body?: unknown) {
  const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
  return { status: response.status, body: await response.json<T & Body>() }
}
const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))
const row = (date: string, description: string, credit = '', debit = '', balance = '') => ({ date, description, credit, debit, balance })
const STATEMENT = [
  row('02/01/2026', 'SETORAN TUNAI', '5.000.000'),
  row('03/01/2026', 'BIAYA ADM', '', '6.500'),
  row('04/01/2026', 'BUNGA TABUNGAN', '1.250'),
  row('05/01/2026', 'BIAYA ADM BULAN JAN', '', '65.000'),
  row('06/01/2026', 'TRF KE PT ABC', '', '1.000.000'),
]
const commit = (records: unknown[], account = bank.id) => send(`/api/bank-statements/commit?account=${account}`, 'POST', { records })
const lines = async (q = '') => (await send<ListPage<StatementLineRow>>(`/api/bank-statements/account/${bank.id}?x=1&sort=date${q}`)).body.items
const rules = async () => (await send<{ items: BankRule[] }>('/api/bank-rules')).body.items
const code = (value: string) => accounts.find((a) => a.code === value)!
const feeAccount = () => code('6-10700')
const interest = () => accounts.find((a) => a.type === 'other-income')!
const adm = { field: 'description', op: 'contains', value: 'biaya adm' }
const small = { field: 'amount', op: 'lt', value: 10_000, value2: null }
const rule = (patch: Record<string, unknown> = {}) => ({ name: 'Biaya admin', accountId: null, direction: 'out', match: 'all', conditions: [adm, small], counterAccountId: feeAccount().id, contactId: null, memo: '', autoApply: false, active: true, ...patch })
const create = async (patch: Record<string, unknown> = {}) => (await send<{ rule: BankRule }>('/api/bank-rules', 'POST', rule(patch)))
const ledgerCount = () => inDb((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM ledger_entries').one().n)

beforeEach(async () => {
  cookie = (await bootstrapAdmin()).cookie
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-01-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
  accounts = (await send<{ items: Account[] }>('/api/ledger/accounts')).body.items
  bank = accounts.find((a) => a.type === 'bank')!
})

describe('bank rules', () => {
  it('saves a rule last in order, with its conditions, and lists it with the names of its accounts', async () => {
    const saved = await create()
    expect(saved.status).toBe(201)
    expect(saved.body.rule).toMatchObject({ name: 'Biaya admin', position: 1, direction: 'out', match: 'all', conditions: [adm, small], counter_account_id: feeAccount().id, auto_apply: false, active: true, applied: 0, account_id: null, account_name: null })
    expect(saved.body.rule.counter_account_name).toContain('Beban Administrasi Bank')
    const second = await create({ name: 'Bunga', direction: 'in', conditions: [{ field: 'description', op: 'starts', value: 'bunga' }], counterAccountId: interest().id, accountId: bank.id })
    expect(second.body.rule).toMatchObject({ position: 2, account_id: bank.id })
    expect((await rules()).map((r) => r.name)).toEqual(['Biaya admin', 'Bunga'])
  })

  it('refuses what a rule cannot be: no conditions, a receivable, a cash account as target, a non-bank scope, a missing contact', async () => {
    expect(await send('/api/bank-rules', 'POST', rule({ conditions: [] }))).toMatchObject({ status: 400, body: { field: 'conditions' } })
    expect(await send('/api/bank-rules', 'POST', rule({ name: ' ' }))).toMatchObject({ status: 400, body: { field: 'name' } })
    expect(await send('/api/bank-rules', 'POST', rule({ conditions: [{ field: 'amount', op: 'between', value: 500, value2: 100 }] }))).toMatchObject({ status: 400, body: { field: 'conditions.0' } })
    expect(await send('/api/bank-rules', 'POST', rule({ conditions: [{ field: 'description', op: 'contains', value: ' ' }] }))).toMatchObject({ status: 400, body: { field: 'conditions.0' } })
    expect(await send('/api/bank-rules', 'POST', rule({ counterAccountId: accounts.find((a) => a.type === 'accounts-receivable')!.id }))).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    expect(await send('/api/bank-rules', 'POST', rule({ counterAccountId: bank.id }))).toMatchObject({ status: 400, body: { field: 'counterAccountId' } })
    expect(await send('/api/bank-rules', 'POST', rule({ accountId: feeAccount().id }))).toMatchObject({ status: 400, body: { field: 'accountId' } })
    expect(await send('/api/bank-rules', 'POST', rule({ contactId: 999 }))).toMatchObject({ status: 400, body: { field: 'contactId' } })
    expect(await send('/api/bank-rules/999', 'PUT', rule())).toMatchObject({ status: 404 })
    expect(await rules()).toEqual([])
  })

  it('moves a rule up and down, and switches it off', async () => {
    const [a, b, c] = [(await create({ name: 'A' })).body.rule, (await create({ name: 'B' })).body.rule, (await create({ name: 'C' })).body.rule]
    expect((await send<{ rules: BankRule[] }>(`/api/bank-rules/${c.id}/move`, 'POST', { direction: 'up' })).body.rules.map((r) => r.name)).toEqual(['A', 'C', 'B'])
    expect((await send<{ rules: BankRule[] }>(`/api/bank-rules/${a.id}/move`, 'POST', { direction: 'up' })).body.rules.map((r) => r.name)).toEqual(['A', 'C', 'B'])
    expect((await send<{ rules: BankRule[] }>(`/api/bank-rules/${a.id}/move`, 'POST', { direction: 'down' })).body.rules.map((r) => r.name)).toEqual(['C', 'A', 'B'])
    expect((await send(`/api/bank-rules/${b.id}/active`, 'POST', { active: false })).status).toBe(200)
    expect((await rules()).find((r) => r.id === b.id)!.active).toBe(false)
    expect((await send('/api/bank-rules/999/move', 'POST', { direction: 'up' })).status).toBe(404)
    expect((await send(`/api/bank-rules/${b.id}/move`, 'POST', { direction: 'sideways' })).status).toBe(400)
  })

  it('updates a rule and deletes it, and a rule in use keeps its account and contact from being deleted', async () => {
    const { id } = (await create()).body.rule
    const changed = await send<{ rule: BankRule }>(`/api/bank-rules/${id}`, 'PUT', rule({ name: 'Admin bank', autoApply: true, memo: 'Biaya admin bulanan' }))
    expect(changed.body.rule).toMatchObject({ name: 'Admin bank', auto_apply: true, memo: 'Biaya admin bulanan', position: 1 })
    expect((await send(`/api/ledger/accounts/${feeAccount().id}`, 'DELETE')).status).toBe(400)
    const customer = (await send<{ contact: { id: number } }>('/api/contacts', 'POST', { kind: 'customer', displayName: 'Toko Maju' })).body.contact
    expect(customer.id).toBeGreaterThan(0)
    expect((await send(`/api/bank-rules/${id}`, 'PUT', rule({ contactId: customer.id }))).status).toBe(200)
    expect((await send(`/api/contacts/${customer.id}`, 'DELETE')).status).toBe(400)
    expect((await send(`/api/bank-rules/${id}`, 'DELETE')).body).toEqual({ deleted: true })
    expect((await send(`/api/bank-rules/${id}`, 'DELETE')).status).toBe(404)
    const gone = await send(`/api/contacts/${customer.id}`, 'DELETE')
    expect(gone).toEqual({ status: 200, body: { deleted: true } })
  })
})

describe('applying rules', () => {
  it('categorizes only the lines that fit: "biaya adm" and under 10.000 going out (AC-F5-03)', async () => {
    await create()
    await commit(STATEMENT)
    const before = await ledgerCount()
    const applied = await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    expect(applied).toEqual({ status: 200, body: { categorized: 1, skipped: 0, reasons: [] } })
    const all = await lines()
    expect(all.map((l) => [l.description, l.status])).toEqual([
      ['SETORAN TUNAI', 'new'], ['BIAYA ADM', 'categorized'], ['BUNGA TABUNGAN', 'new'], ['BIAYA ADM BULAN JAN', 'new'], ['TRF KE PT ABC', 'new'],
    ])
    const done = all[1]!
    expect(done).toMatchObject({ rule_name: 'Biaya admin', source_type: 'bank_transaction' })
    const made = (await send<{ kind: string; amount: number; counter_account_id: number; date: string }>(`/api/bank-transactions/${done.source_id}`)).body
    expect(made).toMatchObject({ kind: 'money_out', amount: 6500, counter_account_id: feeAccount().id, date: '2026-01-03' })
    expect(await ledgerCount()).toBe(before + 2)
    expect((await rules())[0]!.applied).toBe(1)
    // Nothing new fits any more.
    expect((await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')).body.categorized).toBe(0)
  })

  it('lets the first rule in order decide, and the order can change', async () => {
    const broad = (await create({ name: 'Semua biaya', conditions: [{ field: 'description', op: 'contains', value: 'biaya' }], counterAccountId: code('6-10600')?.id ?? feeAccount().id })).body.rule
    const narrow = (await create({ name: 'Admin kecil' })).body.rule
    await commit(STATEMENT)
    await send(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    expect((await lines()).filter((l) => l.status === 'categorized').map((l) => [l.description, l.rule_name])).toEqual([['BIAYA ADM', 'Semua biaya'], ['BIAYA ADM BULAN JAN', 'Semua biaya']])
    // Move the narrow rule first, undo, apply again: it takes the small one, the broad rule the big one.
    for (const l of (await lines('&status=categorized'))) await send(`/api/bank-statements/lines/${l.id}/uncategorize`, 'POST')
    await send(`/api/bank-rules/${narrow.id}/move`, 'POST', { direction: 'up' })
    await send(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    expect((await lines('&status=categorized')).map((l) => [l.description, l.rule_name])).toEqual([['BIAYA ADM', 'Admin kecil'], ['BIAYA ADM BULAN JAN', 'Semua biaya']])
    void broad
  })

  it('skips inactive rules and rules of another account, and reads direction', async () => {
    const other = accounts.find((a) => a.type === 'cash')!
    const { id } = (await create({ active: false })).body.rule
    await create({ name: 'Kas lain', accountId: other.id, conditions: [{ field: 'description', op: 'contains', value: 'bunga' }], direction: 'in', counterAccountId: interest().id })
    await create({ name: 'Keluar saja', direction: 'out', conditions: [{ field: 'description', op: 'contains', value: 'bunga' }], counterAccountId: feeAccount().id })
    await commit(STATEMENT)
    expect((await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')).body.categorized).toBe(0)
    await send(`/api/bank-rules/${id}/active`, 'POST', { active: true })
    expect((await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')).body.categorized).toBe(1)
  })

  it('a categorized line keeps its rule, can be taken back like any other, and a deleted rule is forgotten', async () => {
    const { id } = (await create()).body.rule
    await commit(STATEMENT)
    const before = await ledgerCount()
    await send(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    const done = (await lines('&status=categorized'))[0]!
    expect(done.rule_id).toBe(id)
    await send(`/api/bank-rules/${id}`, 'DELETE')
    const kept = (await lines('&status=categorized'))[0]!
    expect(kept).toMatchObject({ rule_id: null, rule_name: null, source_type: 'bank_transaction' })
    expect((await send(`/api/bank-statements/lines/${done.id}/uncategorize`, 'POST')).status).toBe(200)
    expect(await ledgerCount()).toBe(before)
    expect((await lines('&status=new')).length).toBe(5)
  })

  it('counts a line whose rule cannot post instead of failing the rest', async () => {
    await create({ name: 'Semua baris', direction: 'any', conditions: [{ field: 'amount', op: 'gt', value: 0, value2: null }], counterAccountId: interest().id })
    await commit(STATEMENT)
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-01-03', reason: '' })).status).toBe(200)
    const applied = await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    expect(applied.body.categorized).toBe(3)
    expect(applied.body.skipped).toBe(2)
    expect(applied.body.reasons).toHaveLength(2)
    expect((await lines('&status=new')).map((l) => l.description)).toEqual(['SETORAN TUNAI', 'BIAYA ADM'])
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM bank_transactions').one().n).toBe(3))
    expect((await send('/api/bank-statements/apply-rules', 'POST')).status).toBe(400)
  })
})

describe('rules on paste', () => {
  it('applies only the rules marked for it, to the pasted lines', async () => {
    await create({ name: 'Otomatis', autoApply: true })
    await create({ name: 'Manual', conditions: [{ field: 'description', op: 'contains', value: 'bunga' }], direction: 'in', counterAccountId: interest().id })
    const pasted = await commit(STATEMENT)
    expect(pasted).toMatchObject({ status: 201, body: { added: 5, categorized: 1, skipped: 0 } })
    expect((await lines('&status=categorized')).map((l) => [l.description, l.rule_name])).toEqual([['BIAYA ADM', 'Otomatis']])
    // The manual rule works when asked.
    expect((await send<RuleApplied>(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')).body.categorized).toBe(1)
  })

  it('keeps the paste when an automatic rule cannot post', async () => {
    await create({ autoApply: true })
    expect((await send('/api/admin/ledger/lock-date', 'PUT', { date: '2026-01-31', reason: '' })).status).toBe(200)
    expect(await commit(STATEMENT)).toMatchObject({ status: 201, body: { added: 5, categorized: 0, skipped: 1 } })
    expect((await lines()).length).toBe(5)
    await inDb((sql) => expect(sql.exec('SELECT count(*) AS n FROM bank_transactions').one().n).toBe(0))
  })

  it('does not touch lines of an earlier paste', async () => {
    await commit(STATEMENT)
    await create({ autoApply: true })
    expect(await commit([row('10/01/2026', 'BIAYA ADM', '', '6.500')])).toMatchObject({ status: 201, body: { added: 1, categorized: 1 } })
    expect((await lines('&status=new')).length).toBe(5)
  })
})

describe('previewing a rule', () => {
  it('lists the new lines its conditions would catch, without writing', async () => {
    await commit(STATEMENT)
    const before = await ledgerCount()
    const { body } = await send<RulePreview>('/api/bank-rules/preview', 'POST', { accountId: null, direction: 'out', match: 'all', conditions: [adm, small] })
    expect(body.total).toBe(1)
    expect(body.lines.map((l) => [l.description, l.amount])).toEqual([['BIAYA ADM', -6500]])
    const wide = (await send<RulePreview>('/api/bank-rules/preview', 'POST', { conditions: [adm] })).body
    expect(wide.total).toBe(2)
    expect(wide.lines.map((l) => l.date)).toEqual(['2026-01-05', '2026-01-03'])
    expect(await ledgerCount()).toBe(before)
    expect((await send('/api/bank-rules/preview', 'POST', { conditions: [] })).status).toBe(400)
    // Lines already cleared are not offered.
    await create()
    await send(`/api/bank-statements/apply-rules?account=${bank.id}`, 'POST')
    expect((await send<RulePreview>('/api/bank-rules/preview', 'POST', { conditions: [adm] })).body.total).toBe(1)
  })
})

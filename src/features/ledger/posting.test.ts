import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { LedgerError, postEntries, posting, unpostEntries, type PostEntry, type PostSource } from './posting'

const db = () => env.DB.get(env.DB.idFromName('main'))
/** Runs `test` inside the Durable Object with its SQL storage. */
const inDb = <T>(test: (sql: SqlStorage, storage: DurableObjectStorage) => T) => runInDurableObject(db(), (_, state) => test(state.storage.sql, state.storage))

type Row = { source_type: string; source_id: number; line_no: number; date: string; account_id: number; debit: number; credit: number; fx_debit: number; fx_credit: number; currency_code: string; exchange_rate: string; memo: string }
const entriesOf = (sql: SqlStorage, type = 'journal', id = 1) =>
  sql.exec<Row>('SELECT source_type, source_id, line_no, date, account_id, debit, credit, fx_debit, fx_credit, currency_code, exchange_rate, memo FROM ledger_entries WHERE source_type = ? AND source_id = ? ORDER BY line_no', type, id).toArray()
const accountId = (sql: SqlStorage, where: string) => sql.exec<{ id: number }>(`SELECT id FROM accounts WHERE ${where} LIMIT 1`).one().id
/** The cash account and the opening equity account of the template. */
const accounts = (sql: SqlStorage) => ({ cash: accountId(sql, "type = 'cash'"), equity: accountId(sql, "system_key = 'opening_equity'"), income: accountId(sql, "type = 'income'") })

const source = (over: Partial<PostSource> = {}): PostSource => ({ type: 'journal', id: 1, date: '2026-11-10', currency: 'IDR', rate: '1', ...over })
const pair = (debitAccount: number, creditAccount: number, amount: number): PostEntry[] =>
  [{ accountId: debitAccount, debit: amount, credit: 0, memo: 'setor modal' }, { accountId: creditAccount, debit: 0, credit: amount }]

/** The LedgerError a call throws (fails when it does not throw one). */
function refusal(run: () => unknown): LedgerError {
  try { run() } catch (error) { if (error instanceof LedgerError) return error; throw error }
  throw new Error('expected a LedgerError')
}

beforeEach(async () => {
  const { cookie } = await bootstrapAdmin()
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

describe('postEntries', () => {
  it('writes a balanced source, base amounts equal to the source amounts at rate 1', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    postEntries(sql, source(), pair(cash, equity, 5_000_000))
    expect(entriesOf(sql)).toEqual([
      { source_type: 'journal', source_id: 1, line_no: 1, date: '2026-11-10', account_id: cash, debit: 5_000_000, credit: 0, fx_debit: 5_000_000, fx_credit: 0, currency_code: 'IDR', exchange_rate: '1', memo: 'setor modal' },
      { source_type: 'journal', source_id: 1, line_no: 2, date: '2026-11-10', account_id: equity, debit: 0, credit: 5_000_000, fx_debit: 0, fx_credit: 5_000_000, currency_code: 'IDR', exchange_rate: '1', memo: '' },
    ])
  }))

  it('replaces all of a source\'s entries when re-posting, and leaves other sources alone', () => inDb((sql) => {
    const { cash, equity, income } = accounts(sql)
    postEntries(sql, source(), pair(cash, equity, 5_000_000))
    postEntries(sql, source({ id: 2 }), pair(cash, income, 100_000))
    postEntries(sql, source({ date: '2026-11-12' }), [{ accountId: cash, debit: 700, credit: 0 }, { accountId: equity, debit: 0, credit: 300 }, { accountId: equity, debit: 0, credit: 400 }])
    expect(entriesOf(sql).map((e) => [e.line_no, e.date, e.debit, e.credit])).toEqual([[1, '2026-11-12', 700, 0], [2, '2026-11-12', 0, 300], [3, '2026-11-12', 0, 400]])
    expect(entriesOf(sql, 'journal', 2)).toHaveLength(2)
  }))

  it('skips lines of zero and keeps the caller\'s line numbers', () => inDb((sql) => {
    const { cash, equity, income } = accounts(sql)
    postEntries(sql, source(), [{ accountId: cash, debit: 100, credit: 0 }, { accountId: income, debit: 0, credit: 0 }, { accountId: equity, debit: 0, credit: 100 }])
    expect(entriesOf(sql).map((e) => e.line_no)).toEqual([1, 3])
  }))

  it('refuses an unbalanced set and writes nothing', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    postEntries(sql, source(), pair(cash, equity, 1000))
    const error = refusal(() => postEntries(sql, source(), [{ accountId: cash, debit: 1000, credit: 0 }, { accountId: equity, debit: 0, credit: 999 }]))
    expect(error.message).toMatch(/tidak seimbang/)
    expect(entriesOf(sql).map((e) => e.debit + e.credit)).toEqual([1000, 1000])
  }))

  it('refuses a negative amount, both sides on one line, and a fraction', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    for (const [bad, field] of [
      [{ accountId: cash, debit: -100, credit: 0 }, 'entries.0.debit'],
      [{ accountId: cash, debit: 100, credit: 100 }, 'entries.0.credit'],
      [{ accountId: cash, debit: 0.5, credit: 0 }, 'entries.0.debit'],
    ] as const) {
      expect(refusal(() => postEntries(sql, source(), [bad, { accountId: equity, debit: 0, credit: 100 }])).field).toBe(field)
    }
    expect(entriesOf(sql)).toEqual([])
  }))

  it('refuses an unknown, inactive, or header account, with the line', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    expect(refusal(() => postEntries(sql, source(), pair(cash, 99_999, 100)))).toMatchObject({ field: 'entries.1.accountId' })

    sql.exec('UPDATE accounts SET active = 0 WHERE id = ?', equity)
    expect(refusal(() => postEntries(sql, source(), pair(cash, equity, 100)))).toMatchObject({ field: 'entries.1.accountId', message: expect.stringMatching(/tidak aktif/) })
    sql.exec('UPDATE accounts SET active = 1 WHERE id = ?', equity)

    sql.exec("INSERT INTO accounts (code, name, type, parent_id) VALUES ('1-10001-1', 'Kas Kecil', 'cash', ?)", cash)
    expect(refusal(() => postEntries(sql, source(), pair(cash, equity, 100)))).toMatchObject({ field: 'entries.0.accountId', message: expect.stringMatching(/induk/) })
    expect(entriesOf(sql)).toEqual([])
  }))

  it('refuses a date before the books start', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    expect(refusal(() => postEntries(sql, source({ date: '2026-10-31' }), pair(cash, equity, 100)))).toMatchObject({ field: 'date' })
    postEntries(sql, source({ date: '2026-11-01' }), pair(cash, equity, 100))
    expect(entriesOf(sql)).toHaveLength(2)
  }))

  it('refuses a date on or before the lock date, and re-posting or unposting a locked source', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    postEntries(sql, source({ date: '2026-11-05' }), pair(cash, equity, 100))
    sql.exec("UPDATE ledger_books SET lock_date = '2026-11-05'")
    expect(refusal(() => postEntries(sql, source({ id: 2, date: '2026-11-05' }), pair(cash, equity, 100)))).toMatchObject({ field: 'date', message: expect.stringMatching(/dikunci/) })
    // Its old date is locked: moving it after the lock date is refused too.
    expect(refusal(() => postEntries(sql, source({ date: '2026-11-20' }), pair(cash, equity, 200)))).toMatchObject({ field: 'date' })
    expect(refusal(() => unpostEntries(sql, { type: 'journal', id: 1 }))).toMatchObject({ field: 'date' })
    expect(entriesOf(sql).map((e) => [e.date, e.debit + e.credit])).toEqual([['2026-11-05', 100], ['2026-11-05', 100]])

    postEntries(sql, source({ id: 2, date: '2026-11-06' }), pair(cash, equity, 100))
    expect(entriesOf(sql, 'journal', 2)).toHaveLength(2)
  }))

  it('refuses an unknown currency, an invalid rate, and a rate other than 1 for the base currency', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    expect(refusal(() => postEntries(sql, source({ currency: 'XXX' }), pair(cash, equity, 100)))).toMatchObject({ field: 'currency' })
    expect(refusal(() => postEntries(sql, source({ currency: 'USD', rate: '0' }), pair(cash, equity, 100)))).toMatchObject({ field: 'rate' })
    expect(refusal(() => postEntries(sql, source({ rate: '2' }), pair(cash, equity, 100)))).toMatchObject({ field: 'rate' })
    expect(entriesOf(sql)).toEqual([])
  }))

  it('converts a foreign source to the base currency, the rounding difference keeping it balanced', () => inDb((sql) => {
    const { cash, equity, income } = accounts(sql)
    // USD 1,00 against 0,33 + 0,33 + 0,34 at Rp 15.555,5: 15.556 against 5.133 + 5.133 + 5.289, so the 0,34 line takes 1.
    postEntries(sql, source({ currency: 'USD', rate: '15555.50' }), [
      { accountId: cash, debit: 100, credit: 0 },
      { accountId: income, debit: 0, credit: 33 },
      { accountId: income, debit: 0, credit: 33 },
      { accountId: equity, debit: 0, credit: 34 },
    ])
    const rows = entriesOf(sql)
    expect(rows.map((e) => [e.fx_debit, e.fx_credit, e.debit, e.credit])).toEqual([[100, 0, 15556, 0], [0, 33, 0, 5133], [0, 33, 0, 5133], [0, 34, 0, 5290]])
    expect(rows.every((e) => e.currency_code === 'USD' && e.exchange_rate === '15555.5')).toBe(true)
  }))
})

describe('unpostEntries', () => {
  it('removes a source\'s entries only', () => inDb((sql) => {
    const { cash, equity } = accounts(sql)
    postEntries(sql, source(), pair(cash, equity, 100))
    postEntries(sql, source({ id: 2 }), pair(cash, equity, 100))
    unpostEntries(sql, { type: 'journal', id: 1 })
    expect(entriesOf(sql)).toEqual([])
    expect(entriesOf(sql, 'journal', 2)).toHaveLength(2)
  }))
})

describe('posting', () => {
  it('returns the result, or the refusal with its field after rolling back every write of the method', () => inDb((sql, storage) => {
    const { cash, equity } = accounts(sql)
    expect(posting(storage, () => { postEntries(sql, source(), pair(cash, equity, 100)); return { id: 1 } })).toEqual({ id: 1 })

    const result = posting(storage, () => {
      sql.exec("UPDATE accounts SET name = 'Diubah' WHERE id = ?", cash)
      unpostEntries(sql, { type: 'journal', id: 1 })
      postEntries(sql, source({ date: '2026-01-01' }), pair(cash, equity, 100))
      return { id: 1 }
    })
    expect(result).toEqual({ error: expect.stringMatching(/tanggal mulai/), field: 'date', status: 400 })
    expect(sql.exec<{ name: string }>('SELECT name FROM accounts WHERE id = ?', cash).one().name).not.toBe('Diubah')
    expect(entriesOf(sql)).toHaveLength(2)
  }))

  it('lets other errors through', () => inDb((_, storage) => {
    expect(() => posting(storage, () => { throw new TypeError('rusak') })).toThrow(TypeError)
  }))
})

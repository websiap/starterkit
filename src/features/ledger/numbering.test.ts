import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { claimNumber, nextNumber } from './numbering'
import { LedgerError } from './posting'

const inDb = <T>(test: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => test(state.storage.sql))

beforeEach(async () => {
  const { cookie } = await bootstrapAdmin()
  const answers = { baseCurrency: 'IDR', booksStartDate: '2026-11-01', fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'dagang' }
  expect((await call('/api/admin/ledger/setup', { method: 'POST', cookie, body: answers })).status).toBe(201)
})

const addJournal = (sql: SqlStorage, number: string) =>
  sql.exec<{ id: number }>("INSERT INTO journals (number, date, currency_code, exchange_rate, status, total) VALUES (?, '2026-11-10', 'IDR', '1', 'draft', 0) RETURNING id", number).one().id

describe('nextNumber', () => {
  it('hands out the sequence in order, padded', () => inDb((sql) => {
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JU-00001')
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JU-00002')
  }))

  it('skips numbers already taken', () => inDb((sql) => {
    addJournal(sql, 'JU-00001')
    addJournal(sql, 'JU-00002')
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JU-00003')
  }))

  it('follows the prefix, next number, and padding set for the type', () => inDb((sql) => {
    sql.exec("UPDATE sequences SET prefix = 'JRN/', next_number = 41, padding = 3 WHERE doc_type = 'journal'")
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JRN/041')
  }))
})

describe('claimNumber', () => {
  it('takes the typed number when no other document has it', () => inDb((sql) => {
    expect(claimNumber(sql, 'journal', 'journals', 'MANUAL-1', null)).toBe('MANUAL-1')
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JU-00001')
  }))

  it('refuses a typed number another document has, on the number field', () => inDb((sql) => {
    addJournal(sql, 'JU-00007')
    try { claimNumber(sql, 'journal', 'journals', 'JU-00007', null) } catch (error) {
      expect(error).toBeInstanceOf(LedgerError)
      expect(error).toMatchObject({ message: 'Nomor JU-00007 sudah dipakai.', field: 'number' })
      return
    }
    throw new Error('expected a LedgerError')
  }))

  it('lets a document keep its own number, and does not spend the sequence on it', () => inDb((sql) => {
    const id = addJournal(sql, 'JU-00007')
    expect(claimNumber(sql, 'journal', 'journals', 'JU-00007', { id, number: 'JU-00007' })).toBe('JU-00007')
    expect(claimNumber(sql, 'journal', 'journals', '', { id, number: 'JU-00007' })).toBe('JU-00007')
    expect(nextNumber(sql, 'journal', 'journals')).toBe('JU-00001')
  }))

  it('draws the next number for a new document that types none', () => inDb((sql) => {
    expect(claimNumber(sql, 'journal', 'journals', '', null)).toBe('JU-00001')
  }))
})

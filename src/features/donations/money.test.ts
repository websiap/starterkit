import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { MONEY_MAX, MONEY_MIN, displayAmount, formatAmount, fromSqlMoney, isCurrency, legacyAmount, parseAmount, share, sumAmounts, toSqlMoney } from './money'

const ABOVE_SAFE = 2n ** 53n + 1n // 9007199254740993: the first integer a JS number cannot hold

describe('parsing and formatting', () => {
  it('reads canonical decimal strings into stored units', () => {
    expect(parseAmount('150000', 'IDR')).toBe(150_000n)
    expect(parseAmount('12.50', 'MYR')).toBe(1250n)
    expect(parseAmount('12.5', 'MYR')).toBe(1250n)
    expect(parseAmount('12', 'MYR')).toBe(1200n)
    expect(parseAmount('-0.05', 'MYR')).toBe(-5n)
    expect(parseAmount(MONEY_MAX.toString(), 'IDR')).toBe(MONEY_MAX)
    expect(parseAmount(MONEY_MIN.toString(), 'IDR')).toBe(MONEY_MIN)
  })

  it('refuses what it would have to round or guess', () => {
    for (const [value, currency] of [
      ['150000.5', 'IDR'], ['12.505', 'MYR'], ['150.000', 'IDR'], ['1,5', 'MYR'], ['+5', 'IDR'], ['1e3', 'IDR'], [' 5', 'IDR'],
      ['', 'IDR'], ['.5', 'MYR'], ['5.', 'MYR'], [(MONEY_MAX + 1n).toString(), 'IDR'], ['92233720368547758.08', 'MYR'],
    ] as const) expect(parseAmount(value, currency), `${value} ${currency}`).toBeNull()
    expect(parseAmount(150000, 'IDR')).toBeNull()
    expect(parseAmount(150000n, 'IDR')).toBeNull()
  })

  it('formats stored units back to the same canonical string', () => {
    expect(formatAmount(1250n, 'MYR')).toBe('12.50')
    expect(formatAmount(5n, 'MYR')).toBe('0.05')
    expect(formatAmount(-5n, 'MYR')).toBe('-0.05')
    expect(formatAmount(150_000n, 'IDR')).toBe('150000')
    for (const units of [0n, 1n, -1n, ABOVE_SAFE, MONEY_MAX, MONEY_MIN])
      for (const currency of ['IDR', 'MYR'] as const) expect(parseAmount(formatAmount(units, currency), currency)).toBe(units)
  })

  it('crosses JSON as a string without losing a digit', () => {
    const body = JSON.stringify({ amount: formatAmount(MONEY_MAX, 'IDR'), currency: 'IDR' })
    const received = JSON.parse(body) as { amount: unknown; currency: unknown }
    expect(isCurrency(received.currency) && parseAmount(received.amount, received.currency)).toBe(MONEY_MAX)
    // The reason for strings: as a JSON number the same value comes back changed.
    expect(BigInt(JSON.parse(`{"amount":${MONEY_MAX}}`).amount)).not.toBe(MONEY_MAX)
    expect(() => JSON.stringify({ amount: 1n })).toThrow()
  })

  it('displays amounts the Indonesian way, exactly', () => {
    expect(displayAmount(150_000n, 'IDR')).toBe('Rp 150.000')
    expect(displayAmount(123_456_789n, 'MYR')).toBe('RM 1.234.567,89')
    expect(displayAmount(-1250n, 'MYR')).toBe('-RM 12,50')
    expect(displayAmount(MONEY_MAX, 'IDR')).toBe('Rp 9.223.372.036.854.775.807')
  })

  it('knows only the configured currencies', () => {
    expect(isCurrency('IDR')).toBe(true)
    expect(isCurrency('USD')).toBe(false)
    expect(isCurrency('toString')).toBe(false)
  })
})

describe('arithmetic', () => {
  it('sums exactly and refuses a total outside the INTEGER range', () => {
    expect(sumAmounts([ABOVE_SAFE, ABOVE_SAFE, 1n])).toBe(2n * ABOVE_SAFE + 1n)
    expect(sumAmounts([])).toBe(0n)
    expect(sumAmounts([MONEY_MAX, 1n])).toBeNull()
    expect(sumAmounts([MONEY_MAX, 1n, -1n])).toBeNull() // checked at every step, like SQLite's sum()
  })

  it('rounds a share once, half away from zero', () => {
    expect(share(100_000n, 250n, 10_000n)).toBe(2500n) // 2.5% of Rp 100.000
    expect(share(5n, 1n, 2n)).toBe(3n) // 2.5 → 3
    expect(share(-5n, 1n, 2n)).toBe(-3n)
    expect(share(7n, 1n, 2n)).toBe(4n)
    expect(share(3n, 1n, 3n)).toBe(1n)
    expect(share(149n, 1n, 100n)).toBe(1n) // 1.49 → 1
    expect(share(150n, 1n, 100n)).toBe(2n) // 1.5 → 2
    expect(share(MONEY_MAX, 2n, 1n)).toBeNull()
    expect(share(MONEY_MAX, 1n, 2n)).toBe(MONEY_MAX / 2n + 1n)
    expect(() => share(1n, 1n, 0n)).toThrow()
  })

  it('scales legacy whole amounts and refuses what does not fit', () => {
    expect(legacyAmount('150000', 'IDR')).toBe(150_000n)
    expect(legacyAmount('150', 'MYR')).toBe(15_000n)
    expect(legacyAmount('999999999999999999999', 'IDR')).toBeNull() // fits decimal(21,0), not INTEGER
    expect(legacyAmount('92233720368547759', 'MYR')).toBeNull() // fits as ringgit, not as sen
    expect(legacyAmount('1500.00', 'IDR')).toBeNull()
  })
})

describe('in SQLite (Durable Object storage)', () => {
  const inObject = <R>(callback: (sql: SqlStorage) => R) =>
    runInDurableObject(env.DB.get(env.DB.idFromName('money-proof')), (_, state) => {
      const sql = state.storage.sql
      sql.exec('DROP TABLE IF EXISTS proof_money')
      sql.exec('CREATE TABLE proof_money (amount INTEGER NOT NULL) STRICT')
      return callback(sql)
    })
  const insert = (sql: SqlStorage, units: bigint) => sql.exec('INSERT INTO proof_money (amount) VALUES (?)', toSqlMoney(units))
  const readText = (sql: SqlStorage) => sql.exec<{ amount: string }>('SELECT CAST(amount AS TEXT) AS amount FROM proof_money ORDER BY rowid').toArray().map(row => fromSqlMoney(row.amount))

  it('refuses a bigint parameter: amounts are bound as decimal strings', () => inObject(sql => {
    expect(() => sql.exec('INSERT INTO proof_money (amount) VALUES (?)', ABOVE_SAFE as unknown as number)).toThrow()
  }))

  it('stores decimal strings as exact integers and returns them exactly as text', () => inObject(sql => {
    for (const units of [ABOVE_SAFE, MONEY_MAX, MONEY_MIN, 0n]) insert(sql, units)
    expect(sql.exec<{ type: string }>('SELECT DISTINCT typeof(amount) AS type FROM proof_money').toArray()).toEqual([{ type: 'integer' }])
    expect(readText(sql)).toEqual([ABOVE_SAFE, MONEY_MAX, MONEY_MIN, 0n])
  }))

  it('rounds an integer above 2^53 read as a number: never read money without the text cast', () => inObject(sql => {
    insert(sql, ABOVE_SAFE)
    const asNumber = sql.exec<{ amount: number }>('SELECT amount FROM proof_money').one().amount
    expect(BigInt(asNumber)).not.toBe(ABOVE_SAFE)
  }))

  it('a STRICT column refuses fractions, junk and out-of-range text', () => inObject(sql => {
    expect(() => sql.exec('INSERT INTO proof_money (amount) VALUES (?)', 1.5)).toThrow(/REAL/)
    expect(() => sql.exec('INSERT INTO proof_money (amount) VALUES (?)', '12abc')).toThrow(/TEXT/)
    expect(() => sql.exec('INSERT INTO proof_money (amount) VALUES (?)', (MONEY_MAX + 1n).toString())).toThrow()
    expect(() => toSqlMoney(MONEY_MAX + 1n)).toThrow(RangeError)
  }))

  it('CAST(text AS INTEGER) clamps out-of-range values silently: check the range before binding', () => inObject(sql => {
    const cast = sql.exec<{ value: string }>('SELECT CAST(CAST(? AS INTEGER) AS TEXT) AS value', (MONEY_MAX + 1n).toString()).one().value
    expect(fromSqlMoney(cast)).toBe(MONEY_MAX)
  }))

  it('sum() is exact past 2^53 and throws on overflow; total() is a REAL', () => inObject(sql => {
    insert(sql, ABOVE_SAFE)
    insert(sql, ABOVE_SAFE)
    const sum = () => fromSqlMoney(sql.exec<{ total: string | null }>('SELECT CAST(sum(amount) AS TEXT) AS total FROM proof_money').one().total)
    expect(sum()).toBe(2n * ABOVE_SAFE)
    expect(sql.exec<{ type: string }>('SELECT typeof(total(amount)) AS type FROM proof_money').one().type).toBe('real')
    insert(sql, MONEY_MAX)
    expect(sum).toThrow(/integer overflow/)
    sql.exec('DELETE FROM proof_money')
    expect(sum()).toBeNull()
  }))
})

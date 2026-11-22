// Money (docs/donations/DESIGN.md §3, "Monetary representation"). Pure: the server and the browser use it.
//
// An amount is a bigint in the currency's stored unit (IDR: rupiah, exponent 0; MYR: sen, exponent 2), always with
// its currency. Across HTTP it is a canonical decimal string ("150000", "12.50"), never a JSON number. In SQLite it is
// an INTEGER in a STRICT table, bound as that decimal string and read back with `CAST(column AS TEXT)`:
// - the Durable Object's SQL API refuses a bigint parameter, and returns an INTEGER above 2^53 as a rounded number;
// - `CAST(text AS INTEGER)` silently clamps an out-of-range value to the int64 limit, so the range is checked here
//   before binding (`toSqlMoney`);
// - `sum()` throws on int64 overflow, which is the wanted failure; `total()` returns a REAL and is never used for money.
// Proved in money.test.ts.

export const CURRENCIES = {
  IDR: { exponent: 0, symbol: 'Rp' },
  MYR: { exponent: 2, symbol: 'RM' },
} as const

export type Currency = keyof typeof CURRENCIES

/** The range of a SQLite INTEGER (signed 64-bit). Every stored amount and every total stays inside it. */
export const MONEY_MIN = -(2n ** 63n)
export const MONEY_MAX = 2n ** 63n - 1n

export const isCurrency = (value: unknown): value is Currency => typeof value === 'string' && Object.hasOwn(CURRENCIES, value)

const inRange = (units: bigint) => units >= MONEY_MIN && units <= MONEY_MAX

/**
 * A canonical decimal string as stored units, or null: an optional `-`, digits without grouping or a leading `+`,
 * and at most the currency's exponent of decimals ("12.5" and "12.50" are 1250 sen; "12.505" is refused, never
 * rounded). Only strings: a JSON number may already have lost digits.
 */
export function parseAmount(value: unknown, currency: Currency): bigint | null {
  if (typeof value !== 'string' || value.length > 40) return null
  const { exponent } = CURRENCIES[currency]
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value)
  if (!match) return null
  const [, sign, whole, fraction = ''] = match
  if (fraction.length > exponent) return null
  const units = BigInt(whole + fraction.padEnd(exponent, '0')) * (sign ? -1n : 1n)
  return inRange(units) ? units : null
}

/** Stored units as the canonical decimal string: 1250 sen → "12.50", 150000 rupiah → "150000". */
export function formatAmount(units: bigint, currency: Currency): string {
  const { exponent } = CURRENCIES[currency]
  const digits = (units < 0n ? -units : units).toString().padStart(exponent + 1, '0')
  const whole = digits.slice(0, digits.length - exponent)
  const fraction = exponent ? `.${digits.slice(-exponent)}` : ''
  return `${units < 0n ? '-' : ''}${whole}${fraction}`
}

/** For people: "Rp 150.000", "RM 1.234,50". Exact for any stored amount (Intl formats a decimal string exactly). */
export function displayAmount(units: bigint, currency: Currency): string {
  const { exponent, symbol } = CURRENCIES[currency]
  const number = new Intl.NumberFormat('id-ID', { minimumFractionDigits: exponent, maximumFractionDigits: exponent })
    .format(formatAmount(units, currency) as unknown as number)
  return units < 0n ? `-${symbol} ${number.replace('-', '')}` : `${symbol} ${number}`
}

/** `displayAmount` for a decimal string as it travels over HTTP ("24600000", "500.00"); null or malformed shows zero. */
export function displayDecimal(value: string | null, currency: Currency): string {
  return displayAmount(value === null ? 0n : (parseAmount(value, currency) ?? 0n), currency)
}

/** The sum, or null when it leaves the INTEGER range (a total to refuse, not to wrap or round). */
export function sumAmounts(values: Iterable<bigint>): bigint | null {
  let total = 0n
  for (const value of values) {
    total += value
    if (!inRange(total)) return null
  }
  return total
}

/**
 * `amount × numerator / denominator`, rounded once, half away from zero (2.5 → 3, -2.5 → -3). For rates in basis
 * points: `share(amount, 250n, 10_000n)` is 2.5%. Null when the result leaves the INTEGER range.
 */
export function share(amount: bigint, numerator: bigint, denominator: bigint): bigint | null {
  if (denominator <= 0n) throw new RangeError('denominator must be positive')
  const product = amount * numerator
  const negative = product < 0n
  const magnitude = negative ? -product : product
  const rounded = (magnitude * 2n + denominator) / (denominator * 2n)
  const result = negative ? -rounded : rounded
  return inRange(result) ? result : null
}

/** The value to bind for an INTEGER money column: its decimal string. Throws outside the INTEGER range. */
export function toSqlMoney(units: bigint): string {
  if (!inRange(units)) throw new RangeError('amount outside the INTEGER range')
  return units.toString()
}

/** A money column read as `CAST(column AS TEXT)`, or a `sum()` cast the same way (null for no rows). */
export function fromSqlMoney(text: string | null): bigint | null {
  if (text === null) return null
  if (!/^-?\d+$/.test(text)) throw new TypeError('money column not read as integer text')
  return BigInt(text)
}

/**
 * A legacy DonasiAja amount (`decimal(21,0)`, whole units of the currency) as stored units: IDR unchanged, MYR × 100.
 * Null when it is not a whole number or does not fit: such a row goes to the migration exceptions, never rounded.
 */
export function legacyAmount(value: string, currency: Currency): bigint | null {
  if (!/^-?\d{1,21}$/.test(value.trim())) return null
  const units = BigInt(value.trim()) * 10n ** BigInt(CURRENCIES[currency].exponent)
  return inRange(units) ? units : null
}

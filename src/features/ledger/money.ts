// Money arithmetic of the books (ADR 0001). Amounts are integers in a currency's minor unit, quantities in
// thousandths, percentages in hundredths of a percent, exchange rates TEXT decimals. All multiplication and division
// goes through BigInt, rounding half away from zero. Pure: shared by the browser (previews) and the server (totals).

/** Exchange rates carry at most this many decimals; they are scaled by 10^RATE_DECIMALS for arithmetic. */
export const RATE_DECIMALS = 10
const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS)

/** n / d rounded half away from zero (d > 0). */
export function divRound(n: bigint, d: bigint): bigint {
  const q = n / d
  const r = n % d
  if (r * 2n >= d) return q + 1n
  if (r * 2n <= -d) return q - 1n
  return q
}

const safe = (value: bigint, what: string): number => {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${what} terlalu besar.`)
  return Number(value)
}

/**
 * A rate as typed (`15850.25`, `0.0000631`), normalized (no trailing zeros), or null when it is not a positive
 * decimal with a dot, at most 10 decimals and 13 whole digits.
 */
export function parseRate(text: string): string | null {
  const match = /^(\d{1,13})(?:\.(\d{1,10}))?$/.exec(text.trim())
  if (!match) return null
  const whole = match[1]!.replace(/^0+(?=\d)/, '')
  const fraction = (match[2] ?? '').replace(/0+$/, '')
  if (/^0*$/.test(whole + fraction)) return null
  return fraction ? `${whole}.${fraction}` : whole
}

/** A valid rate scaled by 10^10. */
function scaledRate(rate: string): bigint {
  const normal = parseRate(rate)
  if (!normal) throw new RangeError(`Kurs tidak valid: ${rate}`)
  const [whole, fraction = ''] = normal.split('.')
  return BigInt(whole!) * RATE_SCALE + BigInt(fraction.padEnd(RATE_DECIMALS, '0'))
}

/**
 * An amount in the source currency (minor units, `sourcePrecision` decimals) converted to the base currency at
 * `rate` (base units per one source unit), rounded half away from zero.
 */
export function toBase(amount: number, rate: string, sourcePrecision: number, basePrecision: number): number {
  if (rate === '1' && sourcePrecision === basePrecision) return amount
  const shift = basePrecision - sourcePrecision
  const numerator = BigInt(amount) * scaledRate(rate) * (shift > 0 ? 10n ** BigInt(shift) : 1n)
  const denominator = RATE_SCALE * (shift < 0 ? 10n ** BigInt(-shift) : 1n)
  return safe(divRound(numerator, denominator), 'Nominal')
}

export type Sided = { debit: number; credit: number }
export type Converted<T extends Sided> = T & { baseDebit: number; baseCredit: number }

/**
 * Converts a source's entries to the base currency. They must balance in the source currency; after conversion, a
 * rounding difference goes to the largest entry on the smaller side (ADR 0001), so the base amounts balance too.
 */
export function balanceInBase<T extends Sided>(entries: T[], rate: string, sourcePrecision: number, basePrecision: number): Converted<T>[] {
  const debit = entries.reduce((sum, e) => sum + e.debit, 0)
  const credit = entries.reduce((sum, e) => sum + e.credit, 0)
  if (debit !== credit) throw new RangeError(`Debit dan kredit tidak seimbang: ${debit} lawan ${credit}.`)
  const converted = entries.map((entry) => ({
    ...entry,
    baseDebit: entry.debit ? toBase(entry.debit, rate, sourcePrecision, basePrecision) : 0,
    baseCredit: entry.credit ? toBase(entry.credit, rate, sourcePrecision, basePrecision) : 0,
  }))
  const difference = converted.reduce((sum, e) => sum + e.baseDebit - e.baseCredit, 0)
  if (difference !== 0) {
    const side = difference > 0 ? 'baseCredit' : 'baseDebit'
    let target = -1
    converted.forEach((entry, index) => { if (entry[side] > 0 && (target < 0 || entry[side] > converted[target]![side])) target = index })
    if (target < 0) throw new RangeError('Selisih pembulatan tidak bisa ditempatkan.')
    converted[target]![side] += Math.abs(difference)
  }
  return converted
}

/** A line's amount: quantity (thousandths) × unit price, less a discount (hundredths of a percent), each rounded. */
export function lineAmount(quantity: number, unitPrice: number, discountRate: number): number {
  const gross = divRound(BigInt(quantity) * BigInt(unitPrice), 1000n)
  const discount = divRound(gross * BigInt(discountRate), 10000n)
  return safe(gross - discount, 'Nominal baris')
}

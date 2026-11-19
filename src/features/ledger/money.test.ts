import { describe, expect, it } from 'vitest'
import { balanceInBase, divRound, lineAmount, parseRate, taxExcluded, taxGroups, taxIncluded, toBase } from './money'

describe('divRound', () => {
  it('rounds half away from zero', () => {
    expect(divRound(5n, 2n)).toBe(3n)
    expect(divRound(-5n, 2n)).toBe(-3n)
    expect(divRound(4n, 3n)).toBe(1n)
    expect(divRound(5n, 3n)).toBe(2n)
    expect(divRound(-4n, 3n)).toBe(-1n)
    expect(divRound(0n, 7n)).toBe(0n)
  })
})

describe('parseRate', () => {
  it('reads a positive decimal with up to 10 decimals', () => {
    expect(parseRate('1')).toBe('1')
    expect(parseRate('15850.25')).toBe('15850.25')
    expect(parseRate('0.0000631')).toBe('0.0000631')
    expect(parseRate(' 105.50 ')).toBe('105.5')
    expect(parseRate('16000.')).toBeNull()
  })

  it('refuses zero, negatives, commas, and too many digits', () => {
    for (const bad of ['0', '0.000', '-1', '1,5', 'abc', '', '1.00000000001', '12345678901234.5']) expect(parseRate(bad)).toBeNull()
  })
})

describe('toBase', () => {
  it('keeps base-currency amounts as they are', () => {
    expect(toBase(1234567, '1', 0, 0)).toBe(1234567)
  })

  it('converts between precisions', () => {
    // USD 12,34 (cents) at Rp 15.850,25 → Rp 195.592 (195.592,085)
    expect(toBase(1234, '15850.25', 2, 0)).toBe(195592)
    // JPY 1.000 at Rp 105,5 → Rp 105.500
    expect(toBase(1000, '105.5', 0, 0)).toBe(105500)
    // IDR 1.000.000 into a USD base (2 decimals) at 0,0000631 → US$ 63,10
    expect(toBase(1000000, '0.0000631', 0, 2)).toBe(6310)
    // half away from zero: USD 0,01 at 50 → Rp 0,5 → 1
    expect(toBase(1, '50', 2, 0)).toBe(1)
  })
})

describe('balanceInBase', () => {
  it('converts every entry and leaves balanced ones alone', () => {
    const entries = balanceInBase([{ debit: 10000, credit: 0 }, { debit: 0, credit: 10000 }], '15850', 2, 0)
    expect(entries).toEqual([{ debit: 10000, credit: 0, baseDebit: 1585000, baseCredit: 0 }, { debit: 0, credit: 10000, baseDebit: 0, baseCredit: 1585000 }])
  })

  it('puts the rounding difference on the largest entry of the smaller side', () => {
    // JPY 3 against 1 + 1 + 1 at 105,5: 316,5 → 317 against 106 × 3 = 318.
    const entries = balanceInBase([{ debit: 3, credit: 0 }, { debit: 0, credit: 1 }, { debit: 0, credit: 1 }, { debit: 0, credit: 1 }], '105.5', 0, 0)
    expect(entries.map((e) => e.baseDebit)).toEqual([318, 0, 0, 0])
    expect(entries.map((e) => e.baseCredit)).toEqual([0, 106, 106, 106])

    // USD 1,00 against 0,33 + 0,33 + 0,34 at 15.555,5: 15.556 against 5.133 + 5.133 + 5.289 = 15.555.
    const split = balanceInBase([{ debit: 100, credit: 0 }, { debit: 0, credit: 33 }, { debit: 0, credit: 33 }, { debit: 0, credit: 34 }], '15555.5', 2, 0)
    expect(split.map((e) => e.baseCredit)).toEqual([0, 5133, 5133, 5290])
    expect(split.reduce((s, e) => s + e.baseDebit, 0)).toBe(split.reduce((s, e) => s + e.baseCredit, 0))
  })

  it('balances after conversion for many random sets', () => {
    let seed = 7
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
    for (let round = 0; round < 500; round++) {
      const credits = Array.from({ length: 1 + random(6) }, () => 1 + random(1_000_000))
      const total = credits.reduce((s, c) => s + c, 0)
      const rate = `${1 + random(20000)}.${random(10000)}`
      const entries = balanceInBase([{ debit: total, credit: 0 }, ...credits.map((credit) => ({ debit: 0, credit }))], rate, random(3), random(3))
      expect(entries.reduce((s, e) => s + e.baseDebit, 0)).toBe(entries.reduce((s, e) => s + e.baseCredit, 0))
    }
  })

  it('refuses entries that do not balance in their own currency', () => {
    expect(() => balanceInBase([{ debit: 10, credit: 0 }, { debit: 0, credit: 9 }], '1', 0, 0)).toThrow(/tidak seimbang/i)
  })
})

describe('lineAmount', () => {
  it('multiplies quantity (thousandths) by price and takes the discount off, rounding each step', () => {
    expect(lineAmount(1000, 150000, 0)).toBe(150000)
    expect(lineAmount(1500, 33333, 0)).toBe(50000) // 49.999,5 → 50.000
    expect(lineAmount(2000, 100000, 1000)).toBe(180000) // 10%
    expect(lineAmount(3000, 33333, 250)).toBe(97499) // 99.999 − 2.500 (2,5% of 99.999 = 2.499,975 → 2.500)
  })
})

describe('tax', () => {
  it('adds tax on an amount before tax, rounded half away from zero', () => {
    expect(taxExcluded(100_000, 1100)).toBe(11_000)
    expect(taxExcluded(4, 1100)).toBe(0)
    expect(taxExcluded(5, 1100)).toBe(1) // 0.55
    expect(taxExcluded(100, 0)).toBe(0)
    expect(taxExcluded(-5, 1100)).toBe(-1)
    expect(taxExcluded(9_000_000_000_000_000, 1200)).toBe(1_080_000_000_000_000)
  })

  it('extracts tax from an amount that includes it (AC-F2-03)', () => {
    expect(taxIncluded(111_000, 1100)).toBe(11_000)
    expect(111_000 - taxIncluded(111_000, 1100)).toBe(100_000)
    expect(taxIncluded(112_000, 1200)).toBe(12_000)
    expect(taxIncluded(1_000, 1100)).toBe(99) // 99.099
    expect(taxIncluded(1_000, 0)).toBe(0)
    expect(taxIncluded(-111_000, 1100)).toBe(-11_000)
  })

  it('rounds once per rate, not per line (AC-F2-03)', () => {
    // Exclusive: 11% of 4 is 0.44 per line (0 each, 0 in all), but 11% of 12 is 1.32.
    const lines = [{ amount: 4, rate: 1100 }, { amount: 4, rate: 1100 }, { amount: 4, rate: 1100 }]
    expect(lines.reduce((sum, line) => sum + taxExcluded(line.amount, line.rate), 0)).toBe(0)
    expect(taxGroups(lines, false)).toEqual({ groups: [{ rate: 1100, base: 12, tax: 1 }], net: 12, tax: 1, total: 13 })
    // Inclusive: 11% inside 5 is 0.495 per line (0 each), but inside 15 it is 1.486.
    const inclusive = [{ amount: 5, rate: 1100 }, { amount: 5, rate: 1100 }, { amount: 5, rate: 1100 }]
    expect(inclusive.reduce((sum, line) => sum + taxIncluded(line.amount, line.rate), 0)).toBe(0)
    expect(taxGroups(inclusive, true)).toEqual({ groups: [{ rate: 1100, base: 14, tax: 1 }], net: 14, tax: 1, total: 15 })
  })

  it('groups by rate, keeps untaxed lines, and orders groups by rate', () => {
    const result = taxGroups([
      { amount: 111_000, rate: 1100 }, { amount: 50_000, rate: 0 }, { amount: 112_000, rate: 1200 }, { amount: 222_000, rate: 1100 },
    ], true)
    expect(result.groups).toEqual([{ rate: 1100, base: 300_000, tax: 33_000 }, { rate: 1200, base: 100_000, tax: 12_000 }])
    expect(result).toMatchObject({ net: 450_000, tax: 45_000, total: 495_000 })
    expect(taxGroups([], false)).toEqual({ groups: [], net: 0, tax: 0, total: 0 })
    expect(taxGroups([{ amount: 70_000, rate: 0 }], false)).toEqual({ groups: [], net: 70_000, tax: 0, total: 70_000 })
  })

  it('refuses a rate outside 0 to 100%', () => {
    expect(() => taxExcluded(100, -1)).toThrow(RangeError)
    expect(() => taxIncluded(100, 10_001)).toThrow(RangeError)
    expect(() => taxExcluded(100, 11.5)).toThrow(RangeError)
  })
})

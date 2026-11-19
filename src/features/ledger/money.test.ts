import { describe, expect, it } from 'vitest'
import { balanceInBase, divRound, lineAmount, parseRate, toBase } from './money'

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

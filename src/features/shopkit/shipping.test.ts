import { describe, expect, it } from 'vitest'
import { chargeableKg, lineGrams, rateFor, shippingCost, volumeGrams, type CourierRate } from './shipping'

describe('weights', () => {
  it('uses the volume weight (P × L × T / 6000) when it is larger', () => {
    expect(volumeGrams(30, 20, 10)).toBe(1000)
    expect(volumeGrams(null, 20, 10)).toBeNull()
    expect(volumeGrams(0, 20, 10)).toBeNull()
    expect(lineGrams(200, { length: 30, width: 20, height: 10 }, 2)).toBe(2000)
    expect(lineGrams(1500, { length: 30, width: 20, height: 10 }, 2)).toBe(3000)
    expect(lineGrams(200, { length: null, width: null, height: null }, 3)).toBe(600)
  })

  it('rounds to chargeable kilograms, at least one', () => {
    expect([200, 1000, 1001, 1300, 1301, 2999].map((g) => chargeableKg(g, 'ceil'))).toEqual([1, 1, 2, 2, 2, 3])
    expect([200, 1000, 1300, 1301, 2999].map((g) => chargeableKg(g, 'tolerance'))).toEqual([1, 1, 1, 2, 3])
    expect([200, 1500].map((g) => chargeableKg(g, 'exact'))).toEqual([1, 1.5])
  })
})

describe('rates', () => {
  const rates: CourierRate[] = [
    { region: '', kind: 'per_kg', price: 30_000, estimate: '3-5 hari' },
    { region: '35', kind: 'per_kg', price: 15_000, estimate: '2-3 hari' },
    { region: '35.78', kind: 'flat', price: 10_000, estimate: '1 hari' },
    { region: '35.78.01', kind: 'flat', price: 0, estimate: '' },
  ]

  it('takes the most specific region that holds the kecamatan', () => {
    expect(rateFor(rates, '35.78.01')?.price).toBe(0)
    expect(rateFor(rates, '35.78.02')?.price).toBe(10_000)
    expect(rateFor(rates, '35.07.23')?.price).toBe(15_000)
    expect(rateFor(rates, '11.01.01')?.price).toBe(30_000)
    expect(rateFor(rates.slice(1), '11.01.01')).toBeNull()
    // "35.7" is not a prefix region of "35.78.01": codes match by whole segments.
    expect(rateFor([{ region: '35.7', kind: 'flat', price: 1, estimate: '' }], '35.78.01')).toBeNull()
  })

  it('prices a flat rate once and a per-kg rate by chargeable weight', () => {
    expect(shippingCost(rates[2]!, 4200, 'ceil')).toBe(10_000)
    expect(shippingCost(rates[1]!, 1301, 'ceil')).toBe(30_000)
    expect(shippingCost(rates[1]!, 1301, 'tolerance')).toBe(30_000)
    expect(shippingCost(rates[1]!, 1250, 'tolerance')).toBe(15_000)
    expect(shippingCost(rates[1]!, 1250, 'exact')).toBe(18_750)
  })
})

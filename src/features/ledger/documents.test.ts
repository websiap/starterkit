import { describe, expect, it } from 'vitest'
import { addDays, documentTotals, parseDocumentBody, parseDocumentLines, splitProportional, type TotalsLine, type TotalsOptions } from './documents'

const line = (amount: number, taxRate = 0): TotalsLine => ({ quantity: 1000, unitPrice: amount, discountRate: 0, taxRate })
const options = (over: Partial<TotalsOptions> = {}): TotalsOptions => ({ inclusive: false, discountKind: 'percent', discountValue: 0, adjustment: 0, ...over })

/** The entries an invoice posts, as S2 will: receivable and discount debited; income, tax, and a positive adjustment credited. */
function balance(totals: ReturnType<typeof documentTotals>) {
  const debit = totals.total + totals.discountTotal + Math.max(0, -totals.adjustment)
  const credit = totals.nets.reduce((sum, net) => sum + net, 0) + totals.taxTotal + Math.max(0, totals.adjustment)
  return { debit, credit }
}

describe('splitProportional', () => {
  it('adds up to the total, the leftover going to the largest weight', () => {
    expect(splitProportional(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(splitProportional(100, [1, 5, 1])).toEqual([14, 72, 14])
    expect(splitProportional(7, [0, 0, 3])).toEqual([0, 0, 7])
  })

  it('splits nothing without a basis', () => {
    expect(splitProportional(0, [0, 0])).toEqual([0, 0])
    expect(() => splitProportional(5, [0, 0])).toThrow(RangeError)
  })
})

describe('documentTotals', () => {
  it('totals lines without discount or tax', () => {
    const totals = documentTotals([line(100_000), line(50_000)], options())
    expect(totals).toMatchObject({ amounts: [100_000, 50_000], nets: [100_000, 50_000], subtotal: 150_000, discountTotal: 0, groups: [], netTotal: 150_000, taxTotal: 0, total: 150_000 })
  })

  it('applies the line quantity, price, and discount', () => {
    // 2,5 × 10.000 = 25.000, less 10% = 22.500
    const totals = documentTotals([{ quantity: 2500, unitPrice: 10_000, discountRate: 1000, taxRate: 0 }], options())
    expect(totals.amounts).toEqual([22_500])
    expect(totals.total).toBe(22_500)
  })

  it('adds tax per rate on prices that exclude it', () => {
    const totals = documentTotals([line(100_000, 1100), line(50_000, 1100), line(30_000)], options())
    expect(totals.groups).toEqual([{ rate: 1100, base: 150_000, tax: 16_500 }])
    expect(totals).toMatchObject({ subtotal: 180_000, netTotal: 180_000, taxTotal: 16_500, total: 196_500 })
  })

  it('takes the tax out of prices that include it', () => {
    const totals = documentTotals([line(111_000, 1100), line(55_500, 1100)], options({ inclusive: true }))
    expect(totals.groups).toEqual([{ rate: 1100, base: 150_000, tax: 16_500 }])
    expect(totals).toMatchObject({ subtotal: 166_500, netTotal: 150_000, taxTotal: 16_500, total: 166_500, nets: [100_000, 50_000] })
  })

  it('computes the tax after a document discount split across the rates', () => {
    // 180.000 less 10% = 18.000: 3.000 off the untaxed 30.000, 15.000 off the taxed 150.000
    const totals = documentTotals([line(100_000, 1100), line(50_000, 1100), line(30_000)], options({ discountValue: 1000 }))
    expect(totals.discountTotal).toBe(18_000)
    expect(totals.groups).toEqual([{ rate: 1100, base: 135_000, tax: 14_850 }])
    expect(totals).toMatchObject({ netTotal: 162_000, taxTotal: 14_850, total: 176_850, nets: [100_000, 50_000, 30_000] })
  })

  it('takes a discount by amount', () => {
    const totals = documentTotals([line(100_000, 1100)], options({ discountKind: 'amount', discountValue: 10_000 }))
    expect(totals).toMatchObject({ discountTotal: 10_000, taxTotal: 9_900, total: 99_900, nets: [100_000] })
  })

  it('adds the adjustment to the total, up or down', () => {
    expect(documentTotals([line(100_000)], options({ adjustment: 50 })).total).toBe(100_050)
    expect(documentTotals([line(100_000)], options({ adjustment: -50 })).total).toBe(99_950)
  })

  it('refuses a discount above the subtotal, 100%, a negative total, and a bad rate', () => {
    expect(() => documentTotals([line(1000)], options({ discountKind: 'amount', discountValue: 1001 }))).toThrow('Diskon melebihi subtotal.')
    expect(() => documentTotals([line(1000)], options({ discountValue: 10_001 }))).toThrow('Diskon maks. 100%.')
    expect(() => documentTotals([line(1000)], options({ adjustment: -1001 }))).toThrow('Total tidak boleh negatif.')
    expect(() => documentTotals([line(1000, 10_001)], options())).toThrow(RangeError)
  })

  it('handles a 100% discount, with and without tax in the prices', () => {
    for (const inclusive of [false, true]) {
      const totals = documentTotals([line(111_000, 1100)], options({ inclusive, discountValue: 10_000 }))
      expect(totals).toMatchObject({ netTotal: 0, taxTotal: 0, total: 0 })
      expect(balance(totals).debit).toBe(balance(totals).credit)
    }
  })

  it('totals a document with no lines as zero', () => {
    expect(documentTotals([], options())).toMatchObject({ amounts: [], nets: [], subtotal: 0, total: 0 })
  })

  it('balances for any mix of lines, rates, discounts, and adjustments (AC-F3-01)', () => {
    let seed = 12345
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n }
    const rates = [0, 1100, 1200, 500]
    for (let run = 0; run < 300; run++) {
      const lines = Array.from({ length: 1 + random(6) }, () => ({ quantity: 1 + random(5000), unitPrice: random(2_000_000), discountRate: random(3) ? 0 : random(3000), taxRate: rates[random(rates.length)]! }))
      const inclusive = random(2) === 1
      const kind = random(2) ? 'percent' : 'amount'
      const subtotal = documentTotals(lines, options()).subtotal
      const discountValue = kind === 'percent' ? random(10_001) : random(subtotal + 1)
      const adjustment = random(3) === 0 ? random(2001) - 1000 : 0
      let totals: ReturnType<typeof documentTotals>
      try { totals = documentTotals(lines, options({ inclusive, discountKind: kind, discountValue, adjustment })) } catch (error) {
        expect((error as Error).message).toBe('Total tidak boleh negatif.')
        continue
      }
      const { debit, credit } = balance(totals)
      expect(debit, JSON.stringify({ lines, inclusive, kind, discountValue, adjustment })).toBe(credit)
      expect(totals.nets.reduce((sum, net) => sum + net, 0)).toBe(totals.netTotal + totals.discountTotal)
      expect(totals.groups.reduce((sum, group) => sum + group.tax, 0)).toBe(totals.taxTotal)
    }
  })
})

describe('addDays', () => {
  it('moves a date forward across months and years', () => {
    expect(addDays('2026-11-19', 0)).toBe('2026-11-19')
    expect(addDays('2026-11-19', 30)).toBe('2026-12-19')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  })
})

describe('parseDocumentLines', () => {
  const good = { accountId: 4, quantity: 1000, unitPrice: 50_000 }

  it('reads lines and fills the optional fields', () => {
    expect(parseDocumentLines([{ ...good, description: '  Jasa  ' }])).toEqual([{ itemId: null, description: 'Jasa', accountId: 4, quantity: 1000, unitPrice: 50_000, discountRate: 0, taxRateId: null }])
  })

  it('points at the field that is wrong', () => {
    expect(parseDocumentLines([])).toMatchObject({ field: 'lines' })
    expect(parseDocumentLines([good, { ...good, accountId: 0 }])).toMatchObject({ field: 'lines.1.accountId' })
    expect(parseDocumentLines([{ ...good, quantity: 0 }])).toMatchObject({ field: 'lines.0.quantity' })
    expect(parseDocumentLines([{ ...good, unitPrice: -1 }])).toMatchObject({ field: 'lines.0.unitPrice' })
    expect(parseDocumentLines([{ ...good, unitPrice: 1.5 }])).toMatchObject({ field: 'lines.0.unitPrice' })
    expect(parseDocumentLines([{ ...good, discountRate: 10_001 }])).toMatchObject({ field: 'lines.0.discountRate' })
    expect(parseDocumentLines([{ ...good, taxRateId: 'x' }])).toMatchObject({ field: 'lines.0.taxRateId' })
    expect(parseDocumentLines([{ ...good, itemId: 0 }])).toMatchObject({ field: 'lines.0.itemId' })
    expect(parseDocumentLines([{ ...good, description: 'x'.repeat(501) }])).toMatchObject({ field: 'lines.0.description' })
    expect(parseDocumentLines(Array.from({ length: 501 }, () => good))).toMatchObject({ field: 'lines' })
  })
})

describe('parseDocumentBody', () => {
  const lines = [{ accountId: 4, quantity: 1000, unitPrice: 1000 }]

  it('defaults to exclusive prices and no discount', () => {
    expect(parseDocumentBody({ lines })).toMatchObject({ pricesIncludeTax: false, discountKind: 'percent', discountValue: 0, adjustment: 0 })
  })

  it('refuses a bad discount, tax mode, or adjustment', () => {
    expect(parseDocumentBody({ lines, pricesIncludeTax: 'yes' })).toMatchObject({ field: 'pricesIncludeTax' })
    expect(parseDocumentBody({ lines, discountKind: 'half' })).toMatchObject({ field: 'discountKind' })
    expect(parseDocumentBody({ lines, discountValue: -1 })).toMatchObject({ field: 'discountValue' })
    expect(parseDocumentBody({ lines, discountKind: 'percent', discountValue: 10_001 })).toMatchObject({ field: 'discountValue' })
    expect(parseDocumentBody({ lines, adjustment: 0.5 })).toMatchObject({ field: 'adjustment' })
    expect(parseDocumentBody({ lines, adjustment: -50 })).toMatchObject({ adjustment: -50 })
  })
})

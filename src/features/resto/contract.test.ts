import { describe, expect, it } from 'vitest'
import { MAX_MONEY, MAX_QTY, parseId, parseMoney, parseQty } from '@/features/resto/contract'

describe('parseMoney', () => {
  it('accepts non-negative safe integers up to the cap', () => {
    expect(parseMoney(0)).toBe(0)
    expect(parseMoney(15000)).toBe(15000)
    expect(parseMoney(MAX_MONEY)).toBe(MAX_MONEY)
  })

  it('rejects everything else', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, -Infinity, MAX_MONEY + 1, Number.MAX_SAFE_INTEGER + 1, '100', null, undefined, {}, [], true, 1e21]) expect(parseMoney(bad), String(bad)).toBeNull()
  })
})

describe('parseQty', () => {
  it('accepts positive integers up to the cap', () => {
    expect(parseQty(1)).toBe(1)
    expect(parseQty(MAX_QTY)).toBe(MAX_QTY)
  })

  it('rejects zero, negatives, fractions, non-numbers, and out-of-range values', () => {
    for (const bad of [0, -1, 0.5, NaN, Infinity, MAX_QTY + 1, '2', null, undefined]) expect(parseQty(bad), String(bad)).toBeNull()
  })

  it('keeps price x quantity within safe integers', () => {
    expect(Number.isSafeInteger(MAX_MONEY * MAX_QTY)).toBe(true)
  })
})

describe('parseId', () => {
  it('accepts positive integers and plain digit strings', () => {
    expect(parseId(7)).toBe(7)
    expect(parseId('42')).toBe(42)
  })

  it('rejects zero, signs, padding, fractions, exponents, and oversized values', () => {
    for (const bad of [0, -3, 1.2, '0', '-1', '01', '1.5', '1e3', ' 4', '12345678901234567', Number.MAX_SAFE_INTEGER + 1, null, undefined, {}]) expect(parseId(bad), String(bad)).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import type { RuleCondition } from './contract'
import { conditionFits, firstRule, ruleFits, type RuleLine, type RuleShape } from './rules'

const line = (description: string, amount: number, reference = '', account_id = 1): RuleLine => ({ account_id, description, reference, amount })
const rule = (patch: Partial<RuleShape> & { conditions: RuleCondition[] }): RuleShape => ({ account_id: null, direction: 'any', match: 'all', ...patch })
const text = (op: 'contains' | 'equals' | 'starts', value: string, field: 'description' | 'reference' = 'description'): RuleCondition => ({ field, op, value })
const amount = (op: 'equals' | 'gt' | 'lt' | 'between', value: number, value2: number | null = null): RuleCondition => ({ field: 'amount', op, value, value2 })

describe('conditions', () => {
  it('compares text without case or repeated spaces', () => {
    expect(conditionFits(text('contains', 'biaya adm'), line('BIAYA   ADM  JAN', -6500))).toBe(true)
    expect(conditionFits(text('contains', 'bunga'), line('BIAYA ADM', -6500))).toBe(false)
    expect(conditionFits(text('equals', 'biaya adm'), line('Biaya Adm', -1))).toBe(true)
    expect(conditionFits(text('equals', 'biaya'), line('Biaya Adm', -1))).toBe(false)
    expect(conditionFits(text('starts', 'trf'), line('TRF KE PT ABC', -1))).toBe(true)
    expect(conditionFits(text('starts', 'abc'), line('TRF KE PT ABC', -1))).toBe(false)
    expect(conditionFits(text('contains', 'inv-12', 'reference'), line('x', 1, 'Bayar INV-12'))).toBe(true)
    expect(conditionFits(text('contains', 'inv', 'reference'), line('INV', 1, ''))).toBe(false)
  })

  it('reads an amount without its sign', () => {
    expect(conditionFits(amount('equals', 6500), line('x', -6500))).toBe(true)
    expect(conditionFits(amount('equals', 6500), line('x', 6500))).toBe(true)
    expect(conditionFits(amount('gt', 1000), line('x', -1000))).toBe(false)
    expect(conditionFits(amount('gt', 1000), line('x', -1001))).toBe(true)
    expect(conditionFits(amount('lt', 1000), line('x', 999))).toBe(true)
    expect(conditionFits(amount('lt', 1000), line('x', 1000))).toBe(false)
    expect(conditionFits(amount('between', 100, 200), line('x', -100))).toBe(true)
    expect(conditionFits(amount('between', 100, 200), line('x', 200))).toBe(true)
    expect(conditionFits(amount('between', 100, 200), line('x', 201))).toBe(false)
  })
})

describe('rules', () => {
  const fee = [text('contains', 'biaya adm'), amount('lt', 10_000)]

  it('needs all or any of its conditions', () => {
    expect(ruleFits(rule({ conditions: fee }), line('BIAYA ADM', -6500))).toBe(true)
    expect(ruleFits(rule({ conditions: fee }), line('BIAYA ADM', -60_000))).toBe(false)
    expect(ruleFits(rule({ conditions: fee, match: 'any' }), line('BIAYA ADM', -60_000))).toBe(true)
    expect(ruleFits(rule({ conditions: fee, match: 'any' }), line('LAIN', -60_000))).toBe(false)
    expect(ruleFits(rule({ conditions: [] }), line('BIAYA ADM', -6500))).toBe(false)
  })

  it('reads its account and direction', () => {
    expect(ruleFits(rule({ conditions: fee, direction: 'out' }), line('BIAYA ADM', -6500))).toBe(true)
    expect(ruleFits(rule({ conditions: fee, direction: 'in' }), line('BIAYA ADM', -6500))).toBe(false)
    expect(ruleFits(rule({ conditions: [text('contains', 'bunga')], direction: 'in' }), line('BUNGA', 1250))).toBe(true)
    expect(ruleFits(rule({ conditions: [text('contains', 'bunga')], direction: 'out' }), line('BUNGA', 1250))).toBe(false)
    expect(ruleFits(rule({ conditions: fee, account_id: 2 }), line('BIAYA ADM', -6500, '', 1))).toBe(false)
    expect(ruleFits(rule({ conditions: fee, account_id: 1 }), line('BIAYA ADM', -6500, '', 1))).toBe(true)
  })

  it('picks the first rule in order that fits', () => {
    const first = { ...rule({ conditions: [text('contains', 'adm')] }), id: 'first' }
    const second = { ...rule({ conditions: [text('contains', 'biaya')] }), id: 'second' }
    expect(firstRule([first, second], line('BIAYA ADM', -1))?.id).toBe('first')
    expect(firstRule([second, first], line('BIAYA ADM', -1))?.id).toBe('second')
    expect(firstRule([first, second], line('GAJI', -1))).toBeUndefined()
  })
})

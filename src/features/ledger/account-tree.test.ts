import { describe, expect, it } from 'vitest'
import { accountSections, descendantIds, normalBalance } from './account-tree'
import type { Account } from './contract'

let next = 1
const account = (code: string, type: string, balance = 0, parent: Account | null = null, over: Partial<Account> = {}): Account =>
  ({ id: next++, code, name: code, type, parent_id: parent?.id ?? null, description: '', active: true, system_key: null, currency_code: null, version: 1, balance, entries: 0, children: 0, ...over })

describe('accountSections', () => {
  const cash = account('1-100', 'cash')
  const till = account('1-100-2', 'cash', 300, cash)
  const drawer = account('1-100-10', 'cash', 200, cash)
  const bank = account('1-200', 'bank', 1000)
  const loan = account('2-100', 'long-term-liability', -1500)
  const sales = account('4-100', 'income', 0, null, { active: false })
  const all = [loan, drawer, bank, sales, till, cash]

  it('groups by root type in order, a parent before its sub-accounts (codes compared as numbers), with totals on the normal side', () => {
    const sections = accountSections(all)
    expect(sections.map((s) => [s.label, s.total])).toEqual([['Aset', 1500], ['Liabilitas', 1500], ['Pendapatan', 0]])
    expect(sections[0]!.rows.map((r) => [r.account.code, r.depth, r.total])).toEqual([['1-100', 0, 500], ['1-100-2', 1, 300], ['1-100-10', 1, 200], ['1-200', 0, 1000]])
  })

  it('keeps the ancestors of what the filter keeps, and the full totals', () => {
    const sections = accountSections(all, (a) => a.code === '1-100-10')
    expect(sections.map((s) => s.rows.map((r) => [r.account.code, r.total]))).toEqual([[['1-100', 500], ['1-100-10', 200]]])
    expect(accountSections(all, (a) => a.active).map((s) => s.label)).toEqual(['Aset', 'Liabilitas'])
  })

  it('normal balances flip credit accounts', () => {
    expect(normalBalance('income', -700)).toBe(700)
    expect(normalBalance('expense', 700)).toBe(700)
  })

  it('descendantIds finds every level', () => {
    const child = account('1-100-2-1', 'cash', 0, till)
    expect([...descendantIds([...all, child], cash.id)].sort()).toEqual([cash.id, till.id, drawer.id, child.id].sort())
  })
})

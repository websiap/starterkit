import { describe, expect, it } from 'vitest'
import { addTotals, statementSections, subtractTotals, type StatementAccount } from './statement'

const account = (id: number, code: string, type: string, values: number[], parent_id: number | null = null): StatementAccount => ({ id, code, name: `Akun ${code}`, type, parent_id, values })

describe('statementSections', () => {
  // Values are debits minus credits, two columns.
  const accounts = [
    account(1, '1-10100', 'cash', [500, 800]),
    account(2, '1-10200', 'bank', [0, 0]),
    account(3, '1-10300', 'bank', [200, 0], 2),
    account(4, '1-10400', 'bank', [100, 50], 2),
    account(5, '4-10000', 'income', [-1_000, -1_500]),
    account(6, '4-10100', 'income', [-250, 0], 5),
    account(7, '5-10000', 'cost-of-goods-sold', [300, 400]),
    account(8, '6-10000', 'expense', [150, 0]),
    account(9, '2-10000', 'accounts-payable', [-700, -900]),
  ]

  it('lists a section as a tree with a subtotal per parent, on the section normal side', () => {
    const [current] = statementSections(accounts, ['current_asset'], 2)
    expect(current!.rows.map((row) => [row.code, row.depth, row.totals])).toEqual([
      ['1-10100', 0, [500, 800]],
      ['1-10200', 0, [300, 50]],
      ['1-10300', 1, [200, 0]],
      ['1-10400', 1, [100, 50]],
    ])
    expect(current!.totals).toEqual([800, 850])
  })

  it('flips credit-normal sections so income and liabilities are positive', () => {
    const [income, payable] = statementSections(accounts, ['income', 'current_liability'], 2)
    expect(income!.rows.map((row) => row.totals)).toEqual([[1_250, 1_500], [250, 0]])
    expect(income!.totals).toEqual([1_250, 1_500])
    expect(payable!.totals).toEqual([700, 900])
  })

  it('keeps sections in the requested order and empty ones empty', () => {
    const result = statementSections(accounts, ['expense', 'fixed_asset', 'cost_of_sales'], 2)
    expect(result.map((section) => section.section)).toEqual(['expense', 'fixed_asset', 'cost_of_sales'])
    expect(result[1]).toMatchObject({ rows: [], totals: [0, 0] })
    expect(result[2]!.totals).toEqual([300, 400])
  })

  it('hides zero rows but keeps a parent for its children', () => {
    const [current] = statementSections(accounts, ['current_asset'], 2, true)
    expect(current!.rows.map((row) => row.code)).toEqual(['1-10100', '1-10200', '1-10300', '1-10400'])
    const zero = [account(1, '1-1', 'cash', [0, 0]), account(2, '1-2', 'bank', [0, 5]), account(3, '1-3', 'bank', [0, 0], 2)]
    expect(statementSections(zero, ['current_asset'], 2, true)[0]!.rows.map((row) => row.code)).toEqual(['1-2'])
    expect(statementSections(zero, ['current_asset'], 2)[0]!.rows).toHaveLength(3)
  })

  it('lists a sub-account of another section on its own', () => {
    const mixed = [account(1, '6-1', 'expense', [100]), account(2, '7-1', 'other-expense', [40], 1)]
    const [expense, other] = statementSections(mixed, ['expense', 'other_expense'], 1)
    expect(expense!.totals).toEqual([100])
    expect(other!.rows.map((row) => [row.code, row.depth])).toEqual([['7-1', 0]])
    expect(other!.totals).toEqual([40])
  })

  it('adds and subtracts columns', () => {
    expect(addTotals([1, 2], [10, 20], [100, 200])).toEqual([111, 222])
    expect(subtractTotals([1_250, 1_500], [300, 400])).toEqual([950, 1_100])
  })
})

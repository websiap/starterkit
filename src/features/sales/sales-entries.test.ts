import { describe, expect, it } from 'vitest'
import { documentTotals } from '@/features/ledger/documents'
import { documentEntries, type DocumentEntryInput } from '@/features/ledger/document-entries'
import { creditNoteEntries, refundEntries, writeOffEntries } from './sales-entries'

const RECEIVABLE = 1, DISCOUNT = 2, ROUNDING = 3, VAT = 4, SERVICE = 10, GOODS = 11
const taxAccounts = new Map([[1100, { accountId: VAT, name: 'PPN 11%' }], [1200, { accountId: VAT, name: 'PPN 12%' }]])
const accounts = { debit: RECEIVABLE, discount: DISCOUNT, rounding: ROUNDING }

function build(lines: { account: number; amount: number; rate: number }[], options: Parameters<typeof documentTotals>[1], over: Partial<DocumentEntryInput> = {}) {
  const totals = documentTotals(lines.map((line) => ({ quantity: 1000, unitPrice: line.amount, discountRate: 0, taxRate: line.rate })), options)
  return { totals, entries: documentEntries({ label: 'Faktur', number: 'INV-00001', contactId: 7, totals, lines: lines.map((line, index) => ({ accountId: line.account, description: `Baris ${index + 1}` })), taxAccounts, accounts, ...over }) }
}
const sum = (entries: { debit: number; credit: number }[], side: 'debit' | 'credit') => entries.reduce((total, entry) => total + entry[side], 0)
const options = (over: Partial<Parameters<typeof documentTotals>[1]> = {}) => ({ inclusive: false, discountKind: 'percent' as const, discountValue: 0, adjustment: 0, ...over })

describe('documentEntries (sales side)', () => {
  it('debits the receivable with the total, for the customer, and credits income and tax', () => {
    const { entries } = build([{ account: SERVICE, amount: 100_000, rate: 1100 }, { account: GOODS, amount: 50_000, rate: 0 }], options())
    expect(entries).toEqual([
      { accountId: RECEIVABLE, debit: 161_000, credit: 0, contactId: 7, memo: 'Faktur INV-00001', line: null },
      { accountId: SERVICE, debit: 0, credit: 100_000, memo: 'Baris 1', line: 0 },
      { accountId: GOODS, debit: 0, credit: 50_000, memo: 'Baris 2', line: 1 },
      { accountId: VAT, debit: 0, credit: 11_000, memo: 'PPN 11% faktur INV-00001', line: null },
    ])
  })

  it('debits the discount account for a document discount, and taxes the discounted amount', () => {
    const { entries, totals } = build([{ account: SERVICE, amount: 100_000, rate: 1100 }], options({ discountValue: 1000 }))
    expect(entries.map((entry) => [entry.accountId, entry.debit, entry.credit])).toEqual([
      [RECEIVABLE, 99_900, 0], [DISCOUNT, 10_000, 0], [SERVICE, 0, 100_000], [VAT, 0, 9_900],
    ])
    expect(totals.total).toBe(99_900)
  })

  it('posts a positive adjustment as a credit and a negative one as a debit on the rounding account', () => {
    const up = build([{ account: SERVICE, amount: 100_000, rate: 0 }], options({ adjustment: 40 })).entries
    expect(up.at(-1)).toMatchObject({ accountId: ROUNDING, debit: 0, credit: 40 })
    expect(up[0]).toMatchObject({ debit: 100_040 })
    const down = build([{ account: SERVICE, amount: 100_000, rate: 0 }], options({ adjustment: -40 })).entries
    expect(down.at(-1)).toMatchObject({ accountId: ROUNDING, debit: 40, credit: 0 })
    expect(down[0]).toMatchObject({ debit: 99_960 })
  })

  it('balances three lines at two rates, inclusive prices, a 5% discount, and an adjustment, with PPN equal to the totals block (AC-F3-01)', () => {
    const { entries, totals } = build([
      { account: SERVICE, amount: 111_000, rate: 1100 },
      { account: SERVICE, amount: 224_000, rate: 1200 },
      { account: GOODS, amount: 75_500, rate: 1100 },
    ], options({ inclusive: true, discountValue: 500, adjustment: -7 }))
    expect(sum(entries, 'debit')).toBe(sum(entries, 'credit'))
    const vat = entries.filter((entry) => entry.accountId === VAT).reduce((total, entry) => total + entry.credit, 0)
    expect(vat).toBe(totals.taxTotal)
    expect(totals.groups.map((group) => group.tax)).toEqual(entries.filter((entry) => entry.accountId === VAT).map((entry) => entry.credit))
    expect(entries[0]).toMatchObject({ debit: totals.total })
  })

  it('ties each income entry to its line, so a refusal can name the line', () => {
    const { entries } = build([{ account: SERVICE, amount: 1000, rate: 0 }, { account: GOODS, amount: 2000, rate: 0 }], options())
    expect(entries.map((entry) => entry.line)).toEqual([null, 0, 1])
  })

  it('needs the accounts it posts to', () => {
    expect(() => build([{ account: SERVICE, amount: 1000, rate: 0 }], options({ discountValue: 1000 }), { accounts: { ...accounts, discount: null } })).toThrow('discount account')
    expect(() => build([{ account: SERVICE, amount: 1000, rate: 0 }], options({ adjustment: 5 }), { accounts: { ...accounts, rounding: null } })).toThrow('rounding account')
    expect(() => build([{ account: SERVICE, amount: 1000, rate: 1100 }], options(), { taxAccounts: new Map() })).toThrow('tax account')
  })

  it('posts a sale paid at once to the cash account, with no customer and its own words', () => {
    const { entries } = build([{ account: SERVICE, amount: 100_000, rate: 1100 }], options(), { label: 'Kuitansi', contactId: null, accounts: { ...accounts, debit: 20 } })
    expect(entries).toEqual([
      { accountId: 20, debit: 111_000, credit: 0, memo: 'Kuitansi INV-00001', line: null },
      { accountId: SERVICE, debit: 0, credit: 100_000, memo: 'Baris 1', line: 0 },
      { accountId: VAT, debit: 0, credit: 11_000, memo: 'PPN 11% kuitansi INV-00001', line: null },
    ])
    expect(entries[0]).not.toHaveProperty('contactId')
  })
})

describe('creditNoteEntries', () => {
  const input = (over: Partial<DocumentEntryInput> = {}) => {
    const totals = documentTotals([{ quantity: 1000, unitPrice: 111_000, discountRate: 0, taxRate: 1100 }, { quantity: 1000, unitPrice: 50_000, discountRate: 0, taxRate: 0 }], options({ inclusive: true, discountValue: 1000, adjustment: 5 }))
    return { totals, input: { number: 'NK-00001', contactId: 7, totals, lines: [{ accountId: SERVICE, description: 'A' }, { accountId: GOODS, description: 'B' }], taxAccounts, accounts, ...over } as Omit<DocumentEntryInput, 'label'> }
  }

  it('is the sale with every side swapped: the receivable is credited, income, tax, and discount are debited', () => {
    const { totals, input: nota } = input()
    const sale = documentEntries({ label: 'Faktur', ...nota })
    const credit = creditNoteEntries(nota)
    expect(credit.map((e) => [e.accountId, e.debit, e.credit])).toEqual(sale.map((e) => [e.accountId, e.credit, e.debit]))
    expect(credit[0]).toMatchObject({ accountId: RECEIVABLE, debit: 0, credit: totals.total, contactId: 7, memo: 'Nota kredit NK-00001' })
    expect(sum(credit, 'debit')).toBe(sum(credit, 'credit'))
    expect(credit.map((e) => e.line)).toEqual(sale.map((e) => e.line))
  })
})

describe('refundEntries', () => {
  it('debits the receivable for the customer and credits the cash or bank account', () => {
    expect(refundEntries({ number: 'NK-00001', contactId: 7, amount: 30_000, accountId: 20, receivableId: RECEIVABLE })).toEqual([
      { accountId: RECEIVABLE, debit: 30_000, credit: 0, contactId: 7, memo: 'Pengembalian NK-00001' },
      { accountId: 20, debit: 0, credit: 30_000, memo: 'Pengembalian NK-00001' },
    ])
  })
})

describe('writeOffEntries', () => {
  it('debits the expense account and credits the receivable for the customer', () => {
    expect(writeOffEntries({ number: 'INV-00001', contactId: 7, amount: 30_000, accountId: 20, receivableId: RECEIVABLE, memo: '' })).toEqual([
      { accountId: 20, debit: 30_000, credit: 0, memo: 'Penghapusan piutang INV-00001' },
      { accountId: RECEIVABLE, debit: 0, credit: 30_000, contactId: 7, memo: 'Penghapusan piutang INV-00001' },
    ])
  })

  it('puts the reason in the memo', () => {
    expect(writeOffEntries({ number: 'INV-00001', contactId: 7, amount: 1, accountId: 20, receivableId: RECEIVABLE, memo: 'Bangkrut' })[0]!.memo).toBe('Penghapusan piutang INV-00001: Bangkrut')
  })
})

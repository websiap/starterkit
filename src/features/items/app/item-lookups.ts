// The accounts, taxes, categories, and units the item forms pick from.
import { useQuery } from '@tanstack/react-query'
import { accountType } from '@/features/ledger/account-types'
import type { Account } from '@/features/ledger/contract'
import type { Category, TaxRate, Unit } from '../contract'

/** Receivable and payable lines need a contact, so they are never an item's account. */
const NEEDS_CONTACT = new Set(['accounts-receivable', 'accounts-payable'])

export function useItemLookups() {
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] }).data?.items ?? []
  const categories = useQuery<{ items: Category[] }>({ queryKey: ['/api/item-categories'] }).data?.items ?? []
  const units = useQuery<{ items: Unit[] }>({ queryKey: ['/api/units'] }).data?.items ?? []
  const postable = accounts.filter((account) => account.active && account.children === 0 && !NEEDS_CONTACT.has(account.type))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const income = postable.filter((account) => accountType(account.type)?.root === 'income')
  const cost = postable.filter((account) => ['expense', 'asset'].includes(accountType(account.type)?.root ?? ''))
  return {
    taxes, categories, units, income, cost,
    /** Where a new item's sales go: the first income account. */
    defaultSell: income.find((account) => account.type === 'income') ?? income[0] ?? null,
    /** Where its purchases go: cost of goods sold, else the first expense account. */
    defaultCost: cost.find((account) => account.type === 'cost-of-goods-sold') ?? cost.find((account) => account.type === 'expense') ?? null,
  }
}

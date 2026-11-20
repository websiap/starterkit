// The accounts, taxes, categories, and units the item forms pick from.
import { useQuery } from '@tanstack/react-query'
import { accountType } from '@/features/ledger/account-types'
import type { Account } from '@/features/ledger/contract'
import type { Category, TaxRate, Unit } from '../contract'

/** Receivable and payable lines need a contact, and inventory accounts belong to inventory items alone (the stock engine posts them). */
const NEEDS_CONTACT = new Set(['accounts-receivable', 'accounts-payable', 'inventory'])

export function useItemLookups() {
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []
  const taxes = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] }).data?.items ?? []
  const categories = useQuery<{ items: Category[] }>({ queryKey: ['/api/item-categories'] }).data?.items ?? []
  const units = useQuery<{ items: Unit[] }>({ queryKey: ['/api/units'] }).data?.items ?? []
  const postable = accounts.filter((account) => account.active && account.children === 0 && !NEEDS_CONTACT.has(account.type))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const income = postable.filter((account) => accountType(account.type)?.root === 'income')
  const cost = postable.filter((account) => ['expense', 'asset'].includes(accountType(account.type)?.root ?? ''))
  const stock = accounts.filter((account) => account.active && account.children === 0 && account.type === 'inventory').sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const cogs = postable.filter((account) => account.type === 'cost-of-goods-sold')
  return {
    taxes, categories, units, income, cost, accounts,
    /** Inventory accounts and cost-of-goods-sold accounts, for an inventory item. */
    stock, cogs,
    defaultStock: stock.find((account) => account.system_key === 'inventory') ?? stock[0] ?? null,
    defaultCogs: cogs.find((account) => account.system_key === 'cogs') ?? cogs[0] ?? null,
    /** Where a new item's sales go: the first income account. */
    defaultSell: income.find((account) => account.type === 'income') ?? income[0] ?? null,
    /** Where its purchases go: cost of goods sold, else the first expense account. */
    defaultCost: cost.find((account) => account.type === 'cost-of-goods-sold') ?? cost.find((account) => account.type === 'expense') ?? null,
  }
}

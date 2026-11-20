// The account picker of forms that post (journal lines, later expenses and payments).
import { useQuery } from '@tanstack/react-query'
import type { ComboboxOption } from '@/ui/Combobox'
import { accountType, ROOT_LABELS } from '../account-types'
import { ROOT_ORDER } from '../account-tree'
import type { Account } from '../contract'

/** Receivable and payable lines need a contact (R-LEDGER-3) and move through documents; inventory accounts are posted by stock alone (F7). */
const NEEDS_CONTACT = new Set(['accounts-receivable', 'accounts-payable', 'inventory'])

export const accountOption = (account: Pick<Account, 'id' | 'code' | 'name' | 'type'>): ComboboxOption =>
  ({ value: String(account.id), label: account.name, hint: account.code, group: ROOT_LABELS[accountType(account.type)?.root ?? 'asset'] })

/** Accounts a line may post to: active, not a header, not receivable, payable, or inventory. `search` and `find` (by code or name). */
export function useAccountPicker() {
  const { data } = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const accounts = data?.items ?? []
  const postable = accounts.filter((account) => account.active && account.children === 0 && !NEEDS_CONTACT.has(account.type))
    .sort((a, b) => ROOT_ORDER.indexOf(accountType(a.type)?.root ?? 'asset') - ROOT_ORDER.indexOf(accountType(b.type)?.root ?? 'asset') || a.code.localeCompare(b.code, undefined, { numeric: true }))
  return {
    accounts,
    search: async (query: string) => {
      const words = query.trim().toLowerCase()
      return postable.filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
    },
    /** A postable account whose code or name is `text` (ignoring case), for pasted lines. */
    find: (text: string) => {
      const wanted = text.trim().toLowerCase()
      return postable.find((account) => account.code.toLowerCase() === wanted) ?? postable.find((account) => account.name.toLowerCase() === wanted) ?? null
    },
  }
}

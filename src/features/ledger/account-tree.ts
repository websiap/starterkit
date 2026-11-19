// The chart of accounts as a tree, for the accounts page and pickers. Pure: shared by browser and tests.
import { accountType, ROOT_LABELS, type RootType } from './account-types'
import type { Account } from './contract'

export const ROOT_ORDER: RootType[] = ['asset', 'liability', 'equity', 'income', 'expense']

/** An account's balance on its normal side: positive when it is what the account usually holds. */
export function normalBalance(type: string, balance: number): number {
  return accountType(type)?.normal === 'credit' ? 0 - balance : balance
}

export type TreeRow = {
  account: Account
  depth: number
  /** The account's own balance plus its sub-accounts', on the account's normal side. */
  total: number
}
export type RootSection = { root: RootType; label: string; rows: TreeRow[]; total: number }

/**
 * The accounts grouped by root type (Aset … Beban), each group in tree order (a parent, then its sub-accounts by
 * code). `keep` filters: an account kept also keeps its ancestors, so the tree stays readable. Totals always count
 * every sub-account, kept or not. An account whose parent is missing is listed at the top level.
 */
export function accountSections(accounts: readonly Account[], keep: (account: Account) => boolean = () => true): RootSection[] {
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const children = new Map<number | null, Account[]>()
  for (const account of accounts) {
    const parent = account.parent_id !== null && byId.has(account.parent_id) ? account.parent_id : null
    children.set(parent, [...(children.get(parent) ?? []), account])
  }
  for (const list of children.values()) list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  const raw = new Map<number, number>()
  const subtotal = (account: Account): number => {
    const known = raw.get(account.id)
    if (known !== undefined) return known
    const sum = account.balance + (children.get(account.id) ?? []).reduce((total, child) => total + subtotal(child), 0)
    raw.set(account.id, sum)
    return sum
  }
  const shown = new Set<number>()
  for (const account of accounts) {
    if (!keep(account)) continue
    for (let at: Account | undefined = account; at && !shown.has(at.id); at = at.parent_id === null ? undefined : byId.get(at.parent_id)) shown.add(at.id)
  }

  return ROOT_ORDER.map((root) => {
    const rows: TreeRow[] = []
    const walk = (list: Account[], depth: number) => {
      for (const account of list) {
        if (!shown.has(account.id)) continue
        rows.push({ account, depth, total: normalBalance(account.type, subtotal(account)) })
        walk(children.get(account.id) ?? [], depth + 1)
      }
    }
    const tops = (children.get(null) ?? []).filter((account) => accountType(account.type)?.root === root)
    walk(tops, 0)
    const total = tops.reduce((sum, account) => sum + subtotal(account), 0)
    return { root, label: ROOT_LABELS[root], rows, total: root === 'asset' || root === 'expense' ? total : 0 - total }
  }).filter((section) => section.rows.length > 0)
}

/** The ids of an account and every account under it. */
export function descendantIds(accounts: readonly Account[], id: number): Set<number> {
  const found = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const account of accounts) {
      if (account.parent_id !== null && found.has(account.parent_id) && !found.has(account.id)) { found.add(account.id); grew = true }
    }
  }
  return found
}

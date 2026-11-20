// Groups account values into the sections of a financial statement, with the account tree and a subtotal per parent
// (F6). Pure: shared by browser and server. An account has one value per report column, debits minus credits; the
// rows show them on the section's normal side (credit-normal sections flip the sign).
import { ACCOUNT_TYPES, accountType, type Section } from '@/features/ledger/account-types'

export const SECTION_LABELS: Record<Section, string> = {
  current_asset: 'Aset Lancar',
  fixed_asset: 'Aset Tetap',
  other_asset: 'Aset Lainnya',
  current_liability: 'Liabilitas Jangka Pendek',
  long_term_liability: 'Liabilitas Jangka Panjang',
  equity: 'Ekuitas',
  income: 'Pendapatan',
  cost_of_sales: 'Harga Pokok Penjualan',
  expense: 'Beban Operasional',
  other_income: 'Pendapatan Lain-lain',
  other_expense: 'Beban Lain-lain',
}

export type StatementAccount = { id: number; code: string; name: string; type: string; parent_id: number | null; values: number[] }
export type StatementRow = { id: number; code: string; name: string; depth: number; /** One per column: the account's own value plus its sub-accounts', on the section's normal side. */ totals: number[] }
export type StatementSection = { section: Section; label: string; rows: StatementRow[]; /** One per column: the sum of the section's top-level accounts. */ totals: number[] }

const sectionOf = (type: string) => accountType(type)?.section
const sumInto = (into: number[], from: readonly number[]) => from.forEach((value, index) => { into[index] = (into[index] ?? 0) + value })

/**
 * The accounts of each wanted `sections`, in that order, as a tree (a parent, then its sub-accounts by code). A
 * sub-account that sits in another section than its parent is listed in its own section. `hideZero` leaves out an
 * account whose value is zero in every column and that has no sub-account with a value (a parent stays for its children).
 */
export function statementSections(accounts: readonly StatementAccount[], sections: readonly Section[], columns: number, hideZero = false): StatementSection[] {
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const parentOf = (account: StatementAccount) => {
    const parent = account.parent_id === null ? undefined : byId.get(account.parent_id)
    return parent && sectionOf(parent.type) === sectionOf(account.type) ? parent : undefined
  }
  const children = new Map<number | null, StatementAccount[]>()
  for (const account of accounts) {
    const parent = parentOf(account)
    children.set(parent?.id ?? null, [...(children.get(parent?.id ?? null) ?? []), account])
  }
  for (const list of children.values()) list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  const raw = new Map<number, number[]>()
  const subtotal = (account: StatementAccount): number[] => {
    const known = raw.get(account.id)
    if (known) return known
    const sum = Array.from({ length: columns }, (_, index) => account.values[index] ?? 0)
    for (const child of children.get(account.id) ?? []) sumInto(sum, subtotal(child))
    raw.set(account.id, sum)
    return sum
  }
  // A parent stays while any column of its own or its sub-accounts' values is not zero.
  const visible = (account: StatementAccount): boolean => !hideZero || subtotal(account).some((value) => value !== 0)
    || account.values.some((value) => value !== 0) || (children.get(account.id) ?? []).some(visible)

  return sections.map((section) => {
    const sign = accountTypeSign(section)
    const rows: StatementRow[] = []
    const totals = Array.from({ length: columns }, () => 0)
    const walk = (list: readonly StatementAccount[], depth: number) => {
      for (const account of list) {
        if (!visible(account)) continue
        rows.push({ id: account.id, code: account.code, name: account.name, depth, totals: subtotal(account).map((value) => sign * value + 0) })
        walk(children.get(account.id) ?? [], depth + 1)
      }
    }
    const tops = (children.get(null) ?? []).filter((account) => sectionOf(account.type) === section)
    walk(tops, 0)
    for (const account of tops) sumInto(totals, subtotal(account).map((value) => sign * value + 0))
    return { section, label: SECTION_LABELS[section], rows, totals }
  })
}

/** −1 for a section that grows on the credit side (liabilities, equity, income), 1 for the others. */
const accountTypeSign = (section: Section): 1 | -1 => ACCOUNT_TYPES.find((type) => type.section === section)?.normal === 'credit' ? -1 : 1

/** Adds the columns of several lists (the net of two sections: gross profit is income less cost of sales). */
export function addTotals(...lists: readonly (readonly number[])[]): number[] {
  const sum: number[] = []
  for (const list of lists) sumInto(sum, list)
  return sum
}
export const subtractTotals = (a: readonly number[], b: readonly number[]) => a.map((value, index) => value - (b[index] ?? 0))

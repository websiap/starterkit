// Sales rules and SQL. Runs inside the Db Durable Object. Documents post through the ledger (`postEntries`) only.
import { accountType, type RootType } from '@/features/ledger/account-types'
import type { Refusal } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import type { SalesAccountKind, SalesAccounts, SalesAccountsInput } from './contract'

type Kind = { column: 'discount_account_id' | 'write_off_account_id'; field: 'discountAccountId' | 'writeOffAccountId'; code: string; roots: RootType[]; what: string }
const KINDS: Record<SalesAccountKind, Kind> = {
  discount: { column: 'discount_account_id', field: 'discountAccountId', code: '4-10200', roots: ['income', 'expense'], what: 'diskon penjualan' },
  writeOff: { column: 'write_off_account_id', field: 'writeOffAccountId', code: '6-10900', roots: ['expense'], what: 'penghapusan piutang' },
}

type AccountRow = { id: number; type: string; active: number; children: number }
const accountRow = (sql: SqlStorage, where: string, value: string | number) =>
  sql.exec<AccountRow>(`SELECT a.id, a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE ${where} = ?`, value).toArray()[0]

/** Whether the account may be this kind: active, not a header, of an allowed root. */
const eligible = (row: AccountRow | undefined, kind: Kind): row is AccountRow =>
  !!row && row.active === 1 && row.children === 0 && kind.roots.includes(accountType(row.type)?.root as RootType)

/** The chosen accounts, and for each the template account that stands in until one is chosen. */
export function salesAccounts(sql: SqlStorage): SalesAccounts {
  const row = sql.exec<{ discount_account_id: number | null; write_off_account_id: number | null }>('SELECT discount_account_id, write_off_account_id FROM sales_accounts WHERE id = 1').one()
  const fallback = (kind: Kind) => { const found = accountRow(sql, 'a.code', kind.code); return eligible(found, kind) ? found.id : null }
  return {
    discountAccountId: row.discount_account_id, writeOffAccountId: row.write_off_account_id,
    discountFallbackId: fallback(KINDS.discount), writeOffFallbackId: fallback(KINDS.writeOff),
  }
}

/** Chooses the accounts (null clears a choice). Refuses an account that does not exist, is inactive, is a header, or is of the wrong kind. */
export function saveSalesAccounts(sql: SqlStorage, input: SalesAccountsInput): SalesAccounts | Refusal {
  for (const kind of Object.values(KINDS)) {
    const id = input[kind.field]
    if (id === null) continue
    const row = accountRow(sql, 'a.id', id)
    if (!row) return { error: 'Akun tidak ditemukan.', field: kind.field, status: 404 }
    if (!eligible(row, kind)) return { error: `Pilih akun ${kind.roots.includes('income') ? 'pendapatan atau beban' : 'beban'} yang aktif dan bukan akun induk.`, field: kind.field, status: 400 }
  }
  sql.exec('UPDATE sales_accounts SET discount_account_id = ?, write_off_account_id = ? WHERE id = 1', input.discountAccountId, input.writeOffAccountId)
  return salesAccounts(sql)
}

/**
 * The account a document posts its discount or write-off to: the chosen one, else the template account.
 * Throws a LedgerError (409) telling the admin where to choose when there is neither.
 */
export function salesAccount(sql: SqlStorage, kind: SalesAccountKind): number {
  const accounts = salesAccounts(sql)
  const id = kind === 'discount' ? (accounts.discountAccountId ?? accounts.discountFallbackId) : (accounts.writeOffAccountId ?? accounts.writeOffFallbackId)
  if (id === null) throw new LedgerError(`Akun ${KINDS[kind].what} belum dipilih. Pilih di Pengelolaan → Penjualan.`, undefined, 409)
  return id
}

/** Refuses (LedgerError on `field`) an account that does not exist, is inactive, is a header, or is not of this kind (a write-off goes to an expense account). */
export function assertSalesAccount(sql: SqlStorage, id: number, kind: SalesAccountKind, field: string): void {
  const row = accountRow(sql, 'a.id', id)
  if (!row) throw new LedgerError('Akun tidak ditemukan.', field, 404)
  if (!eligible(row, KINDS[kind])) throw new LedgerError(`Pilih akun ${KINDS[kind].roots.includes('income') ? 'pendapatan atau beban' : 'beban'} yang aktif dan bukan akun induk.`, field)
}

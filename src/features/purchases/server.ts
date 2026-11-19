// Purchases rules and SQL. Runs inside the Db Durable Object. Documents post through the ledger (`postEntries`) only.
import { accountType, type RootType } from '@/features/ledger/account-types'
import type { Refusal } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import type { PurchasesAccounts, PurchasesAccountsInput } from './contract'

/** The template's "Diskon Pembelian" (a cost-of-goods-sold account, credited by a discount). */
const DISCOUNT_CODE = '5-10100'
/** A purchase discount lowers a cost (an expense account) or is other income. */
const DISCOUNT_ROOTS: RootType[] = ['expense', 'income']

type AccountRow = { id: number; type: string; active: number; children: number }
const accountRow = (sql: SqlStorage, where: string, value: string | number) =>
  sql.exec<AccountRow>(`SELECT a.id, a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE ${where} = ?`, value).toArray()[0]

/** Whether the account may take the discount: active, not a header, an expense or income account. */
const eligible = (row: AccountRow | undefined): row is AccountRow => !!row && row.active === 1 && row.children === 0 && DISCOUNT_ROOTS.includes(accountType(row.type)?.root as RootType)

/** The chosen discount account, and the template account that stands in until one is chosen. */
export function purchasesAccounts(sql: SqlStorage): PurchasesAccounts {
  const row = sql.exec<{ discount_account_id: number | null }>('SELECT discount_account_id FROM purchases_accounts WHERE id = 1').one()
  const found = accountRow(sql, 'a.code', DISCOUNT_CODE)
  return { discountAccountId: row.discount_account_id, discountFallbackId: eligible(found) ? found.id : null }
}

/** Chooses the discount account (null clears the choice). Refuses an account that does not exist, is inactive, is a header, or is not an expense or income account. */
export function savePurchasesAccounts(sql: SqlStorage, input: PurchasesAccountsInput): PurchasesAccounts | Refusal {
  if (input.discountAccountId !== null) {
    const row = accountRow(sql, 'a.id', input.discountAccountId)
    if (!row) return { error: 'Akun tidak ditemukan.', field: 'discountAccountId', status: 404 }
    if (!eligible(row)) return { error: 'Pilih akun beban atau pendapatan yang aktif dan bukan akun induk.', field: 'discountAccountId', status: 400 }
  }
  sql.exec('UPDATE purchases_accounts SET discount_account_id = ? WHERE id = 1', input.discountAccountId)
  return purchasesAccounts(sql)
}

/** The account a bill posts its document discount to: the chosen one, else the template account. A LedgerError (409) says where to choose when there is neither. */
export function discountAccount(sql: SqlStorage): number {
  const accounts = purchasesAccounts(sql)
  const id = accounts.discountAccountId ?? accounts.discountFallbackId
  if (id === null) throw new LedgerError('Akun diskon pembelian belum dipilih. Pilih di Pengelolaan → Pembelian.', undefined, 409)
  return id
}

// Inventory rules and SQL. Runs inside the Db Durable Object. Stock movements are written here only (ADR 0004); the
// entries they carry are posted through the ledger (`postEntries`).
import { accountType, type RootType } from '@/features/ledger/account-types'
import type { Refusal } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import type { InventoryAccounts, InventoryAccountsInput } from './contract'

/** The template's "Penyesuaian Persediaan" (a cost-of-goods-sold account). */
const ADJUSTMENT_CODE = '5-10200'
/** A write-down is a cost, a write-up a gain: an expense or income account. */
const ADJUSTMENT_ROOTS: RootType[] = ['expense', 'income']

type AccountRow = { id: number; type: string; active: number; children: number }
const accountRow = (sql: SqlStorage, where: string, value: string | number) =>
  sql.exec<AccountRow>(`SELECT a.id, a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE ${where} = ?`, value).toArray()[0]

const eligible = (row: AccountRow | undefined): row is AccountRow => !!row && row.active === 1 && row.children === 0 && ADJUSTMENT_ROOTS.includes(accountType(row.type)?.root as RootType)

/** The chosen adjustment account, and the template account that stands in until one is chosen. */
export function inventoryAccounts(sql: SqlStorage): InventoryAccounts {
  const row = sql.exec<{ adjustment_account_id: number | null }>('SELECT adjustment_account_id FROM inventory_accounts WHERE id = 1').one()
  const found = accountRow(sql, 'a.code', ADJUSTMENT_CODE)
  return { adjustmentAccountId: row.adjustment_account_id, adjustmentFallbackId: eligible(found) ? found.id : null }
}

/** Chooses the adjustment account (null clears the choice). Refuses an account that does not exist, is inactive, is a header, or is not an expense or income account. */
export function saveInventoryAccounts(sql: SqlStorage, input: InventoryAccountsInput): InventoryAccounts | Refusal {
  if (input.adjustmentAccountId !== null) {
    const row = accountRow(sql, 'a.id', input.adjustmentAccountId)
    if (!row) return { error: 'Akun tidak ditemukan.', field: 'adjustmentAccountId', status: 404 }
    if (!eligible(row)) return { error: 'Pilih akun beban atau pendapatan yang aktif dan bukan akun induk.', field: 'adjustmentAccountId', status: 400 }
  }
  sql.exec('UPDATE inventory_accounts SET adjustment_account_id = ? WHERE id = 1', input.adjustmentAccountId)
  return inventoryAccounts(sql)
}

/** The account an adjustment (and a purchase return's difference) posts against: the chosen one, else the template account. A LedgerError (409) says where to choose when there is neither. */
export function adjustmentAccount(sql: SqlStorage): number {
  const accounts = inventoryAccounts(sql)
  const id = accounts.adjustmentAccountId ?? accounts.adjustmentFallbackId
  if (id === null) throw new LedgerError('Akun penyesuaian persediaan belum dipilih. Pilih di Pengelolaan → Persediaan.', undefined, 409)
  return id
}

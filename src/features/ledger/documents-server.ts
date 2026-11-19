// Rules every dated document shares, on the server side (documents.ts is pure). Runs inside the Db Durable Object.
import { accountType } from './account-types'
import { showDate, type Books } from './contract'
import { LedgerError } from './posting'

/**
 * Refuses a payment's bank fee that is not below the payment's amount, or whose account does not exist, is inactive,
 * is a header, or is not an expense account. No fee (0) needs no account.
 */
export function refuseBankFee(sql: SqlStorage, fee: number, feeAccountId: number | null, amount: number): void {
  if (fee === 0) return
  if (fee >= amount) throw new LedgerError('Biaya bank harus lebih kecil dari jumlah pembayaran.', 'fee')
  const row = sql.exec<{ type: string; active: number; children: number }>('SELECT a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', feeAccountId ?? 0).toArray()[0]
  if (!row) throw new LedgerError('Akun biaya bank tidak ditemukan.', 'feeAccountId')
  if (!row.active || row.children > 0 || accountType(row.type)?.root !== 'expense') throw new LedgerError('Akun biaya bank harus akun beban yang aktif dan bukan akun induk.', 'feeAccountId')
}

/**
 * Refuses a date before the books start, or on or before the lock date, for the new date and the one stored
 * (R-LEDGER-5). `what` names the document in the message ("Faktur", "Jurnal"). Drafts follow the same rule as posted ones.
 */
export function refuseDocumentDates(books: Pick<Books, 'lock_date' | 'books_start_date'>, date: string, stored: string | undefined, what: string): void {
  if (books.lock_date && stored && stored <= books.lock_date) throw new LedgerError(`${what} bertanggal ${showDate(stored)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (books.lock_date && date <= books.lock_date) throw new LedgerError(`Tanggal ${showDate(date)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (date < books.books_start_date) throw new LedgerError(`Tanggal sebelum tanggal mulai pembukuan (${showDate(books.books_start_date)}).`, 'date')
}

/**
 * Refuses replacing a credit's allocations (`old` by target, `next` in the order sent) when that would remove or change
 * one dated on or before the lock date, or add or change one while today itself is locked (a new or changed allocation
 * is dated today). `label` names a target in the message ("TG-00003", "saldo awal").
 */
export function refuseLockedAllocations<K>(books: Pick<Books, 'lock_date'>, today: string, old: ReadonlyMap<K, { amount: number; date: string }>,
  next: readonly { key: K; amount: number }[], label: (key: K) => string): void {
  const lock = books.lock_date
  if (!lock) return
  const sent = new Map(next.map((item, index) => [item.key, { amount: item.amount, index }]))
  for (const [key, row] of old) {
    if (row.date > lock) continue
    const kept = sent.get(key)
    if (!kept || kept.amount !== row.amount) {
      throw new LedgerError(`Penerapan ke ${label(key)} bertanggal ${showDate(row.date)} sudah dikunci (tanggal kunci ${showDate(lock)}).`, kept ? `allocations.${kept.index}.amount` : 'allocations')
    }
  }
  if (today > lock) return
  next.forEach((item, index) => {
    const before = old.get(item.key)
    if (!before || before.amount !== item.amount) throw new LedgerError(`Hari ini (${showDate(today)}) sudah dikunci (tanggal kunci ${showDate(lock)}).`, `allocations.${index}.amount`)
  })
}

/** Refuses a refund dated before the credit it pays back: an aging "as of" a date between them would miss the refund. */
export function refuseRefundBefore(creditDate: string, date: string): void {
  if (date < creditDate) throw new LedgerError(`Tanggal pengembalian tidak boleh sebelum tanggal nota kredit (${showDate(creditDate)}).`, 'date')
}

/**
 * Refuses moving a document's date after the first row that hangs off it (a credit's refund, an invoice's write-off):
 * an aging "as of" a date between them would miss that row. `table` and `key` are code constants; `message` starts the error.
 */
export function refuseDateAfterFirst(sql: SqlStorage, table: string, key: string, id: number, date: string, message: string): void {
  const first = sql.exec<{ date: string | null }>(`SELECT min(date) AS date FROM ${table} WHERE ${key} = ?`, id).one().date
  if (first && date > first) throw new LedgerError(`${message} (${showDate(first)}).`, 'date')
}

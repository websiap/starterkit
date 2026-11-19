// Rules every dated document shares, on the server side (documents.ts is pure). Runs inside the Db Durable Object.
import { showDate, type Books } from './contract'
import { LedgerError } from './posting'

/**
 * Refuses a date before the books start, or on or before the lock date, for the new date and the one stored
 * (R-LEDGER-5). `what` names the document in the message ("Faktur", "Jurnal"). Drafts follow the same rule as posted ones.
 */
export function refuseDocumentDates(books: Pick<Books, 'lock_date' | 'books_start_date'>, date: string, stored: string | undefined, what: string): void {
  if (books.lock_date && stored && stored <= books.lock_date) throw new LedgerError(`${what} bertanggal ${showDate(stored)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (books.lock_date && date <= books.lock_date) throw new LedgerError(`Tanggal ${showDate(date)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (date < books.books_start_date) throw new LedgerError(`Tanggal sebelum tanggal mulai pembukuan (${showDate(books.books_start_date)}).`, 'date')
}

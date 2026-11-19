// The line handling of the sales documents: the shared code (`items/document-lines.ts`) on the selling side, and the
// sales documents' line tables.
import type { DocLineInput } from '@/features/ledger/documents'
import { resolveLines as resolve, taxAccountsOf as taxAccounts, type LineTable, type ResolvedLine } from '@/features/items/document-lines'

export { lineFieldOf, readLines, storedTotals, totalsOf, writeLines, type LineTable, type ResolvedLine } from '@/features/items/document-lines'

export const INVOICE_LINES: LineTable = { table: 'invoice_lines', key: 'invoice_id' }
export const ESTIMATE_LINES: LineTable = { table: 'estimate_lines', key: 'estimate_id' }
export const RECEIPT_LINES: LineTable = { table: 'sales_receipt_lines', key: 'receipt_id' }
export const CREDIT_NOTE_LINES: LineTable = { table: 'credit_note_lines', key: 'credit_note_id' }

/** Checks each line's item (it must be sellable), account, and tax rate (not an input-only one); see `items/document-lines.ts`. */
export const resolveLines = (sql: SqlStorage, lines: readonly DocLineInput[], from: LineTable, docId: number | undefined): ResolvedLine[] => resolve(sql, lines, from, docId, 'sell')
/** Each charged rate's account (the output account, else PPN Keluaran). */
export const taxAccountsOf = (sql: SqlStorage, lines: readonly ResolvedLine[]) => taxAccounts(sql, lines, 'sell')

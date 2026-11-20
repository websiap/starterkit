// Number sequences of documents (R-NUM-1, R-NUM-2): what the admin edits on /admin/sequences. Pure, shared by
// browser and server; the reads and writes are in numbering.ts.
import type { FieldError } from './contract'

/** The Indonesian name of each document type that has a sequence. A type not listed is shown by its key. */
export const SEQUENCE_LABELS: Record<string, string> = {
  journal: 'Jurnal umum',
  estimate: 'Penawaran',
  invoice: 'Faktur penjualan',
  sales_receipt: 'Kuitansi penjualan',
  payment_received: 'Pembayaran diterima',
  credit_note: 'Nota kredit',
  bill: 'Tagihan pembelian',
  payment_made: 'Pembayaran tagihan',
  vendor_credit: 'Nota kredit pemasok',
  expense: 'Pengeluaran',
  bank_transaction: 'Transaksi kas & bank',
  adjustment: 'Penyesuaian stok',
}

export type Sequence = { docType: string; label: string; prefix: string; nextNumber: number; padding: number }
export type SequenceInput = { prefix: string; nextNumber: number; padding: number }

export const MAX_PREFIX = 10
export const MAX_NEXT_NUMBER = 2_000_000_000

/** The number a sequence hands out next. */
export const sequenceExample = (sequence: Pick<SequenceInput, 'prefix' | 'nextNumber' | 'padding'>) =>
  `${sequence.prefix}${String(sequence.nextNumber).padStart(sequence.padding, '0')}`

/** Validates the sequence form: a prefix of at most 10 characters, a next number of 1 or more, padding 1 to 10. */
export function parseSequence(value: unknown): SequenceInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { prefix, nextNumber, padding } = value as Record<string, unknown>
  if (typeof prefix !== 'string' || prefix.trim().length > MAX_PREFIX || /[\u0000-\u001f]/.test(prefix)) return { error: `Awalan maks. ${MAX_PREFIX} karakter.`, field: 'prefix' }
  if (typeof nextNumber !== 'number' || !Number.isSafeInteger(nextNumber) || nextNumber < 1 || nextNumber > MAX_NEXT_NUMBER) return { error: 'Nomor berikutnya harus bilangan bulat, minimal 1.', field: 'nextNumber' }
  if (typeof padding !== 'number' || !Number.isInteger(padding) || padding < 1 || padding > 10) return { error: 'Jumlah digit harus 1 sampai 10.', field: 'padding' }
  return { prefix: prefix.trim(), nextNumber, padding }
}

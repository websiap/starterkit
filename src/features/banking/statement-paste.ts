// Reading pasted bank statement rows: the columns a paste may have, and each cell's date and amount in the forms
// Indonesian banks print them. Pure: used by the paste sheet (fields) and by the server (every check).
import type { ImportField, ImportIssue } from '@/ui/paste/mapping'

/**
 * The columns of a statement. A row's amount is either `amount` (signed, or marked by CR/DB in the cell or in `mark`)
 * or one of `credit` (money in) and `debit` (money out): on a bank statement, debit is what leaves the account.
 */
export const STATEMENT_FIELDS: ImportField[] = [
  { id: 'date', label: 'Tanggal', required: true, aliases: ['tgl', 'tanggal transaksi', 'tgl transaksi', 'date', 'transaction date', 'posting date', 'tanggal valuta', 'tgl valuta'], hint: '31/01/2026, 31-01-2026, 2026-01-31, 31 Jan 2026, atau 31/01' },
  { id: 'description', label: 'Keterangan', required: true, aliases: ['uraian', 'deskripsi', 'keterangan transaksi', 'uraian transaksi', 'description', 'remark', 'remarks', 'berita'] },
  { id: 'reference', label: 'Referensi', aliases: ['ref', 'no ref', 'nomor referensi', 'no referensi', 'reference', 'cabang', 'kode transaksi'] },
  { id: 'credit', label: 'Kredit (masuk)', aliases: ['kredit', 'credit', 'cr', 'masuk', 'uang masuk', 'setoran', 'mutasi kredit'], hint: 'Uang masuk' },
  { id: 'debit', label: 'Debit (keluar)', aliases: ['debit', 'debet', 'db', 'keluar', 'uang keluar', 'penarikan', 'mutasi debit', 'mutasi debet'], hint: 'Uang keluar' },
  { id: 'amount', label: 'Jumlah', aliases: ['mutasi', 'nominal', 'amount', 'jumlah transaksi', 'nilai'], hint: 'Bila satu kolom: minus atau DB untuk keluar, CR untuk masuk' },
  { id: 'mark', label: 'CR/DB', aliases: ['db/cr', 'cr/db', 'd/k', 'k/d', 'dk', 'jenis', 'tipe', 'type', 'mutasi type'], hint: 'Penanda masuk atau keluar bila jumlah tidak bertanda' },
  { id: 'balance', label: 'Saldo', aliases: ['saldo akhir', 'balance', 'running balance', 'saldo berjalan'] },
]

export type StatementRecord = Record<'date' | 'description' | 'reference' | 'credit' | 'debit' | 'amount' | 'mark' | 'balance', string>

/** One statement line ready to store: the amount is signed (+ in, − out), in the currency's minor unit. */
export type StatementLine = { date: string; description: string; reference: string; amount: number; balance: number | null }

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, peb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
}

const pad = (value: number) => String(value).padStart(2, '0')

function realDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || year < 1900 || year > 2999) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${year}-${pad(month)}-${pad(day)}` : null
}

const fullYear = (text: string) => (text.length === 2 ? 2000 + Number(text) : Number(text))

/**
 * A statement date as `YYYY-MM-DD`, or null. Day first (Indonesian), never month first. A date without a year (BCA's
 * `31/01`) takes `today`'s year, or the year before when that would be after `today`.
 */
export function parseStatementDate(text: string, today: string): string | null {
  const value = text.trim()
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(value)
  if (match) return realDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:\s.*)?$/.exec(value)
  if (match) return realDate(fullYear(match[3]!), Number(match[2]), Number(match[1]))
  match = /^(\d{1,2})[\s/-]+([A-Za-z]{3,})\.?[\s/,-]+(\d{4}|\d{2})(?:\s.*)?$/.exec(value)
  if (match) {
    const month = MONTHS[match[2]!.slice(0, 3).toLowerCase()]
    return month ? realDate(fullYear(match[3]!), month, Number(match[1])) : null
  }
  match = /^(\d{1,2})[/.-](\d{1,2})$/.exec(value)
  if (match) {
    const year = Number(today.slice(0, 4))
    const date = realDate(year, Number(match[2]), Number(match[1]))
    return date && date > today ? realDate(year - 1, Number(match[2]), Number(match[1])) : date
  }
  return null
}

export type ParsedAmount = { value: number; mark: 'in' | 'out' | null }

/**
 * An amount cell in minor units (always ≥ 0) and the direction it says, if any: a minus or parentheses mean out, a
 * `CR`/`K` mark in, `DB`/`D` out. Indonesian (`1.250.000,00`) and English (`1,250,000.00`) separators are read: with
 * both, the last one is the decimal point; with one kind only, groups of exactly three digits mean thousands.
 * `Rp`/`IDR` are ignored. Empty → null value 0; not a number, or more decimals than `precision` → null.
 */
export function parseStatementAmount(text: string, precision: number): ParsedAmount | null {
  let value = text.trim().replace(/ /g, ' ')
  if (!value) return { value: 0, mark: null }
  let mark: ParsedAmount['mark'] = null
  const suffix = /^(.*?\d\)?)\s*(CR|DB|K|D)\.?$/i.exec(value)
  if (suffix) { mark = /^(CR|K)$/i.test(suffix[2]!) ? 'in' : 'out'; value = suffix[1]! }
  value = value.replace(/^(Rp\.?|IDR)\s*/i, '').replace(/\s/g, '')
  if (/^\(.*\)$/.test(value)) { value = value.slice(1, -1); mark = 'out' }
  if (value.startsWith('-')) { value = value.slice(1); mark = 'out' } else if (value.startsWith('+')) value = value.slice(1)
  value = value.replace(/^(Rp\.?|IDR)/i, '')
  if (!/^[\d.,]+$/.test(value) || !/\d/.test(value)) return null

  let whole = value
  let fraction = ''
  const lastDot = value.lastIndexOf('.')
  const lastComma = value.lastIndexOf(',')
  if (lastDot >= 0 && lastComma >= 0) {
    const at = Math.max(lastDot, lastComma)
    whole = value.slice(0, at)
    fraction = value.slice(at + 1)
  } else if (lastDot >= 0 || lastComma >= 0) {
    const separator = lastDot >= 0 ? '.' : ','
    const parts = value.split(separator)
    const thousands = parts.length > 1 && parts.slice(1).every((part) => part.length === 3) && parts[0]!.length >= 1 && parts[0]!.length <= 3
    if (!thousands) {
      if (parts.length > 2) return null
      whole = parts[0]!
      fraction = parts[1]!
    }
  }
  whole = whole.replace(/[.,]/g, '')
  if (!/^\d+$/.test(whole || '0') || !/^\d*$/.test(fraction)) return null
  const kept = fraction.slice(0, precision).padEnd(precision, '0')
  if (/[1-9]/.test(fraction.slice(precision))) return null
  const minor = Number(`${whole || '0'}${kept}`)
  return Number.isSafeInteger(minor) ? { value: minor, mark } : null
}

/** A CR/DB-like cell: `in`, `out`, or null when it says neither. */
export function parseMark(text: string): 'in' | 'out' | null {
  const value = text.trim().toLowerCase().replace(/\.$/, '')
  if (['cr', 'k', 'kredit', 'credit', 'masuk', 'in', '+'].includes(value)) return 'in'
  if (['db', 'd', 'debit', 'debet', 'keluar', 'out', '-'].includes(value)) return 'out'
  return null
}

/** The text two lines must share (besides account, date, and amount) to be the same line: case and spacing ignored. */
export const descriptionKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()

/** One pasted row as a statement line, or its problems (each on a field, numbered `row`). */
export function readStatementRecord(record: StatementRecord, row: number, { precision, today }: { precision: number; today: string }): { line: StatementLine } | { issues: ImportIssue[] } {
  const issues: ImportIssue[] = []
  const issue = (field: keyof StatementRecord, message: string) => issues.push({ row, field, message })
  const date = parseStatementDate(record.date, today)
  if (!date) issue('date', record.date.trim() ? 'Tanggal tidak dikenali. Pakai 31/01/2026, 2026-01-31, atau 31 Jan 2026.' : 'Tanggal kosong.')
  const description = record.description.trim().replace(/\s*\n\s*/g, ' ')
  if (!description) issue('description', 'Keterangan kosong.')
  else if (description.length > 500) issue('description', 'Keterangan maks. 500 karakter.')
  const reference = record.reference.trim()
  if (reference.length > 100) issue('reference', 'Referensi maks. 100 karakter.')

  let amount: number | null = null
  const credit = parseStatementAmount(record.credit, precision)
  const debit = parseStatementAmount(record.debit, precision)
  const single = parseStatementAmount(record.amount, precision)
  if (!credit) issue('credit', 'Bukan angka.')
  if (!debit) issue('debit', 'Bukan angka.')
  if (!single) issue('amount', 'Bukan angka atau desimalnya terlalu banyak.')
  if (credit && debit && single) {
    if (single.value > 0) {
      if (credit.value > 0 || debit.value > 0) issue('amount', 'Isi jumlah atau kolom debit/kredit, tidak keduanya.')
      else {
        const mark = single.mark ?? parseMark(record.mark)
        if (record.mark.trim() && !single.mark && !parseMark(record.mark)) issue('mark', 'Bukan CR atau DB.')
        else amount = mark === 'out' ? -single.value : single.value
      }
    } else if (credit.value > 0 && debit.value > 0) issue('credit', 'Isi kredit atau debit saja, tidak keduanya.')
    else if (credit.value > 0) amount = credit.value
    else if (debit.value > 0) amount = -debit.value
    else issue(record.amount.trim() || !(record.credit.trim() || record.debit.trim()) ? 'amount' : 'credit', 'Jumlah kosong atau nol.')
  }

  let balance: number | null = null
  if (record.balance.trim()) {
    const parsed = parseStatementAmount(record.balance, precision)
    if (!parsed) issue('balance', 'Saldo bukan angka.')
    else balance = parsed.mark === 'out' ? -parsed.value : parsed.value
  }
  return issues.length || amount === null || !date ? { issues } : { line: { date, description, reference, amount, balance } }
}

/** Reads `{ records }` from a request body into statement records (missing cells become ''). */
export function parseStatementRecords(value: unknown, max = 1000): StatementRecord[] | { error: string } {
  const records = value && typeof value === 'object' ? (value as { records?: unknown }).records : undefined
  if (!Array.isArray(records) || records.length === 0) return { error: 'Tidak ada baris untuk ditempel.' }
  if (records.length > max) return { error: `Paling banyak ${max} baris sekali tempel.` }
  const cell = (value: unknown) => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value))
  const rows: StatementRecord[] = []
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return { error: 'Data tidak valid.' }
    const r = record as Record<string, unknown>
    rows.push({ date: cell(r.date), description: cell(r.description), reference: cell(r.reference), credit: cell(r.credit), debit: cell(r.debit), amount: cell(r.amount), mark: cell(r.mark), balance: cell(r.balance) })
  }
  return rows
}

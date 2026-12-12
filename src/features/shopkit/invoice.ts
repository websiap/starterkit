// Order numbers in Berdu's formats (Pengaturan > General > Nomor Invoice). Pure: the counter lives in
// `shopkit_counters`, keyed by format and period, so changing the format starts a fresh sequence.

export const INVOICE_FORMATS = ['YYMMDD000001', 'YYMMDD0001', 'YYMM0001', 'MMDD0001', 'YY0001', 'MM0001', '0001', '1'] as const
export type InvoiceFormat = (typeof INVOICE_FORMATS)[number]

export type LocalDate = { year: number; month: number; day: number }

/** The calendar date of `ms` in `timeZone`. */
export function localDate(ms: number, timeZone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ms))
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { year: part('year'), month: part('month'), day: part('day') }
}

const pad = (value: number, width: number) => String(value).padStart(width, '0')

/** The period a counter belongs to: it restarts when this changes. */
export function periodKey(format: InvoiceFormat, d: LocalDate): string {
  if (format.includes('DD')) return `d${d.year}-${pad(d.month, 2)}-${pad(d.day, 2)}`
  if (format.includes('MM')) return `m${d.year}-${pad(d.month, 2)}`
  if (format.startsWith('YY')) return `y${d.year}`
  return 'all'
}

/** `prefix` + date part + sequence padded to the format's zeros (a longer sequence keeps all its digits). */
export function formatInvoice(format: InvoiceFormat, prefix: string, d: LocalDate, sequence: number): string {
  const digits = format.match(/0*1$/)![0].length
  const date = format.slice(0, format.length - digits)
    .replace('YY', pad(d.year % 100, 2))
    .replace('MM', pad(d.month, 2))
    .replace('DD', pad(d.day, 2))
  return prefix + date + pad(sequence, digits)
}

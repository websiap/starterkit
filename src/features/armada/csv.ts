// The report's CSV (docs/armada/SPEC.md 13). Pure. `csvCell` and `toCsv` are from usecase/absensi (reports/csv.ts).
import { purposeLabel, type UsageLine } from './contract'
import { shownLabel } from './status'
import { wallOf, zoneShort } from './time'

/**
 * One CSV field. Text a person typed (names, notes) could start with `=`, `+`, `-`, `@`, a tab, or a carriage return, which
 * spreadsheets read as a formula; a leading apostrophe makes them plain text. Then RFC 4180 quoting for commas, quotes, and
 * line breaks.
 */
export function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export const toCsv = (rows: (string | number | null)[][]) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'

/** One line per booking. Whole minutes stand beside the rounded hours: their sum is the table's, exactly. */
export function usageCsv(lines: UsageLine[], zone: string): string {
  const clock = (iso: string) => wallOf(Date.parse(iso), zone).replace('T', ' '), short = zoneShort(zone)
  return toCsv([
    ['Mobil', 'Nomor polisi', 'Pemesan', 'Keperluan', 'Tujuan', `Mulai (${short})`, `Selesai (${short})`, 'Status', 'Jam bulan ini', 'Menit bulan ini', 'Perkiraan km'],
    ...lines.map((line) => [line.car.name, line.car.plate, line.booker, purposeLabel(line.purpose), line.destination, clock(line.starts_at), clock(line.held_until), shownLabel(line.shown),
      Math.round(line.minutes / 6) / 10, line.minutes, line.distance_km]),
  ])
}

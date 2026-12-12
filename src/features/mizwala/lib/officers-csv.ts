// Officers from a spreadsheet (docs/mizwala/SPEC.md, "Content"), with the same reader as the prayer schedule
// (`lib/schedule-csv.ts`): comma or semicolon, a header row, Indonesian messages per line, all or nothing.
import { OFFICER_PRAYERS, WEEKDAYS, type DailyOfficer, type FridayOfficers, type OfficerPrayer } from './info'
import { parseDate, records } from './schedule-csv'
import { RAMADHAN_NIGHTS, TAKJIL_MAX, type RamadhanNames } from './seasonal'

export const DAILY_COLUMNS = ['hari', 'sholat', 'imam', 'muadzin'] as const
export const FRIDAY_COLUMNS = ['tanggal', 'khatib', 'imam', 'muadzin'] as const
export const RAMADHAN_COLUMNS = ['malam', 'imam', 'bilal', 'kultum', 'takjil'] as const
export const OFFICERS_MAX_ROWS = 500
export const OFFICER_NAME_MAX = 60
const MAX_ERRORS = 20

function table<C extends string>(text: string, columns: readonly C[]): { body: string[][]; cell: (cells: string[], column: C) => string } | string {
  const clean = text.replace(/^﻿/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const [header, ...body] = records(clean, firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',')
  if (!header) return 'File kosong.'
  const names = header.map(cell => cell.trim().toLowerCase())
  const missing = columns.filter(column => !names.includes(column))
  if (missing.length) return `Kolom wajib tidak ada: ${missing.join(', ')}. Gunakan template.`
  if (body.length === 0) return 'Tidak ada baris.'
  if (body.length > OFFICERS_MAX_ROWS) return `Maksimal ${OFFICERS_MAX_ROWS} baris sekali unggah.`
  return { body, cell: (cells, column) => (cells[names.indexOf(column)] ?? '').trim() }
}

const tooLong = (...names: string[]) => names.some(name => name.length > OFFICER_NAME_MAX)
const weekdayOf = (text: string) => WEEKDAYS.findIndex(day => day.toLowerCase() === text.toLowerCase().replace(/^minggu$/, 'ahad').replace(/^jum'?at$/, 'jumat'))

/** `hari,sholat,imam,muadzin`: "Senin,Subuh,Ust. Ahmad,Budi". */
export function parseDailyCsv(text: string): { rows: DailyOfficer[]; errors: string[] } {
  const parsed = table(text, DAILY_COLUMNS)
  if (typeof parsed === 'string') return { rows: [], errors: [parsed] }
  const rows: DailyOfficer[] = [], errors: string[] = [], seen = new Set<string>()
  parsed.body.forEach((cells, i) => {
    if (errors.length >= MAX_ERRORS) return
    const line = i + 2, get = (column: typeof DAILY_COLUMNS[number]) => parsed.cell(cells, column)
    const weekday = weekdayOf(get('hari'))
    const prayer = get('sholat').toLowerCase().replace('zuhur', 'dzuhur').replace('asar', 'ashar').replace('isya\'', 'isya') as OfficerPrayer
    if (weekday < 0) { errors.push(`Baris ${line}: hari "${get('hari')}" tidak dikenali.`); return }
    if (!OFFICER_PRAYERS.includes(prayer)) { errors.push(`Baris ${line}: sholat "${get('sholat')}" tidak dikenali (Subuh, Dzuhur, Ashar, Maghrib, Isya).`); return }
    if (seen.has(`${weekday}${prayer}`)) { errors.push(`Baris ${line}: ${WEEKDAYS[weekday]} ${get('sholat')} muncul lebih dari sekali.`); return }
    seen.add(`${weekday}${prayer}`)
    if (tooLong(get('imam'), get('muadzin'))) { errors.push(`Baris ${line}: nama paling panjang ${OFFICER_NAME_MAX} karakter.`); return }
    rows.push({ weekday, prayer, imam: get('imam'), muadzin: get('muadzin') })
  })
  return errors.length ? { rows: [], errors } : { rows, errors }
}

/** `tanggal,khatib,imam,muadzin`: "2026-12-18,Ust. Ahmad,Ust. Budi,Candra" (or 18/12/2026). */
export function parseFridayCsv(text: string): { rows: FridayOfficers[]; errors: string[] } {
  const parsed = table(text, FRIDAY_COLUMNS)
  if (typeof parsed === 'string') return { rows: [], errors: [parsed] }
  const rows: FridayOfficers[] = [], errors: string[] = [], seen = new Set<string>()
  parsed.body.forEach((cells, i) => {
    if (errors.length >= MAX_ERRORS) return
    const line = i + 2, get = (column: typeof FRIDAY_COLUMNS[number]) => parsed.cell(cells, column)
    const date = parseDate(get('tanggal'))
    if (!date) { errors.push(`Baris ${line}: tanggal "${get('tanggal')}" tidak valid.`); return }
    if (seen.has(date)) { errors.push(`Baris ${line}: tanggal ${date} muncul lebih dari sekali.`); return }
    seen.add(date)
    const [y, m, d] = date.split('-').map(Number)
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 5) { errors.push(`Baris ${line}: ${date} bukan hari Jumat.`); return }
    if (!get('khatib') && !get('imam') && !get('muadzin')) { errors.push(`Baris ${line}: isi minimal satu nama.`); return }
    if (tooLong(get('khatib'), get('imam'), get('muadzin'))) { errors.push(`Baris ${line}: nama paling panjang ${OFFICER_NAME_MAX} karakter.`); return }
    rows.push({ date, khatib: get('khatib'), imam: get('imam'), muadzin: get('muadzin') })
  })
  return errors.length ? { rows: [], errors } : { rows, errors }
}

/** `malam,imam,bilal,kultum,takjil`: names per night number; the nights must be made first (30-night generator). */
export function parseRamadhanCsv(text: string, nights: number[]): { rows: RamadhanNames[]; errors: string[] } {
  const parsed = table(text, RAMADHAN_COLUMNS)
  if (typeof parsed === 'string') return { rows: [], errors: [parsed] }
  const rows: RamadhanNames[] = [], errors: string[] = [], seen = new Set<number>()
  parsed.body.forEach((cells, i) => {
    if (errors.length >= MAX_ERRORS) return
    const line = i + 2, get = (column: typeof RAMADHAN_COLUMNS[number]) => parsed.cell(cells, column)
    const night = /^\d{1,2}$/.test(get('malam')) ? Number(get('malam')) : 0
    if (night < 1 || night > RAMADHAN_NIGHTS) { errors.push(`Baris ${line}: malam "${get('malam')}" harus angka 1–${RAMADHAN_NIGHTS}.`); return }
    if (!nights.includes(night)) { errors.push(`Baris ${line}: malam ke-${night} belum dibuat. Buat 30 malam dulu.`); return }
    if (seen.has(night)) { errors.push(`Baris ${line}: malam ke-${night} muncul lebih dari sekali.`); return }
    seen.add(night)
    if ([get('imam'), get('bilal'), get('kultum')].some(name => name.length > OFFICER_NAME_MAX)) { errors.push(`Baris ${line}: nama paling panjang ${OFFICER_NAME_MAX} karakter.`); return }
    if (get('takjil').length > TAKJIL_MAX) { errors.push(`Baris ${line}: takjil paling panjang ${TAKJIL_MAX} karakter.`); return }
    rows.push({ night, imam: get('imam'), bilal: get('bilal'), kultum: get('kultum'), takjil: get('takjil') })
  })
  return errors.length ? { rows: [], errors } : { rows, errors }
}

// The manual prayer schedule (CSV): parsing and the template. Pure, shared by the admin page and the server.
// Columns: tanggal, imsak, subuh, terbit, dzuhur, ashar, maghrib, isya. Imsak and Terbit may be empty (then computed).
// Accepts `,` or `;` (spreadsheets set to Indonesian save with `;`), dates as YYYY-MM-DD or DD/MM/YYYY, times as HH:MM or HH.MM.
import { hhmm, parseHhmm, parseIsoDate, type ManualDay, type PrayerKey } from './prayer'

export type ScheduleRow = {
  date: string
  imsak: number | null
  subuh: number
  terbit: number | null
  dzuhur: number
  ashar: number
  maghrib: number
  isya: number
}

export const SCHEDULE_COLUMNS = ['tanggal', 'imsak', 'subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const
const REQUIRED: PrayerKey[] = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']
const OPTIONAL: PrayerKey[] = ['imsak', 'terbit']
export const SCHEDULE_MAX_ROWS = 800
const MAX_ERRORS = 20

/** RFC 4180 fields: quotes, doubled quotes, and line breaks inside quotes. */
export function records(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"' && field === '') quoted = true
    else if (char === delimiter) { row.push(field); field = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += char
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter(cells => cells.some(cell => cell.trim() !== ''))
}

export function parseDate(text: string): string | null {
  const value = text.trim()
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  const iso = slashed ? `${slashed[3]}-${slashed[2].padStart(2, '0')}-${slashed[1].padStart(2, '0')}` : value
  return parseIsoDate(iso) ? iso : null
}

export function parseScheduleCsv(text: string): { rows: ScheduleRow[]; errors: string[] } {
  const clean = text.replace(/^﻿/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ','
  const [header, ...body] = records(clean, delimiter)
  if (!header) return { rows: [], errors: ['File kosong.'] }
  const names = header.map(cell => cell.trim().toLowerCase())
  const index = Object.fromEntries(SCHEDULE_COLUMNS.map(column => [column, names.indexOf(column)])) as Record<(typeof SCHEDULE_COLUMNS)[number], number>
  const missing = (['tanggal', ...REQUIRED] as const).filter(column => index[column] < 0)
  if (missing.length) return { rows: [], errors: [`Kolom wajib tidak ada: ${missing.join(', ')}. Gunakan template.`] }
  if (body.length === 0) return { rows: [], errors: ['Tidak ada baris jadwal.'] }
  if (body.length > SCHEDULE_MAX_ROWS) return { rows: [], errors: [`Maksimal ${SCHEDULE_MAX_ROWS} baris sekali unggah.`] }

  const rows: ScheduleRow[] = []
  const errors: string[] = []
  const seen = new Set<string>()
  body.forEach((cells, i) => {
    if (errors.length >= MAX_ERRORS) return
    const line = i + 2
    const cell = (column: (typeof SCHEDULE_COLUMNS)[number]) => (index[column] >= 0 ? cells[index[column]] ?? '' : '').trim()
    const date = parseDate(cell('tanggal'))
    if (!date) { errors.push(`Baris ${line}: tanggal "${cell('tanggal')}" tidak valid.`); return }
    if (seen.has(date)) { errors.push(`Baris ${line}: tanggal ${date} muncul lebih dari sekali.`); return }
    seen.add(date)
    const times: Partial<Record<PrayerKey, number | null>> = {}
    for (const key of [...REQUIRED, ...OPTIONAL]) {
      const raw = cell(key)
      if (!raw && OPTIONAL.includes(key)) { times[key] = null; continue }
      const value = parseHhmm(raw)
      if (value === null) { errors.push(`Baris ${line}: jam ${key} "${raw}" tidak valid (pakai JJ:MM).`); return }
      times[key] = value
    }
    const ordered = (['imsak', 'subuh', 'terbit', 'dzuhur', 'ashar', 'maghrib', 'isya'] as const).map(key => times[key]).filter((value): value is number => value !== null && value !== undefined)
    if (ordered.some((value, j) => j > 0 && value <= ordered[j - 1])) { errors.push(`Baris ${line}: urutan jam tidak benar.`); return }
    rows.push({ date, imsak: times.imsak ?? null, subuh: times.subuh!, terbit: times.terbit ?? null, dzuhur: times.dzuhur!, ashar: times.ashar!, maghrib: times.maghrib!, isya: times.isya! })
  })
  return errors.length ? { rows: [], errors } : { rows, errors }
}

/** A filled template: the header, then the given rows (the admin page passes the computed times of the coming days). */
export function scheduleCsv(rows: ScheduleRow[]) {
  const time = (value: number | null) => (value === null ? '' : hhmm(value))
  return [SCHEDULE_COLUMNS.join(','), ...rows.map(row => [row.date, time(row.imsak), time(row.subuh), time(row.terbit), time(row.dzuhur), time(row.ashar), time(row.maghrib), time(row.isya)].join(','))].join('\r\n') + '\r\n'
}

/** A saved row as the times that replace the computed ones (empty Imsak and Terbit stay computed). */
export function manualDay(row: ScheduleRow | undefined): ManualDay | null {
  if (!row) return null
  return {
    subuh: row.subuh, dzuhur: row.dzuhur, ashar: row.ashar, maghrib: row.maghrib, isya: row.isya,
    ...(row.imsak !== null && { imsak: row.imsak }), ...(row.terbit !== null && { terbit: row.terbit }),
  }
}

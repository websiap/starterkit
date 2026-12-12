// Mizwala's rules and SQL. Runs only inside the Durable Object.
import { getSetting } from '@/features/settings/read'
import type { AgendaItem, Calendar, Schedule, ScheduleImport, TickerRow } from './contract'
import { monthStartProblem, type MonthStart } from './lib/hijri'
import { parseScheduleCsv, type ScheduleRow } from './lib/schedule-csv'

export function calendar(sql: SqlStorage): Calendar {
  return {
    monthStarts: sql.exec<MonthStart>('SELECT year, month, start FROM mizwala_month_starts ORDER BY start').toArray(),
    agenda: sql.exec<AgendaItem>('SELECT id, date, name FROM mizwala_agenda ORDER BY date, id LIMIT 500').toArray(),
  }
}

/** Declares (or with `start: null`, removes) the Gregorian date of day 1 of a Hijri month. */
export function setMonthStart(sql: SqlStorage, input: { year: number; month: number; start: string | null }): Calendar | { error: string } {
  if (input.start === null) {
    sql.exec('DELETE FROM mizwala_month_starts WHERE year = ? AND month = ?', input.year, input.month)
    return calendar(sql)
  }
  const problem = monthStartProblem({ year: input.year, month: input.month, start: input.start }, getSetting(sql, 'mizwala.hijriCorrection'))
  if (problem) return { error: problem }
  const taken = sql.exec<{ year: number; month: number }>('SELECT year, month FROM mizwala_month_starts WHERE start = ? AND NOT (year = ? AND month = ?)', input.start, input.year, input.month).toArray()[0]
  if (taken) return { error: 'Tanggal itu sudah menjadi awal bulan lain.' }
  sql.exec(`INSERT INTO mizwala_month_starts (year, month, start) VALUES (?, ?, ?)
    ON CONFLICT(year, month) DO UPDATE SET start = excluded.start`, input.year, input.month, input.start)
  return calendar(sql)
}

export function addAgenda(sql: SqlStorage, input: { date: string; name: string }): Calendar {
  sql.exec('INSERT INTO mizwala_agenda (date, name) VALUES (?, ?)', input.date, input.name)
  return calendar(sql)
}

export function deleteAgenda(sql: SqlStorage, id: number): Calendar | null {
  const deleted = sql.exec('DELETE FROM mizwala_agenda WHERE id = ? RETURNING id', id).toArray().length
  return deleted ? calendar(sql) : null
}

export function schedule(sql: SqlStorage): Schedule {
  return { rows: sql.exec<ScheduleRow>('SELECT date, imsak, subuh, terbit, dzuhur, ashar, maghrib, isya FROM mizwala_schedule ORDER BY date').toArray() }
}

/** Saves every date of the file, replacing what those dates had; other dates keep theirs. All or nothing. */
export function importSchedule(sql: SqlStorage, csv: string): ScheduleImport {
  const { rows, errors } = parseScheduleCsv(csv)
  if (errors.length) return { errors }
  for (const row of rows) {
    sql.exec(`INSERT INTO mizwala_schedule (date, imsak, subuh, terbit, dzuhur, ashar, maghrib, isya) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET imsak = excluded.imsak, subuh = excluded.subuh, terbit = excluded.terbit, dzuhur = excluded.dzuhur,
        ashar = excluded.ashar, maghrib = excluded.maghrib, isya = excluded.isya`,
    row.date, row.imsak, row.subuh, row.terbit, row.dzuhur, row.ashar, row.maghrib, row.isya)
  }
  return { imported: rows.length }
}

export function clearSchedule(sql: SqlStorage): { deleted: number } {
  return { deleted: sql.exec('DELETE FROM mizwala_schedule RETURNING date').toArray().length }
}

// Running text rows, in the order the TV shows them.

type TickerDbRow = { id: number; label: string; text: string; enabled: number }
export function ticker(sql: SqlStorage): { rows: TickerRow[] } {
  return { rows: sql.exec<TickerDbRow>('SELECT id, label, text, enabled FROM mizwala_ticker ORDER BY position, id').toArray().map(row => ({ ...row, enabled: row.enabled === 1 })) }
}

export function addTicker(sql: SqlStorage, input: { label: string; text: string; enabled: boolean }): { rows: TickerRow[] } {
  sql.exec('INSERT INTO mizwala_ticker (position, label, text, enabled) VALUES ((SELECT coalesce(max(position), 0) + 1 FROM mizwala_ticker), ?, ?, ?)', input.label, input.text, input.enabled ? 1 : 0)
  return ticker(sql)
}

export function updateTicker(sql: SqlStorage, id: number, input: { label: string; text: string; enabled: boolean }): { rows: TickerRow[] } | null {
  const done = sql.exec('UPDATE mizwala_ticker SET label = ?, text = ?, enabled = ? WHERE id = ? RETURNING id', input.label, input.text, input.enabled ? 1 : 0, id).toArray().length
  return done ? ticker(sql) : null
}

/** Swaps a row with its neighbour above (-1) or below (1); at an end nothing moves. */
export function moveTicker(sql: SqlStorage, id: number, direction: -1 | 1): { rows: TickerRow[] } | null {
  const ids = sql.exec<{ id: number }>('SELECT id FROM mizwala_ticker ORDER BY position, id').toArray().map(row => row.id)
  const from = ids.indexOf(id)
  if (from < 0) return null
  const to = from + direction
  if (to >= 0 && to < ids.length) [ids[from], ids[to]] = [ids[to], ids[from]]
  ids.forEach((rowId, index) => sql.exec('UPDATE mizwala_ticker SET position = ? WHERE id = ?', index + 1, rowId))
  return ticker(sql)
}

export function deleteTicker(sql: SqlStorage, id: number): { rows: TickerRow[] } | null {
  return sql.exec('DELETE FROM mizwala_ticker WHERE id = ? RETURNING id', id).toArray().length ? ticker(sql) : null
}

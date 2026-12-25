import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Holiday } from './contract'

// Runs inside the Db Durable Object. Admin routes only. The weekly day off of each shift is in `shifts.work_days`, not here.

// `date AS id` gives the list's tie-break `ORDER BY ..., id` a column to use (the table is keyed by date and has no rowid).
const HOLIDAY_LIST: ListSpec = {
  search: "(name || ' ' || date)",
  sort: { date: 'date', name: 'name COLLATE NOCASE' },
  defaultSort: '-date',
  facets: {},
}
const missing: Failure = { error: 'Hari libur tidak ditemukan.', status: 404 }

export function listHolidays(sql: SqlStorage, search: string): ListPage<Holiday> {
  return listPage<Holiday & { id: number }>(sql, 'holidays', 'date, name, date AS id', HOLIDAY_LIST, parseListQuery(new URLSearchParams(search), HOLIDAY_LIST))
}

export function createHoliday(sql: SqlStorage, input: Holiday): Holiday | Failure {
  if (sql.exec('SELECT 1 FROM holidays WHERE date = ?', input.date).toArray().length) return { error: 'Tanggal itu sudah ada di daftar hari libur.', status: 409 }
  sql.exec('INSERT INTO holidays (date, name) VALUES (?, ?)', input.date, input.name)
  return input
}

export function renameHoliday(sql: SqlStorage, date: string, name: string): Holiday | Failure {
  return sql.exec('UPDATE holidays SET name = ? WHERE date = ? RETURNING date', name, date).toArray().length ? { date, name } : missing
}

/** Removing a holiday does not touch attendance already recorded: its minutes were stored when it was written. */
export function deleteHoliday(sql: SqlStorage, date: string): { deleted: true } | Failure {
  return sql.exec('DELETE FROM holidays WHERE date = ? RETURNING date', date).toArray().length ? { deleted: true } : missing
}

/** The holiday name for a date, or null. */
export function holidayName(sql: SqlStorage, date: string): string | null {
  return sql.exec<{ name: string }>('SELECT name FROM holidays WHERE date = ?', date).toArray()[0]?.name ?? null
}

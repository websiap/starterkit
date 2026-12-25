import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { getSettings } from '@/features/attendance/config'
import { localTime } from '@/features/attendance/server'
import type { Shift, ShiftInput } from './contract'
import { changeShiftDays } from './rules'
import { DEFAULT_WORK_DAYS } from './work-days'

// Runs inside the Db Durable Object.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const COLUMNS = 'id, name, start_time, end_time, work_days, created_at, (SELECT count(*) FROM employees WHERE employees.shift_id = shifts.id) AS employee_count'
const SHIFT_LIST: ListSpec = {
  search: 'name',
  sort: { name: 'name COLLATE NOCASE', start_time: 'start_time', end_time: 'end_time', employee_count: 'employee_count' },
  defaultSort: 'start_time',
  facets: {},
}
const missing: Failure = { error: 'Shift tidak ditemukan.', status: 404 }

export function listShifts(sql: SqlStorage, search: string): ListPage<Shift> {
  return listPage<Shift>(sql, 'shifts', COLUMNS, SHIFT_LIST, parseListQuery(new URLSearchParams(search), SHIFT_LIST))
}

function getShift(sql: SqlStorage, id: number): Shift | null {
  return sql.exec<Shift>(`SELECT ${COLUMNS} FROM shifts WHERE id = ?`, id).toArray()[0] ?? null
}

function createShift(sql: SqlStorage, { name, start_time, end_time, work_days = DEFAULT_WORK_DAYS }: ShiftInput): Shift {
  return getShift(sql, sql.exec<{ id: number }>('INSERT INTO shifts (name, start_time, end_time, work_days) VALUES (?, ?, ?, ?) RETURNING id', name, start_time, end_time, work_days).one().id)!
}

/**
 * Creates a shift when `id` is undefined; otherwise updates it. New work days apply from `work_days_from`: the days before keep the
 * old ones for each employee of the shift. Attendance already recorded keeps its minutes either way.
 */
export function saveShift(storage: Storage, input: ShiftInput, id: number | undefined, now: Date): Shift | Failure {
  const { sql } = storage
  if (id === undefined) return createShift(sql, input)
  const old = getShift(sql, id)
  if (!old) return missing
  const workDays = input.work_days ?? old.work_days
  const today = localTime(now, getSettings(sql).timezone).date
  const from = input.work_days_from ?? today
  if (from > today) return { error: 'Tanggal berlakunya hari kerja tidak boleh di masa depan.', status: 422 }
  return storage.transactionSync(() => {
    if (workDays !== old.work_days) {
      for (const { user_id } of sql.exec<{ user_id: number }>('SELECT user_id FROM employees WHERE shift_id = ?', id).toArray()) changeShiftDays(sql, user_id, id, from, workDays)
    }
    sql.exec('UPDATE shifts SET name = ?, start_time = ?, end_time = ?, work_days = ? WHERE id = ?', input.name, input.start_time, input.end_time, workDays, id)
    return getShift(sql, id)!
  })
}

/** Creates every shift of a set, or none. Afterwards they are ordinary shifts, changed one by one. */
export const createShiftSet = (storage: Storage, inputs: ShiftInput[]): Shift[] =>
  storage.transactionSync(() => inputs.map((input) => createShift(storage.sql, input)))

/** A shift that employees still use cannot be deleted. */
export function deleteShift(sql: SqlStorage, id: number): { deleted: true } | Failure {
  const used = sql.exec<{ total: number }>('SELECT count(*) AS total FROM employees WHERE shift_id = ?', id).one().total
  if (used) return { error: `Shift masih dipakai ${used} karyawan. Pindahkan mereka ke shift lain dahulu.`, status: 409 }
  return sql.exec('DELETE FROM shifts WHERE id = ? RETURNING id', id).toArray().length ? { deleted: true } : missing
}

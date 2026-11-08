import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Shift, ShiftInput } from './contract'

// Runs inside the AbsensiDb Durable Object.

const COLUMNS = 'id, name, start_time, end_time, created_at, (SELECT count(*) FROM employees WHERE employees.shift_id = shifts.id) AS employee_count'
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

/** Creates a shift when `id` is undefined; otherwise updates it. */
export function saveShift(sql: SqlStorage, input: ShiftInput, id?: number): Shift | Failure {
  if (id === undefined) {
    const created = sql.exec<{ id: number }>('INSERT INTO shifts (name, start_time, end_time) VALUES (?, ?, ?) RETURNING id', input.name, input.start_time, input.end_time).one()
    return getShift(sql, created.id)!
  }
  const updated = sql.exec('UPDATE shifts SET name = ?, start_time = ?, end_time = ? WHERE id = ? RETURNING id', input.name, input.start_time, input.end_time, id).toArray()
  return updated.length ? getShift(sql, id)! : missing
}

/** A shift that employees still use cannot be deleted. */
export function deleteShift(sql: SqlStorage, id: number): { deleted: true } | Failure {
  const used = sql.exec<{ total: number }>('SELECT count(*) AS total FROM employees WHERE shift_id = ?', id).one().total
  if (used) return { error: `Shift masih dipakai ${used} karyawan. Pindahkan mereka ke shift lain dahulu.`, status: 409 }
  return sql.exec('DELETE FROM shifts WHERE id = ? RETURNING id', id).toArray().length ? { deleted: true } : missing
}

import { isFailure, type Failure } from '@/features/common/contract'
import { getSettings } from '@/features/attendance/config'
import { localTime } from '@/features/attendance/server'
import { createUser } from '@/features/auth/server'
import type { ListPage } from '@/features/list/contract'
import { leaveShift } from '@/features/shifts/rules'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { parseCreateEmployee, parseEmployeeProfile, type Employee, type EmployeeProfile } from './contract'

// Runs inside the Db Durable Object. An employee is a `users` row (login) plus an `employees` row (profile).
// Only admins reach these functions (routes live under /api/admin). Deactivation and password resets use the users API.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = Omit<Employee, 'location_ids' | 'active' | 'must_change_password' | 'face_enrolled'> & { location_ids: string | null; active: number; must_change_password: number; face_enrolled: number }

const FROM = 'employees JOIN users ON users.id = employees.user_id LEFT JOIN shifts ON shifts.id = employees.shift_id'
// `employees.id AS id` makes the list's tie-break `ORDER BY ..., id` unambiguous across the joined tables.
const COLUMNS = `employees.id AS id, employees.user_id, users.username, users.role, employees.name, employees.position, employees.phone, employees.address,
  employees.joined_on, employees.shift_id, shifts.name AS shift_name, employees.base_salary, users.active, users.must_change_password, employees.created_at,
  (SELECT group_concat(location_id) FROM employee_locations WHERE employee_id = employees.id) AS location_ids,
  EXISTS (SELECT 1 FROM face_profiles WHERE face_profiles.user_id = employees.user_id) AS face_enrolled`
const EMPLOYEE_LIST: ListSpec = {
  search: "(employees.name || ' ' || users.username)",
  sort: { name: 'employees.name COLLATE NOCASE', username: 'users.username', position: 'employees.position COLLATE NOCASE', shift: 'shifts.name COLLATE NOCASE', joined_on: 'employees.joined_on', status: 'users.active' },
  defaultSort: 'name',
  facets: { status: { column: 'users.active', values: { active: 1, inactive: 0 } } },
}
const invalid: Failure = { error: 'Isi nama (maks. 255 karakter) dan data karyawan yang valid.', status: 400 }
const missing: Failure = { error: 'Karyawan tidak ditemukan.', status: 404 }

const toEmployee = (row: Row): Employee => ({
  ...row,
  location_ids: row.location_ids ? row.location_ids.split(',').map(Number) : [],
  active: row.active === 1,
  must_change_password: row.must_change_password === 1,
  face_enrolled: row.face_enrolled === 1,
})

/** `search` is the raw query string of the request (q, sort, page, size, status). */
export function listEmployees(sql: SqlStorage, search: string): ListPage<Employee> {
  const page = listPage<Row>(sql, FROM, COLUMNS, EMPLOYEE_LIST, parseListQuery(new URLSearchParams(search), EMPLOYEE_LIST))
  return { items: page.items.map(toEmployee), total: page.total }
}

function getEmployee(sql: SqlStorage, id: number): Employee | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE employees.id = ?`, id).toArray()[0]
  return row ? toEmployee(row) : null
}

/** The shift and every location must exist. */
function checkReferences(sql: SqlStorage, profile: EmployeeProfile): Failure | null {
  if (profile.shift_id !== null && !sql.exec('SELECT 1 FROM shifts WHERE id = ?', profile.shift_id).toArray().length) return { error: 'Shift tidak ditemukan.', status: 422 }
  if (profile.location_ids.length) {
    const found = sql.exec<{ total: number }>(`SELECT count(*) AS total FROM locations WHERE id IN (${profile.location_ids.map(() => '?').join(', ')})`, ...profile.location_ids).one().total
    if (found !== profile.location_ids.length) return { error: 'Lokasi kerja tidak ditemukan.', status: 422 }
  }
  return null
}

function assignLocations(sql: SqlStorage, employeeId: number, locationIds: number[]) {
  sql.exec('DELETE FROM employee_locations WHERE employee_id = ?', employeeId)
  for (const locationId of locationIds) sql.exec('INSERT INTO employee_locations (employee_id, location_id) VALUES (?, ?)', employeeId, locationId)
}

/** Creates the member account (temporary password, forced change) and its profile. */
export async function createEmployee(storage: Storage, pepper: string, token: string | null, value: unknown): Promise<Employee | Failure> {
  const input = parseCreateEmployee(value)
  if (!input) return invalid
  const { sql } = storage
  const bad = checkReferences(sql, input.profile)
  if (bad) return bad
  const created = await createUser(storage, pepper, token, { username: input.username, password: input.password, role: 'member' })
  if (isFailure(created)) return created
  const { profile } = input
  try {
    return storage.transactionSync(() => {
      const row = sql.exec<{ id: number }>(`INSERT INTO employees (user_id, name, position, phone, address, joined_on, shift_id, base_salary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, created.user.id, profile.name, profile.position, profile.phone, profile.address, profile.joined_on, profile.shift_id, profile.base_salary).one()
      assignLocations(sql, row.id, profile.location_ids)
      return getEmployee(sql, row.id)!
    })
  } catch {
    // The reference check passed before the password was hashed; if something changed meanwhile, do not leave an account without a profile.
    sql.exec('DELETE FROM users WHERE id = ?', created.user.id)
    return { error: 'Gagal menyimpan data karyawan. Coba lagi.', status: 500 }
  }
}

/** A new shift with other work days applies from today: the days before keep the old ones (shifts/rules.ts). */
export function updateEmployee(storage: Storage, id: number, value: unknown, now: Date): Employee | Failure {
  const profile = parseEmployeeProfile(value)
  if (!profile) return invalid
  const { sql } = storage
  const bad = checkReferences(sql, profile)
  if (bad) return bad
  return storage.transactionSync(() => {
    const old = sql.exec<{ user_id: number; shift_id: number | null }>('SELECT user_id, shift_id FROM employees WHERE id = ?', id).toArray()[0]
    // A first shift says nothing about the time before it, so it applies to all of it.
    if (old && old.shift_id !== null && old.shift_id !== profile.shift_id) leaveShift(sql, old.user_id, old.shift_id, localTime(now, getSettings(sql).timezone).date)
    const updated = sql.exec(`UPDATE employees SET name = ?, position = ?, phone = ?, address = ?, joined_on = ?, shift_id = ?, base_salary = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING id`, profile.name, profile.position, profile.phone, profile.address, profile.joined_on, profile.shift_id, profile.base_salary, id).toArray()
    if (!updated.length) return missing
    assignLocations(sql, id, profile.location_ids)
    return getEmployee(sql, id)!
  })
}

import { changing } from './access'
import { writeAudit } from './audit'
import { ROLE_LABEL, STAFF_ROLES, asRecord, invalid, isError, notFound, type AppError, type StaffRole, type StaffRow } from './contract'

// Officer roles (SPEC 2): the admin gives one to a member account made on the users page.

type Row = { id: number; username: string; name: string; active: number; role: StaffRole | null }
const SELECT = `SELECT u.id, u.username, coalesce(nullif(u.display_name, ''), u.username) AS name, u.active, s.role FROM users u LEFT JOIN bukuwarga_staff s ON s.user_id = u.id WHERE u.role = 'member'`
const staffRow = (row: Row): StaffRow => ({ userId: row.id, username: row.username, name: row.name, active: row.active === 1, role: row.role })

export function listStaff(sql: SqlStorage, userId: number): { items: StaffRow[] } | AppError {
  const actor = changing(sql, userId, 'admin')
  return isError(actor) ? actor : { items: sql.exec<Row>(`${SELECT} ORDER BY s.role IS NULL, name COLLATE NOCASE`).toArray().map(staffRow) }
}

/** `{ role }`: one of the officer roles, or null to take it away. */
export function setStaff(sql: SqlStorage, userId: number, memberId: number, value: unknown): StaffRow | AppError {
  const actor = changing(sql, userId, 'admin')
  if (isError(actor)) return actor
  const role = asRecord(value).role
  if (role !== null && !STAFF_ROLES.includes(role as StaffRole)) return invalid('Pilih peran yang tersedia.')
  const find = () => sql.exec<Row>(`${SELECT} AND u.id = ?`, memberId).toArray()[0]
  const before = find()
  if (!before) return notFound('Akun')
  if (before.role === role) return staffRow(before)
  if (role === null) sql.exec('DELETE FROM bukuwarga_staff WHERE user_id = ?', memberId)
  else sql.exec('INSERT INTO bukuwarga_staff (user_id, role) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role', memberId, role as string)
  const label = (r: StaffRole | null) => r ? ROLE_LABEL[r] : 'Tanpa peran'
  writeAudit(sql, actor, 'general', 'Peran diubah', before.name, label(before.role), label(role as StaffRole | null))
  return staffRow(find()!)
}

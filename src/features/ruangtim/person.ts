// The signed-in person as the server checks them, read in the same synchronous block as the change that depends on it.
import type { CompanyRole } from './access'
import type { Failure } from './contract'

/** The signed-in person, as the server checks them. */
export type Person = { id: number; role: CompanyRole; fullName: string }

/**
 * The active person `userId` as a member of the company, or the error to answer. Routes pass the id of the session's
 * user (checked by the starter); an account without a member row (made outside this plugin) has no access.
 */
export function personOf(sql: SqlStorage, userId: number): Person | Failure {
  const row = sql.exec<{ id: number; role: CompanyRole; full_name: string }>(`SELECT m.user_id AS id, m.role, m.full_name FROM rt_members m
    JOIN users ON users.id = m.user_id WHERE m.user_id = ? AND users.active = 1`, userId).toArray()[0]
  return row ? { id: row.id, role: row.role, fullName: row.full_name } : { error: 'Akun ini belum terdaftar sebagai anggota perusahaan.', status: 403 }
}

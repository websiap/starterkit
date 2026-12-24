// Who may see and change what (SPEC 2). Every rule reads the database, inside the Durable Object; a record that somebody
// may not see is answered like one that does not exist.
import type { AuthRole } from '@/features/auth/contract'
import { forbidden, type AppError } from './contract'

export type Staff = { id: number; admin: boolean; name: string }

/** The active staff account behind a request. The Worker has checked the session; this reads the role fresh. */
export function staff(sql: SqlStorage, userId: number): Staff | null {
  const row = sql.exec<{ role: AuthRole; name: string }>("SELECT role, coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ? AND active = 1", userId).toArray()[0]
  return row ? { id: userId, admin: row.role === 'admin', name: row.name } : null
}
export const NO_STAFF = forbidden('Akun ini tidak aktif.')
export function adminOnly(sql: SqlStorage, userId: number): AppError | null {
  return staff(sql, userId)?.admin ? null : forbidden('Hanya admin.')
}

/** Own records, and everything for an admin. */
export const owns = (me: Staff | null, ownerId: number | null): me is Staff => !!me && (me.admin || ownerId === me.id)

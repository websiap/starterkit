// Hak akses staf (Durable Object only): each staff account's permissions. An account without a row has full access.
import { FULL_ACCESS, withSameGroupViews, type Access, type StaffMember } from './permissions'

type Row = { id: number; username: string; display_name: string | null; active: number; permissions: string | null }
const parsed = (json: string): Access => ({ full: false, permissions: withSameGroupViews(JSON.parse(json) as unknown[]) })

/**
 * What a staff account may do now. The store always has someone with full access: when the last such account is gone
 * (deleted, deactivated, or no longer staff), the oldest active staff account gets it, or nobody could manage staff.
 */
export function accessOf(sql: SqlStorage, userId: number): Access {
  const row = sql.exec<{ permissions: string }>('SELECT permissions FROM shopkit_staff_access WHERE user_id = ?', userId).toArray()[0]
  if (!row) return FULL_ACCESS
  const heir = sql.exec<{ id: number; full: number }>(`SELECT u.id, a.user_id IS NULL AS full FROM users u LEFT JOIN shopkit_staff_access a ON a.user_id = u.id
    WHERE u.role = 'admin' AND u.active = 1 ORDER BY full DESC, u.id LIMIT 1`).toArray()[0]
  return heir && !heir.full && heir.id === userId ? FULL_ACCESS : parsed(row.permissions)
}

export function listStaff(sql: SqlStorage, selfId: number): StaffMember[] {
  return sql.exec<Row>(`SELECT u.id, u.username, u.display_name, u.active, a.permissions FROM users u LEFT JOIN shopkit_staff_access a ON a.user_id = u.id
    WHERE u.role = 'admin' ORDER BY u.active DESC, u.id`).toArray()
    .map((r) => ({ id: r.id, username: r.username, name: r.display_name || r.username, active: !!r.active, self: r.id === selfId, ...accessOf(sql, r.id) }))
}

/** Sets a staff account's access. Nobody limits their own account, so whoever saves keeps full access. Null: no such staff. */
export function saveAccess(sql: SqlStorage, actorId: number, userId: number, access: Access): { ok: true } | { error: string } | null {
  if (!sql.exec(`SELECT 1 FROM users WHERE id = ? AND role = 'admin'`, userId).toArray().length) return null
  if (access.full) sql.exec('DELETE FROM shopkit_staff_access WHERE user_id = ?', userId)
  else if (userId === actorId) return { error: 'Anda tidak bisa membatasi akses akun sendiri.' }
  else sql.exec(`INSERT INTO shopkit_staff_access (user_id, permissions, updated_at, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET permissions = excluded.permissions, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  userId, JSON.stringify(access.permissions), Date.now(), actorId)
  return { ok: true }
}

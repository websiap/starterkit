import { verifyPassword } from '@/features/auth/server'
import { type Sql, clampInt, now, UserError } from './sql'

export function audit(sql: Sql, adminId: number, event: string, detail = '') {
  sql.exec('INSERT INTO audit_log (at, admin_id, event, detail) VALUES (?, ?, ?, ?)', now(), adminId, event, detail)
}

/** Sensitive provider changes use the starter password hash and pepper, never a second identity store. */
export async function confirmPassword(sql: Sql, pepper: string, adminId: number, password: string) {
  const user = sql.exec<{ password_hash: string; active: number; role: string; must_change_password: number }>('SELECT password_hash, active, role, must_change_password FROM users WHERE id = ?', adminId).toArray()[0]
  if (!user || !user.active || user.role !== 'admin' || user.must_change_password || typeof password !== 'string' || password.length > 128 || !(await verifyPassword(password, user.password_hash, pepper)).ok) {
    audit(sql, adminId, 'confirm.failed')
    throw new UserError('Password salah.')
  }
  const current = sql.exec<{ password_hash: string; active: number; role: string; must_change_password: number }>('SELECT password_hash, active, role, must_change_password FROM users WHERE id = ?', adminId).toArray()[0]
  if (!current || current.password_hash !== user.password_hash || !current.active || current.role !== 'admin' || current.must_change_password) throw new UserError('Silakan login kembali.')
}

export interface AuditItem { id: number; at: number; admin_name: string | null; event: string; detail: string }
export function listAudit(sql: Sql, f: { limit?: number; offset?: number; event?: string } = {}) {
  const limit = clampInt(f.limit, 50, 1, 200)
  const offset = clampInt(f.offset, 0, 0, 1_000_000)
  const where = f.event ? 'WHERE l.event LIKE ?' : ''
  const args = f.event ? [`${f.event}%`] : []
  const total = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM audit_log l ${where}`, ...args).one().n
  const data = sql.exec<AuditItem>(
    `SELECT l.id, l.at,
       CASE
         WHEN a.id IS NULL THEN NULL
         WHEN NULLIF(TRIM(a.display_name), '') IS NOT NULL AND EXISTS (
           SELECT 1 FROM users b
           WHERE b.id != a.id
             AND lower(COALESCE(NULLIF(TRIM(b.display_name), ''), b.username)) = lower(TRIM(a.display_name))
         ) THEN TRIM(a.display_name) || ' (' || a.username || ')'
         ELSE COALESCE(NULLIF(TRIM(a.display_name), ''), a.username)
       END AS admin_name,
       l.event, l.detail
     FROM audit_log l
     LEFT JOIN users a ON a.id = l.admin_id
     ${where}
     ORDER BY l.at DESC, l.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset,
  ).toArray()
  return { data, total, limit, offset }
}

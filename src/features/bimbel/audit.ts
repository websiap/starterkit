import type { Actor } from './access'

// Append-only log of sensitive changes, read by the central admin. Call it in the same write as the change.

export type AuditEntry = { action: string; branchId?: number | null; detail?: Record<string, unknown> }

export function writeAudit(sql: SqlStorage, actor: Pick<Actor, 'userId' | 'username'>, entry: AuditEntry) {
  const detail = JSON.stringify(entry.detail ?? {})
  sql.exec('INSERT INTO bimbel_audit (user_id, username, branch_id, action, detail) VALUES (?, ?, ?, ?, ?)',
    actor.userId, actor.username, entry.branchId ?? null, entry.action, detail.length > 4000 ? '{"truncated":true}' : detail)
}

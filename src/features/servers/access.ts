import type { AccessLogEntry, Grant, ServerAccess } from './contract'

// Who besides admins may open terminals on a server (root access), and the log of every change. Runs inside the
// Durable Object.

type Actor = { id: number }

const nameOf = (sql: SqlStorage, userId: number) =>
  sql.exec<{ name: string }>("SELECT coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ?", userId).toArray()[0]?.name ?? null

export function serverAccess(sql: SqlStorage, serverId: number): ServerAccess | null {
  if (!sql.exec('SELECT 1 FROM srv_servers WHERE id = ?', serverId).toArray().length) return null
  const grants = sql.exec<Grant>(`SELECT g.user_id, coalesce(nullif(u.display_name, ''), u.username) AS user_name,
      coalesce(nullif(b.display_name, ''), b.username) AS granted_by, g.created_at
    FROM srv_grants g JOIN users u ON u.id = g.user_id LEFT JOIN users b ON b.id = g.granted_by
    WHERE g.server_id = ? ORDER BY user_name COLLATE NOCASE`, serverId).toArray()
  const log = sql.exec<AccessLogEntry>(`SELECT id, action, user_name, actor_name, at FROM srv_access_log
    WHERE server_id = ? ORDER BY id DESC LIMIT 50`, serverId).toArray()
  return { grants, log }
}

function record(sql: SqlStorage, serverId: number, action: 'grant' | 'revoke', userName: string, actor: Actor) {
  const server = sql.exec<{ name: string }>('SELECT name FROM srv_servers WHERE id = ?', serverId).one()
  sql.exec(`INSERT INTO srv_access_log (server_id, server_name, action, user_name, actor_name, at) VALUES (?, ?, ?, ?, ?, ?)`,
    serverId, server.name, action, userName, nameOf(sql, actor.id) ?? '?', new Date().toISOString())
}

export type GrantResult = { ok: true } | { error: string; status: 400 | 404 | 409 }

/** Gives an active member root access to the server. Admins reach every server already. */
export function grant(sql: SqlStorage, actor: Actor, serverId: number, userId: unknown): GrantResult {
  if (!sql.exec('SELECT 1 FROM srv_servers WHERE id = ?', serverId).toArray().length) return { error: 'Server tidak ditemukan.', status: 404 }
  const user = typeof userId === 'number' && Number.isSafeInteger(userId)
    ? sql.exec<{ role: string; active: number }>('SELECT role, active FROM users WHERE id = ?', userId).toArray()[0]
    : undefined
  if (!user || !user.active) return { error: 'Pengguna tidak ditemukan atau tidak aktif.', status: 400 }
  if (user.role === 'admin') return { error: 'Admin sudah punya akses ke semua server.', status: 400 }
  const added = sql.exec(`INSERT INTO srv_grants (server_id, user_id, granted_by, created_at) VALUES (?, ?, ?, ?)
    ON CONFLICT DO NOTHING`, serverId, userId, actor.id, new Date().toISOString()).rowsWritten
  if (!added) return { error: 'Pengguna ini sudah punya akses.', status: 409 }
  record(sql, serverId, 'grant', nameOf(sql, userId as number)!, actor)
  return { ok: true }
}

/**
 * Takes a member's access away. Answers the ids of their running sessions on the server, which the route closes:
 * losing access ends root shells at once.
 */
export function revoke(sql: SqlStorage, actor: Actor, serverId: number, userId: number): { sessions: number[] } | null {
  const removed = sql.exec('DELETE FROM srv_grants WHERE server_id = ? AND user_id = ?', serverId, userId).rowsWritten
  if (!removed) return null
  record(sql, serverId, 'revoke', nameOf(sql, userId) ?? '?', actor)
  const sessions = sql.exec<{ id: number }>(`SELECT id FROM srv_sessions WHERE server_id = ? AND user_id = ?
    AND started_at IS NOT NULL AND ended_at IS NULL`, serverId, userId).toArray().map(row => row.id)
  return { sessions }
}

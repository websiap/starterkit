import { parseGrantAccount, type AccessLogEntry, type Grant, type ServerAccess } from './contract'

// Who besides admins may open terminals on a server (an existing Linux account or root), and the log of every change.
// Runs inside the Durable Object.

type Actor = { id: number }
type GrantRow = Omit<Grant, 'privileged_groups'> & { privileged_groups: string | null }

const nameOf = (sql: SqlStorage, userId: number) =>
  sql.exec<{ name: string }>("SELECT coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ?", userId).toArray()[0]?.name ?? null

const parseGroupsColumn = (value: string | null): string[] | null =>
  value === null ? null : value === '' ? [] : value.split(',')

export function serverAccess(sql: SqlStorage, serverId: number): ServerAccess | null {
  if (!sql.exec('SELECT 1 FROM srv_servers WHERE id = ?', serverId).toArray().length) return null
  const grants = sql.exec<GrantRow>(`SELECT g.user_id, coalesce(nullif(u.display_name, ''), u.username) AS user_name,
      g.linux_user, g.privileged_groups,
      coalesce(nullif(b.display_name, ''), b.username) AS granted_by, g.created_at
    FROM srv_grants g JOIN users u ON u.id = g.user_id LEFT JOIN users b ON b.id = g.granted_by
    WHERE g.server_id = ? ORDER BY user_name COLLATE NOCASE`, serverId).toArray()
    .map(row => ({ ...row, privileged_groups: parseGroupsColumn(row.privileged_groups) }))
  const log = sql.exec<AccessLogEntry>(`SELECT id, action, user_name, actor_name, linux_user, at FROM srv_access_log
    WHERE server_id = ? ORDER BY id DESC LIMIT 50`, serverId).toArray()
  return { grants, log }
}

function record(sql: SqlStorage, serverId: number, action: 'grant' | 'revoke' | 'change', userName: string, linuxUser: string, actor: Actor) {
  const server = sql.exec<{ name: string }>('SELECT name FROM srv_servers WHERE id = ?', serverId).one()
  sql.exec(`INSERT INTO srv_access_log (server_id, server_name, action, user_name, actor_name, linux_user, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    serverId, server.name, action, userName, nameOf(sql, actor.id) ?? '?', linuxUser, new Date().toISOString())
}

export type GrantResult = { ok: true; linux_user: string } | { error: string; status: 400 | 404 | 409 }
export type ChangeGrantResult = { ok: true; linux_user: string; closed: number } | { error: string; status: 400 | 404 }

const runningSessionsOf = (sql: SqlStorage, serverId: number, userId: number) =>
  sql.exec<{ closed: number }>(`SELECT count(*) AS closed FROM srv_sessions WHERE server_id = ? AND user_id = ?
    AND started_at IS NOT NULL AND ended_at IS NULL`, serverId, userId).one().closed

/** Gives an active member access to the server as an existing Linux account or root. Admins reach every server as root already. */
export function grant(sql: SqlStorage, actor: Actor, serverId: number, body: unknown): GrantResult {
  if (!sql.exec('SELECT 1 FROM srv_servers WHERE id = ?', serverId).toArray().length) return { error: 'Server tidak ditemukan.', status: 404 }
  const userId = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>).user_id : undefined
  const user = typeof userId === 'number' && Number.isSafeInteger(userId)
    ? sql.exec<{ role: string; active: number }>('SELECT role, active FROM users WHERE id = ?', userId).toArray()[0]
    : undefined
  if (!user || !user.active) return { error: 'Pengguna tidak ditemukan atau tidak aktif.', status: 400 }
  if (user.role === 'admin') return { error: 'Admin sudah punya akses ke semua server.', status: 400 }
  const account = parseGrantAccount(body)
  if (!account.ok) return { error: account.error, status: 400 }
  const added = sql.exec(`INSERT INTO srv_grants (server_id, user_id, granted_by, linux_user, privileged_groups, created_at)
    VALUES (?, ?, ?, ?, NULL, ?) ON CONFLICT DO NOTHING`, serverId, userId, actor.id, account.linuxUser, new Date().toISOString()).rowsWritten
  if (!added) return { error: 'Pengguna ini sudah punya akses.', status: 409 }
  record(sql, serverId, 'grant', nameOf(sql, userId as number)!, account.linuxUser, actor)
  return { ok: true, linux_user: account.linuxUser }
}

/**
 * Changes the Linux account of an existing grant. Running and resumable sessions of that member on this server are
 * closed at once by the plugin's `afterWrite` (because `HAS_RIGHTS` checks `g.linux_user = s.linux_user`).
 */
export function changeGrant(sql: SqlStorage, actor: Actor, serverId: number, userId: number, body: unknown): ChangeGrantResult {
  const existing = sql.exec<{ linux_user: string }>('SELECT linux_user FROM srv_grants WHERE server_id = ? AND user_id = ?', serverId, userId).toArray()[0]
  if (!existing) return { error: 'Akses tidak ditemukan.', status: 404 }
  const account = parseGrantAccount(body)
  if (!account.ok) return { error: account.error, status: 400 }
  if (existing.linux_user === account.linuxUser) return { error: 'Akun Linux sama dengan yang sudah dipakai.', status: 400 }
  const closed = runningSessionsOf(sql, serverId, userId)
  sql.exec('UPDATE srv_grants SET linux_user = ?, privileged_groups = NULL WHERE server_id = ? AND user_id = ?', account.linuxUser, serverId, userId)
  record(sql, serverId, 'change', nameOf(sql, userId) ?? '?', account.linuxUser, actor)
  return { ok: true, linux_user: account.linuxUser, closed }
}

/**
 * Takes a member's access away. Their running sessions on the server are closed at once by the plugin's `afterWrite`;
 * answers how many.
 */
export function revoke(sql: SqlStorage, actor: Actor, serverId: number, userId: number): { closed: number } | null {
  const existing = sql.exec<{ linux_user: string }>('SELECT linux_user FROM srv_grants WHERE server_id = ? AND user_id = ?', serverId, userId).toArray()[0]
  if (!existing) return null
  const closed = runningSessionsOf(sql, serverId, userId)
  sql.exec('DELETE FROM srv_grants WHERE server_id = ? AND user_id = ?', serverId, userId)
  record(sql, serverId, 'revoke', nameOf(sql, userId) ?? '?', existing.linux_user, actor)
  return { closed }
}

/** Stores the privileged groups reported by the agent when a non-root session opened, if the grant still uses that account. */
export function recordPrivilegedGroups(sql: SqlStorage, sessionId: number, groups: string[]) {
  const session = sql.exec<{ server_id: number | null; user_id: number | null; linux_user: string }>(
    'SELECT server_id, user_id, linux_user FROM srv_sessions WHERE id = ?', sessionId,
  ).toArray()[0]
  if (!session || session.server_id === null || session.user_id === null || session.linux_user === 'root') return
  sql.exec('UPDATE srv_grants SET privileged_groups = ? WHERE server_id = ? AND user_id = ? AND linux_user = ?',
    groups.join(','), session.server_id, session.user_id, session.linux_user)
}

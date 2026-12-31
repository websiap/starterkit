import { clearAttemptKeys, reserveAttemptKeys, sessionHash, sessionUser, verifyPassword } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import { REAUTH_MS, SESSION_CONNECT_MS, type SessionEnd, type SessionLimits, type TerminalSession } from './contract'
import { getServer, type Viewer } from './server'

// Password confirmation and terminal sessions. Runs inside the Durable Object.
//
// A terminal opens in two steps: `createSession` checks access, the confirmation, and records a pending session
// (with clear errors for the page); the WebSocket then claims it with `startSession` within SESSION_CONNECT_MS.
// The relay reports how each session ended through `endSessions`.

/** A refusal with the HTTP status to answer; `reauth`: the page should ask for the password. */
export type Refusal = { error: string; status: number; code?: 'reauth' }

const wrongPassword: Refusal = { error: 'Kata sandi salah.', status: 400 }
const attemptKey = (userId: number) => `servers-reauth:${userId}`

/**
 * Checks the signed-in user's password again and lets this login session open terminals for REAUTH_MS. Wrong
 * passwords count against the login limits (key `servers-reauth:<userId>`), as the backup password check does.
 */
export async function confirmPassword(storage: DurableObjectStorage, pepper: string, token: string | null, password: unknown): Promise<{ until: number } | Refusal> {
  const hash = await sessionHash(token)
  const reserved = storage.transactionSync((): Refusal | { user: NonNullable<ReturnType<typeof sessionUser>> } => {
    const user = sessionUser(storage.sql, hash)
    if (!user) return { error: 'Silakan login.', status: 401 }
    const limited = reserveAttemptKeys(storage.sql, [attemptKey(user.id)])
    return limited ? { error: limited.error, status: limited.status } : { user }
  })
  if ('error' in reserved) return reserved
  const { user } = reserved
  if (typeof password !== 'string' || password.length > 128 || !user.password_hash || !(await verifyPassword(password, user.password_hash, pepper)).ok) return wrongPassword
  return storage.transactionSync(() => {
    const current = sessionUser(storage.sql, hash)
    if (!current || current.id !== user.id || current.password_hash !== user.password_hash) return wrongPassword
    clearAttemptKeys(storage.sql, [attemptKey(user.id)])
    const until = Date.now() + REAUTH_MS
    storage.sql.exec(`INSERT INTO srv_reauth (session_hash, until) VALUES (?, ?)
      ON CONFLICT(session_hash) DO UPDATE SET until = excluded.until`, hash, until)
    return { until }
  })
}

export function reauthUntil(sql: SqlStorage, hash: string | null): number | null {
  if (!hash) return null
  const until = sql.exec<{ until: number }>('SELECT until FROM srv_reauth WHERE session_hash = ?', hash).toArray()[0]?.until
  return until && until > Date.now() ? until : null
}

export async function reauthStatus(storage: DurableObjectStorage, token: string | null): Promise<{ until: number | null }> {
  return { until: reauthUntil(storage.sql, await sessionHash(token)) }
}

type SessionRow = TerminalSession

const SESSION_COLUMNS = 'id, server_id, server_name, user_id, user_name, linux_user, started_at, ended_at, end_reason'

/**
 * Records a pending session on a server the viewer may reach, after a recent password confirmation. Pending
 * sessions never claimed are dropped here: nothing ran in them. The Linux account is decided here inside Db.
 */
export async function createSession(storage: DurableObjectStorage, token: string | null, viewer: Viewer, serverId: number): Promise<{ id: number; linux_user: string } | Refusal> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const server = getServer(sql, viewer, serverId)
    if (!server) return { error: 'Server tidak ditemukan.', status: 404 }
    if (!reauthUntil(sql, hash)) return { error: 'Konfirmasi kata sandi dulu.', status: 403, code: 'reauth' }
    const user = sessionUser(sql, hash)
    if (!user || user.id !== viewer.id) return { error: 'Silakan login.', status: 401 }
    const now = Date.now()
    sql.exec('DELETE FROM srv_sessions WHERE started_at IS NULL AND created_at <= ?', now - SESSION_CONNECT_MS)
    const { id } = sql.exec<{ id: number }>(`INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`, serverId, server.name, viewer.id, user.display_name || user.username, server.linux_user, now).one()
    return { id, linux_user: server.linux_user }
  })
}

/**
 * The WebSocket claims its pending session: same user, server, and Linux account as granted right now, not claimed
 * before, not too old, and the confirmation still holds. Returns the limits and account from Db, or null.
 */
export async function startSession(storage: DurableObjectStorage, token: string | null, viewer: Viewer, serverId: number, sessionId: number): Promise<SessionLimits | null> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const server = getServer(sql, viewer, serverId)
    if (!hash || !reauthUntil(sql, hash) || !server) return null
    const claimed = sql.exec(`UPDATE srv_sessions SET started_at = ?, login_hash = ? WHERE id = ? AND server_id = ? AND user_id = ?
      AND linux_user = ? AND started_at IS NULL AND created_at > ?`,
    new Date().toISOString(), hash, sessionId, serverId, viewer.id, server.linux_user, Date.now() - SESSION_CONNECT_MS).rowsWritten
    if (!claimed) return null
    return { idleMs: getSetting(sql, 'servers.idleMinutes') * 60_000, maxMs: getSetting(sql, 'servers.maxHours') * 3_600_000, login: hash, linuxUser: server.linux_user }
  })
}

/** The login session (its hash) whose terminals on this server the viewer may come back to, or null without access. */
export async function resumeLogin(storage: DurableObjectStorage, token: string | null, viewer: Viewer, serverId: number): Promise<{ login: string } | null> {
  const hash = await sessionHash(token)
  if (!hash || sessionUser(storage.sql, hash)?.id !== viewer.id || !getServer(storage.sql, viewer, serverId)) return null
  return { login: hash }
}

/**
 * A page that lost its connection comes back to its running session: same user, and still access to the server. No new
 * password confirmation; instead the relay accepts only the login session (`login`) that opened it.
 */
export async function resumeSession(storage: DurableObjectStorage, token: string | null, viewer: Viewer, serverId: number, sessionId: number): Promise<{ login: string } | null> {
  const allowed = await resumeLogin(storage, token, viewer, serverId)
  if (!allowed) return null
  const server = getServer(storage.sql, viewer, serverId)
  if (!server) return null
  const running = storage.sql.exec(`SELECT 1 FROM srv_sessions WHERE id = ? AND server_id = ? AND user_id = ?
    AND linux_user = ? AND started_at IS NOT NULL AND ended_at IS NULL`, sessionId, serverId, viewer.id, server.linux_user).toArray().length > 0
  return running ? allowed : null
}

/**
 * Whether the session `s` may still run: the login session that opened it holds (signing out, a new password, a new
 * role, and a disabled or deleted account end it), and its user may still reach the server with the same Linux account.
 * Takes the time (epoch ms).
 */
const HAS_RIGHTS = `EXISTS (SELECT 1 FROM auth_sessions a JOIN users u ON u.id = a.user_id
  WHERE a.token_hash = s.login_hash AND a.expires_at > ? AND u.id = s.user_id AND u.active = 1 AND s.server_id IS NOT NULL
    AND (u.role = 'admin' OR EXISTS (SELECT 1 FROM srv_grants g WHERE g.server_id = s.server_id AND g.user_id = u.id AND g.linux_user = s.linux_user)))`

/**
 * Running sessions that lost their rights, by server. Asked after every write to the database, so it must read only the
 * running ones: an open session is never purged, which lets it use the index srv_sessions_purge.
 */
export function revokedSessions(sql: SqlStorage): Map<number, number[]> {
  const rows = sql.exec<{ id: number; server_id: number }>(`SELECT s.id, s.server_id FROM srv_sessions s
    WHERE s.recording_purged = 0 AND s.ended_at IS NULL AND s.started_at IS NOT NULL AND s.server_id IS NOT NULL AND NOT ${HAS_RIGHTS}`, Date.now()).toArray()
  const byServer = new Map<number, number[]>()
  for (const { id, server_id } of rows) byServer.set(server_id, [...byServer.get(server_id) ?? [], id])
  return byServer
}

/** Which of the sessions a relay holds may no longer run: they lost their rights, or were already recorded as ended. */
export function withoutRights(sql: SqlStorage, ids: number[]): number[] {
  return sql.exec<{ id: number }>(`SELECT value AS id FROM json_each(?) WHERE NOT EXISTS (
    SELECT 1 FROM srv_sessions s WHERE s.id = value AND s.ended_at IS NULL AND ${HAS_RIGHTS})`, JSON.stringify(ids), Date.now()).toArray().map(row => row.id)
}

/** Ends running sessions; one already ended keeps its first reason. */
export function endSessions(sql: SqlStorage, ids: number[], reason: SessionEnd) {
  const now = new Date().toISOString()
  for (const id of ids) {
    sql.exec('UPDATE srv_sessions SET ended_at = ?, end_reason = ? WHERE id = ? AND started_at IS NOT NULL AND ended_at IS NULL', now, reason, id)
  }
}

/** A server's agent connected again: shells of its earlier connection are gone, except the `kept` ones. */
export function endServerSessions(sql: SqlStorage, serverId: number, reason: SessionEnd, kept: number[]) {
  sql.exec(`UPDATE srv_sessions SET ended_at = ?, end_reason = ? WHERE server_id = ? AND started_at IS NOT NULL AND ended_at IS NULL
    AND id NOT IN (SELECT value FROM json_each(?))`, new Date().toISOString(), reason, serverId, JSON.stringify(kept))
}

/** Running sessions on a server: everyone's for an admin, the viewer's own for a member. */
export function openSessions(sql: SqlStorage, viewer: Viewer, serverId: number): SessionRow[] {
  return sql.exec<SessionRow>(`SELECT ${SESSION_COLUMNS} FROM srv_sessions WHERE server_id = ? AND started_at IS NOT NULL AND ended_at IS NULL
    AND (? = 'admin' OR user_id = ?) ORDER BY started_at`, serverId, viewer.role, viewer.id).toArray()
}

/** Whether `sessionId` is a running session of `serverId` (for an admin's force close). */
export function isOpenSession(sql: SqlStorage, serverId: number, sessionId: number): boolean {
  return sql.exec('SELECT 1 FROM srv_sessions WHERE id = ? AND server_id = ? AND started_at IS NOT NULL AND ended_at IS NULL', sessionId, serverId).toArray().length > 0
}

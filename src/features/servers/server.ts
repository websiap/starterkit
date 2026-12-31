import type { AgentHello, Server } from './contract'
import { endServerSessions } from './sessions'
import { markUpdateIfMatched } from './updates'

// Servers, enrollment, and agent status. Runs inside the Durable Object. Tokens and secrets arrive already hashed.

/** Who is asking: admins reach every server, members only the ones granted to them. */
export type Viewer = { id: number; role: 'admin' | 'member' }

type ServerRow = {
  id: number
  name: string
  secret_hash: string | null
  online: number
  last_seen: string | null
  hostname: string | null
  os: string | null
  arch: string | null
  agent_version: string | null
  created_at: string
  linux_user?: string
}

const COLUMNS = 'id, name, secret_hash, online, last_seen, hostname, os, arch, agent_version, created_at'
const ALIASED_COLUMNS = 's.id, s.name, s.secret_hash, s.online, s.last_seen, s.hostname, s.os, s.arch, s.agent_version, s.created_at'

const toServer = ({ secret_hash, online, linux_user, ...row }: ServerRow): Server => ({
  ...row, enrolled: secret_hash !== null, online: online === 1, linux_user: linux_user ?? 'root',
})

const now = () => new Date().toISOString()

export function listServers(sql: SqlStorage, viewer: Viewer): Server[] {
  const rows = viewer.role === 'admin'
    ? sql.exec<ServerRow>(`SELECT ${COLUMNS}, 'root' AS linux_user FROM srv_servers ORDER BY name COLLATE NOCASE, id`).toArray()
    : sql.exec<ServerRow>(`SELECT ${ALIASED_COLUMNS}, g.linux_user FROM srv_servers s
        JOIN srv_grants g ON g.server_id = s.id AND g.user_id = ?
        ORDER BY s.name COLLATE NOCASE, s.id`, viewer.id).toArray()
  return rows.map(toServer)
}

/** A server the viewer may reach, or null (missing and not granted look the same). */
export function getServer(sql: SqlStorage, viewer: Viewer, id: number): Server | null {
  const row = viewer.role === 'admin'
    ? sql.exec<ServerRow>(`SELECT ${COLUMNS}, 'root' AS linux_user FROM srv_servers WHERE id = ?`, id).toArray()[0]
    : sql.exec<ServerRow>(`SELECT ${ALIASED_COLUMNS}, g.linux_user FROM srv_servers s
        JOIN srv_grants g ON g.server_id = s.id AND g.user_id = ? WHERE s.id = ?`, viewer.id, id).toArray()[0]
  return row ? toServer(row) : null
}

const byId = (sql: SqlStorage, id: number) => {
  const row = sql.exec<ServerRow>(`SELECT ${COLUMNS} FROM srv_servers WHERE id = ?`, id).toArray()[0]
  return row ? toServer(row) : null
}

/** Stores the server's one enrollment token (replacing an older one) and drops expired tokens of any server. */
function putToken(sql: SqlStorage, serverId: number, tokenHash: string, expiresAt: number) {
  sql.exec('DELETE FROM srv_enroll_tokens WHERE server_id = ? OR expires_at <= ?', serverId, Date.now())
  sql.exec('INSERT INTO srv_enroll_tokens (token_hash, server_id, expires_at) VALUES (?, ?, ?)', tokenHash, serverId, expiresAt)
}

export function createServer(sql: SqlStorage, name: string, tokenHash: string, expiresAt: number): Server {
  const { id } = sql.exec<{ id: number }>('INSERT INTO srv_servers (name, created_at) VALUES (?, ?) RETURNING id', name, now()).one()
  putToken(sql, id, tokenHash, expiresAt)
  return byId(sql, id)!
}

export function renameServer(sql: SqlStorage, id: number, name: string): Server | null {
  sql.exec('UPDATE srv_servers SET name = ? WHERE id = ?', name, id)
  return byId(sql, id)
}

export function deleteServer(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM srv_servers WHERE id = ?', id).rowsWritten > 0
}

/** A new enrollment token for an existing server (to install the agent again); false when the server is gone. */
export function newEnrollToken(sql: SqlStorage, id: number, tokenHash: string, expiresAt: number): Server | null {
  const server = byId(sql, id)
  if (server) putToken(sql, id, tokenHash, expiresAt)
  return server
}

/**
 * Trades a valid token for the agent's secret: the token is used up, and the secret replaces any earlier one (the
 * old agent can no longer connect). Returns the server id, or null for an unknown, expired, or used token.
 */
export function enroll(sql: SqlStorage, tokenHash: string, secretHash: string): number | null {
  const token = sql.exec<{ server_id: number; expires_at: number }>('SELECT server_id, expires_at FROM srv_enroll_tokens WHERE token_hash = ?', tokenHash).toArray()[0]
  if (!token) return null
  sql.exec('DELETE FROM srv_enroll_tokens WHERE token_hash = ?', tokenHash)
  if (token.expires_at <= Date.now()) return null
  sql.exec('UPDATE srv_servers SET secret_hash = ?, online = 0 WHERE id = ?', secretHash, token.server_id)
  return token.server_id
}

/** Whether `secretHash` is the server's current agent secret. */
export function agentAllowed(sql: SqlStorage, id: number, secretHash: string): boolean {
  return sql.exec('SELECT 1 FROM srv_servers WHERE id = ? AND secret_hash = ?', id, secretHash).toArray().length > 0
}

/**
 * The relay reports the agent: online with what it said in its hello, or offline. Written on changes only, not pings.
 * A hello starts a new connection: sessions still open from an earlier one lost their shells, except the `kept` ones.
 */
export function agentSeen(sql: SqlStorage, id: number, hello: AgentHello | null, kept: number[] = []) {
  if (hello) {
    endServerSessions(sql, id, 'agent_lost', kept)
    markUpdateIfMatched(sql, id, hello.version)
    sql.exec('UPDATE srv_servers SET online = 1, last_seen = ?, hostname = ?, os = ?, arch = ?, agent_version = ? WHERE id = ?',
      now(), hello.hostname, hello.os, hello.arch, hello.version, id)
  } else {
    sql.exec('UPDATE srv_servers SET online = 0, last_seen = ? WHERE id = ?', now(), id)
  }
}

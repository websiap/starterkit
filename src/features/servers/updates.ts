import { AGENT_UPDATE_LOCK_MS, type AgentUpdate, type AgentUpdateStatus } from './contract'

// Per-server agent update log and concurrency lock. Runs inside the Durable Object.

const nameOf = (sql: SqlStorage, userId: number) =>
  sql.exec<{ name: string }>("SELECT coalesce(nullif(display_name, ''), username) AS name FROM users WHERE id = ?", userId).toArray()[0]?.name ?? '?'

const COLUMNS = 'id, server_id, server_name, actor_name, from_version, to_version, status, error, started_at, finished_at'

export function listUpdates(sql: SqlStorage, serverId: number, limit = 10): AgentUpdate[] {
  return sql.exec<AgentUpdate>(`SELECT ${COLUMNS} FROM srv_agent_updates WHERE server_id = ? ORDER BY id DESC LIMIT ?`, serverId, limit).toArray()
}

export type StartUpdateResult = { ok: true; update: AgentUpdate } | { error: string; status: 404 | 409 }

/**
 * Reserves the server's single update slot atomically so two clicks or two admins cannot start two updates at once.
 * An unfinished update older than AGENT_UPDATE_LOCK_MS does not block a retry forever.
 */
export function requestUpdate(sql: SqlStorage, actorId: number, serverId: number, fromVersion: string, toVersion: string): StartUpdateResult {
  const server = sql.exec<{ name: string }>('SELECT name FROM srv_servers WHERE id = ?', serverId).toArray()[0]
  if (!server) return { error: 'Server tidak ditemukan.', status: 404 }
  const cutoff = new Date(Date.now() - AGENT_UPDATE_LOCK_MS).toISOString()
  const active = sql.exec<{ id: number }>(
    `SELECT id FROM srv_agent_updates WHERE server_id = ? AND status IN ('requested', 'restarting') AND started_at > ? LIMIT 1`,
    serverId, cutoff,
  ).toArray()[0]
  if (active) return { error: 'Pembaruan agent sedang berjalan di server ini. Tunggu hingga selesai.', status: 409 }
  const now = new Date().toISOString()
  const update = sql.exec<AgentUpdate>(
    `INSERT INTO srv_agent_updates (server_id, server_name, actor_name, from_version, to_version, status, error, started_at, finished_at)
     VALUES (?, ?, ?, ?, ?, 'requested', NULL, ?, NULL) RETURNING ${COLUMNS}`,
    serverId, server.name, nameOf(sql, actorId), fromVersion, toVersion, now,
  ).one()
  return { ok: true, update }
}

/** Updates the latest open update row for a server (from the relay on FRAME.update or hello). */
export function reportUpdate(
  sql: SqlStorage,
  serverId: number,
  status: AgentUpdateStatus,
  error: string | null = null,
  toVersion?: string,
  expectedId?: number,
) {
  let row = expectedId
    ? sql.exec<{ id: number }>(`SELECT id FROM srv_agent_updates WHERE id = ? AND server_id = ? AND status IN ('requested', 'restarting')`, expectedId, serverId).toArray()[0]
    : sql.exec<{ id: number }>(`SELECT id FROM srv_agent_updates WHERE server_id = ? AND status IN ('requested', 'restarting') ORDER BY id DESC LIMIT 1`, serverId).toArray()[0]
  // A hello can mark the newest update succeeded before the agent settles; if it then crashes and rolls back,
  // allow its failed report to correct that same newest succeeded row (and nothing else).
  if (!row && status === 'failed' && toVersion && !expectedId) {
    const latest = sql.exec<{ id: number; status: string; to_version: string }>(
      `SELECT id, status, to_version FROM srv_agent_updates WHERE server_id = ? ORDER BY id DESC LIMIT 1`, serverId,
    ).toArray()[0]
    if (latest && latest.status === 'succeeded' && latest.to_version === toVersion) {
      row = { id: latest.id }
    }
  }
  if (!row) return
  const finished = status === 'succeeded' || status === 'failed' ? new Date().toISOString() : null
  const trimmedError = error ? error.slice(0, 300) : null
  if (toVersion) {
    sql.exec(`UPDATE srv_agent_updates SET status = ?, error = ?, to_version = ?, finished_at = ? WHERE id = ?`,
      status, trimmedError, toVersion, finished, row.id)
  } else {
    sql.exec(`UPDATE srv_agent_updates SET status = ?, error = ?, finished_at = ? WHERE id = ?`,
      status, trimmedError, finished, row.id)
  }
}

/** Marks an active update succeeded if the server's newly connected agent reports the expected target version. */
export function markUpdateIfMatched(sql: SqlStorage, serverId: number, version: string) {
  const row = sql.exec<{ id: number; to_version: string }>(
    `SELECT id, to_version FROM srv_agent_updates WHERE server_id = ? AND status IN ('requested', 'restarting') ORDER BY id DESC LIMIT 1`,
    serverId,
  ).toArray()[0]
  if (row && row.to_version === version) {
    sql.exec(`UPDATE srv_agent_updates SET status = 'succeeded', finished_at = ? WHERE id = ?`, new Date().toISOString(), row.id)
  }
}

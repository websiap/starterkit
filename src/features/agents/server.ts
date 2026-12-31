// SQL and rules for the agents spike plugin. Runs only inside the Db Durable Object.
// No Hono, no Response, no await between a check and its write.

export type HubKeyRow = {
  private_key_pkcs8: string
  public_key_ssh: string
  created_at: string
}

export type AgentSystemRow = {
  id: number
  token_hash: string
  name: string
  fingerprint: string | null
  hostname: string | null
  port: string | null
  agent_version: string | null
  last_seen_at: string | null
  created_at: string
}

export function getHubKey(sql: SqlStorage): { privateKeyPkcs8: string; publicKeySsh: string } | null {
  const row = sql.exec<HubKeyRow>(
    'SELECT private_key_pkcs8, public_key_ssh, created_at FROM agents_hub_keys WHERE id = 1',
  ).toArray()[0]
  if (!row) return null
  return { privateKeyPkcs8: row.private_key_pkcs8, publicKeySsh: row.public_key_ssh }
}

export function saveHubKeyIfMissing(
  sql: SqlStorage,
  privateKeyPkcs8: string,
  publicKeySsh: string,
): { privateKeyPkcs8: string; publicKeySsh: string } {
  sql.exec(
    'INSERT OR IGNORE INTO agents_hub_keys (id, private_key_pkcs8, public_key_ssh, created_at) VALUES (1, ?, ?, ?)',
    privateKeyPkcs8,
    publicKeySsh,
    new Date().toISOString(),
  )
  const stored = getHubKey(sql)
  if (!stored) throw new Error('Failed to store hub Ed25519 key')
  return stored
}

export function registerToken(sql: SqlStorage, tokenHash: string, name: string): AgentSystemRow {
  const trimmedName = name.trim().slice(0, 100)
  if (!trimmedName) throw new Error('Nama server wajib diisi.')
  const now = new Date().toISOString()
  sql.exec(
    `INSERT INTO agents_systems (token_hash, name, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(token_hash) DO UPDATE SET name = excluded.name`,
    tokenHash,
    trimmedName,
    now,
  )
  const row = findSystemByTokenHash(sql, tokenHash)
  if (!row) throw new Error('Gagal menyimpan sistem agent.')
  return row
}

export function findSystemByTokenHash(sql: SqlStorage, tokenHash: string): AgentSystemRow | null {
  return sql.exec<AgentSystemRow>(
    `SELECT id, token_hash, name, fingerprint, hostname, port, agent_version, last_seen_at, created_at
     FROM agents_systems WHERE token_hash = ?`,
    tokenHash,
  ).toArray()[0] ?? null
}

export function listSystems(sql: SqlStorage): AgentSystemRow[] {
  return sql.exec<AgentSystemRow>(
    `SELECT id, token_hash, name, fingerprint, hostname, port, agent_version, last_seen_at, created_at
     FROM agents_systems ORDER BY id DESC`,
  ).toArray()
}

export function recordFingerprint(
  sql: SqlStorage,
  tokenHash: string,
  info: { fingerprint: string; hostname?: string; port?: string; name?: string; agentVersion: string },
): { ok: true } | { ok: false; error: 'not_found' | 'fingerprint_mismatch' } {
  const row = findSystemByTokenHash(sql, tokenHash)
  if (!row) return { ok: false, error: 'not_found' }
  if (row.fingerprint && row.fingerprint !== info.fingerprint) {
    return { ok: false, error: 'fingerprint_mismatch' }
  }
  const now = new Date().toISOString()
  sql.exec(
    `UPDATE agents_systems
     SET fingerprint = ?, hostname = COALESCE(?, hostname), port = COALESCE(?, port),
         agent_version = ?, last_seen_at = ?
     WHERE token_hash = ?`,
    info.fingerprint,
    info.hostname ?? null,
    info.port ?? null,
    info.agentVersion,
    now,
    tokenHash,
  )
  return { ok: true }
}

export function deleteSystem(sql: SqlStorage, id: number): AgentSystemRow | null {
  const row = sql.exec<AgentSystemRow>(
    `SELECT id, token_hash, name, fingerprint, hostname, port, agent_version, last_seen_at, created_at
     FROM agents_systems WHERE id = ?`,
    id,
  ).toArray()[0] ?? null
  if (!row) return null
  sql.exec('DELETE FROM agents_systems WHERE id = ?', id)
  return row
}

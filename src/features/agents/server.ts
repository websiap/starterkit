// SQL and rules for the agents plugin. Runs only inside the Db Durable Object.
// No Hono, no Response, no await between a check and the write that depends on it.

import { decryptSecret, encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { HUB_KEY_AAD, HUB_KEY_MISSING_ERROR, MAX_SYSTEMS } from './contract'
import { bytesToBase64, generateHubEd25519Keypair, importEd25519PrivateKey, signEd25519WithKey } from './crypto'

export type SystemStatus = 'pending' | 'up' | 'down'

type HubKeyRow = {
  private_key_encrypted: string
  public_key_ssh: string
  created_at: string
}

export type AgentSystemRow = {
  id: number
  name: string
  token_hash: string
  fingerprint: string | null
  hostname: string | null
  os_name: string | null
  arch: string | null
  cores: number | null
  threads: number | null
  memory_total: number | null
  agent_version: string | null
  status: SystemStatus
  last_seen_at: string | null
  down_since: string | null
  created_at: string
}

export type HandshakeInfo = {
  fingerprint: string
  hostname?: string
  agentVersion: string
}

export type SystemFacts = {
  hostname?: string
  osName?: string
  arch?: string
  cores?: number
  threads?: number
  memoryTotal?: number | string | null
  agentVersion?: string
}

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const SYSTEM_COLUMNS = `id, name, token_hash, fingerprint, hostname, os_name, arch, cores, threads, memory_total, agent_version, status, last_seen_at, down_since, created_at`

// Cache the imported non-extractable Ed25519 signing key per SqlStorage so fresh test DBs never leak
// and a changed SETTINGS_KEY or restored row immediately invalidates the cache.
const signingKeyCache = new WeakMap<SqlStorage, { keyHex: string; encrypted: string; key: CryptoKey }>()

function readHubKeyRow(sql: SqlStorage): HubKeyRow | null {
  return sql.exec<HubKeyRow>(
    'SELECT private_key_encrypted, public_key_ssh, created_at FROM agents_hub_keys WHERE id = 1',
  ).toArray()[0] ?? null
}

function parseSafeInt(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const n = Number(value)
    return Number.isSafeInteger(n) ? n : null
  }
  return null
}

function cleanText(value: string | undefined, max: number): string | null {
  if (!value) return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

export function getPublicKey(sql: SqlStorage): string | null {
  return readHubKeyRow(sql)?.public_key_ssh ?? null
}

export async function ensureHubKey(
  storage: Storage,
  env: { SETTINGS_KEY?: unknown },
): Promise<{ ok: true; publicKeySsh: string } | { ok: false; error: string }> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) {
    return { ok: false, error: HUB_KEY_MISSING_ERROR }
  }
  const existing = readHubKeyRow(storage.sql)
  if (existing) return { ok: true, publicKeySsh: existing.public_key_ssh }

  const generated = await generateHubEd25519Keypair()
  const encrypted = await encryptSecret(env.SETTINGS_KEY, HUB_KEY_AAD, generated.privateKeyPkcs8)
  const now = new Date().toISOString()

  storage.sql.exec(
    'INSERT OR IGNORE INTO agents_hub_keys (id, private_key_encrypted, public_key_ssh, created_at) VALUES (1, ?, ?, ?)',
    encrypted,
    generated.publicKeySsh,
    now,
  )
  const stored = readHubKeyRow(storage.sql)
  if (!stored) throw new Error('Failed to store encrypted hub Ed25519 key')
  return { ok: true, publicKeySsh: stored.public_key_ssh }
}

export async function signToken(
  sql: SqlStorage,
  env: { SETTINGS_KEY?: unknown },
  token: string,
): Promise<{ ok: true; signature: string } | { ok: false; error: 'no_key' | 'key_missing' | 'decrypt_failed' }> {
  const row = readHubKeyRow(sql)
  if (!row) return { ok: false, error: 'no_key' }
  if (!settingsKeyUsable(env.SETTINGS_KEY)) return { ok: false, error: 'key_missing' }

  const cached = signingKeyCache.get(sql)
  let key: CryptoKey
  if (cached && cached.keyHex === env.SETTINGS_KEY && cached.encrypted === row.private_key_encrypted) {
    key = cached.key
  } else {
    try {
      const pkcs8 = await decryptSecret(env.SETTINGS_KEY, HUB_KEY_AAD, row.private_key_encrypted)
      key = await importEd25519PrivateKey(pkcs8)
      signingKeyCache.set(sql, { keyHex: env.SETTINGS_KEY, encrypted: row.private_key_encrypted, key })
    } catch {
      signingKeyCache.delete(sql)
      return { ok: false, error: 'decrypt_failed' }
    }
  }

  const signature = await signEd25519WithKey(key, token)
  return { ok: true, signature: bytesToBase64(signature) }
}

export async function createSystem(
  storage: Storage,
  env: { SETTINGS_KEY?: unknown },
  name: string,
  tokenHash: string,
): Promise<
  | { ok: true; system: AgentSystemRow; publicKeySsh: string }
  | { ok: false; error: string; status: 400 | 409 | 503 }
> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) {
    return { ok: false, error: HUB_KEY_MISSING_ERROR, status: 503 }
  }
  const trimmedName = name.trim()
  if (!trimmedName) {
    return { ok: false, error: 'Nama server wajib diisi.', status: 400 }
  }
  if (trimmedName.length > 100) {
    return { ok: false, error: 'Nama server maksimal 100 karakter.', status: 400 }
  }
  if (!tokenHash) {
    return { ok: false, error: 'Token tidak valid.', status: 400 }
  }

  // Generate and encrypt outside the synchronous check-and-write transaction.
  let pendingKey: { encrypted: string; publicKeySsh: string } | null = null
  if (!readHubKeyRow(storage.sql)) {
    const generated = await generateHubEd25519Keypair()
    const encrypted = await encryptSecret(env.SETTINGS_KEY, HUB_KEY_AAD, generated.privateKeyPkcs8)
    pendingKey = { encrypted, publicKeySsh: generated.publicKeySsh }
  }

  return storage.transactionSync(() => {
    const sql = storage.sql
    const dupName = sql.exec<{ id: number }>(
      'SELECT id FROM agents_systems WHERE name = ? COLLATE NOCASE',
      trimmedName,
    ).toArray()[0]
    if (dupName) {
      return { ok: false as const, error: 'Nama server sudah dipakai.', status: 409 as const }
    }
    const count = sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM agents_systems').toArray()[0]?.count ?? 0
    if (count >= MAX_SYSTEMS) {
      return { ok: false as const, error: 'Batas 100 server sudah tercapai.', status: 409 as const }
    }
    const dupToken = sql.exec<{ id: number }>(
      'SELECT id FROM agents_systems WHERE token_hash = ?',
      tokenHash,
    ).toArray()[0]
    if (dupToken) {
      return { ok: false as const, error: 'Token sudah dipakai.', status: 409 as const }
    }

    const now = new Date().toISOString()
    if (pendingKey) {
      sql.exec(
        'INSERT OR IGNORE INTO agents_hub_keys (id, private_key_encrypted, public_key_ssh, created_at) VALUES (1, ?, ?, ?)',
        pendingKey.encrypted,
        pendingKey.publicKeySsh,
        now,
      )
    }
    const hubKey = readHubKeyRow(sql)
    if (!hubKey) {
      return { ok: false as const, error: HUB_KEY_MISSING_ERROR, status: 503 as const }
    }

    sql.exec(
      `INSERT INTO agents_systems (name, token_hash, status, created_at) VALUES (?, ?, 'pending', ?)`,
      trimmedName,
      tokenHash,
      now,
    )
    const system = findSystemByTokenHash(sql, tokenHash)
    if (!system) throw new Error('Gagal menyimpan server.')
    return { ok: true as const, system, publicKeySsh: hubKey.public_key_ssh }
  })
}

export function findSystemByTokenHash(sql: SqlStorage, tokenHash: string): AgentSystemRow | null {
  return sql.exec<AgentSystemRow>(
    `SELECT ${SYSTEM_COLUMNS} FROM agents_systems WHERE token_hash = ?`,
    tokenHash,
  ).toArray()[0] ?? null
}

export function findSystemById(sql: SqlStorage, id: number): AgentSystemRow | null {
  return sql.exec<AgentSystemRow>(
    `SELECT ${SYSTEM_COLUMNS} FROM agents_systems WHERE id = ?`,
    id,
  ).toArray()[0] ?? null
}

export function listSystems(sql: SqlStorage): AgentSystemRow[] {
  return sql.exec<AgentSystemRow>(
    `SELECT ${SYSTEM_COLUMNS} FROM agents_systems ORDER BY name COLLATE NOCASE ASC`,
  ).toArray()
}

export function recordHandshake(
  sql: SqlStorage,
  tokenHash: string,
  info: HandshakeInfo,
): { ok: true; systemId: number; name: string } | { ok: false; error: 'not_found' | 'fingerprint_mismatch' } {
  const row = findSystemByTokenHash(sql, tokenHash)
  if (!row) return { ok: false, error: 'not_found' }
  if (row.fingerprint && row.fingerprint !== info.fingerprint) {
    return { ok: false, error: 'fingerprint_mismatch' }
  }
  const now = new Date().toISOString()
  sql.exec(
    `UPDATE agents_systems
     SET fingerprint = ?, hostname = COALESCE(?, hostname), agent_version = ?,
         status = 'up', last_seen_at = ?, down_since = NULL
     WHERE id = ?`,
    info.fingerprint,
    cleanText(info.hostname, 100),
    info.agentVersion.slice(0, 32),
    now,
    row.id,
  )
  return { ok: true, systemId: row.id, name: row.name }
}

export function updateSystemFacts(
  sql: SqlStorage,
  systemId: number,
  facts: SystemFacts,
): { ok: true; updated: boolean } | { ok: false; error: 'not_found' } {
  const row = findSystemById(sql, systemId)
  if (!row) return { ok: false, error: 'not_found' }

  const hostname = cleanText(facts.hostname, 100) ?? row.hostname
  const osName = cleanText(facts.osName, 100) ?? row.os_name
  const arch = cleanText(facts.arch, 32) ?? row.arch
  const cores = parseSafeInt(facts.cores) ?? row.cores
  const threads = parseSafeInt(facts.threads) ?? row.threads
  const memoryTotal = parseSafeInt(facts.memoryTotal) ?? row.memory_total
  const agentVersion = cleanText(facts.agentVersion, 32) ?? row.agent_version

  if (
    hostname === row.hostname
    && osName === row.os_name
    && arch === row.arch
    && cores === row.cores
    && threads === row.threads
    && memoryTotal === row.memory_total
    && agentVersion === row.agent_version
  ) {
    return { ok: true, updated: false }
  }

  sql.exec(
    `UPDATE agents_systems
     SET hostname = ?, os_name = ?, arch = ?, cores = ?, threads = ?, memory_total = ?, agent_version = ?
     WHERE id = ?`,
    hostname,
    osName,
    arch,
    cores,
    threads,
    memoryTotal,
    agentVersion,
    systemId,
  )
  return { ok: true, updated: true }
}

export function resetFingerprint(
  sql: SqlStorage,
  id: number,
): { ok: true } | { ok: false; error: 'not_found' } {
  const row = findSystemById(sql, id)
  if (!row) return { ok: false, error: 'not_found' }
  sql.exec('UPDATE agents_systems SET fingerprint = NULL WHERE id = ?', id)
  return { ok: true }
}

export function deleteSystem(sql: SqlStorage, id: number): AgentSystemRow | null {
  const row = findSystemById(sql, id)
  if (!row) return null
  sql.exec('DELETE FROM agents_systems WHERE id = ?', id)
  return row
}

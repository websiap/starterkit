// SQL and rules for the agents plugin. Runs only inside the Db Durable Object.
// No Hono, no Response, no await between a check and the write that depends on it.

import { decryptSecret, encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import type { AlertEvent } from '@/features/alerts/telegram'
import {
  bucketStart,
  HISTORY_RANGES,
  HUB_KEY_AAD,
  MAX_SYSTEMS,
  parseSystemName,
  SERVER_ERRORS,
  type HistoryFlushRow,
  type HistoryPoint,
  type HistoryRange,
  type ServerView,
  type SystemStatus,
} from './contract'
import { bytesToBase64, generateHubEd25519Keypair, importEd25519PrivateKey, signEd25519WithKey } from './crypto'

export type { SystemStatus }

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

export function toServerView(row: AgentSystemRow): ServerView {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    hostname: row.hostname,
    os_name: row.os_name,
    arch: row.arch,
    cores: row.cores,
    threads: row.threads,
    memory_total: row.memory_total,
    agent_version: row.agent_version,
    has_fingerprint: row.fingerprint !== null,
    last_seen_at: row.last_seen_at,
    down_since: row.down_since,
    created_at: row.created_at,
    live: null,
  }
}

export async function ensureHubKey(
  storage: Storage,
  env: { SETTINGS_KEY?: unknown },
): Promise<{ ok: true; publicKeySsh: string } | { ok: false; error: string }> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) {
    return { ok: false, error: SERVER_ERRORS.keyMissing }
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
    return { ok: false, error: SERVER_ERRORS.keyMissing, status: 503 }
  }
  const parsed = parseSystemName(name)
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, status: 400 }
  }
  const trimmedName = parsed.name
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
      return { ok: false as const, error: SERVER_ERRORS.nameTaken, status: 409 as const }
    }
    const count = sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM agents_systems').toArray()[0]?.count ?? 0
    if (count >= MAX_SYSTEMS) {
      return { ok: false as const, error: SERVER_ERRORS.limitReached, status: 409 as const }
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
      return { ok: false as const, error: SERVER_ERRORS.keyMissing, status: 503 as const }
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

export function listUpSystems(sql: SqlStorage): Array<{ id: number; last_seen_at: string | null }> {
  return sql.exec<{ id: number; last_seen_at: string | null }>(
    `SELECT id, last_seen_at FROM agents_systems WHERE status = 'up'`,
  ).toArray()
}

export function listSystems(sql: SqlStorage): AgentSystemRow[] {
  return sql.exec<AgentSystemRow>(
    `SELECT ${SYSTEM_COLUMNS} FROM agents_systems ORDER BY name COLLATE NOCASE ASC`,
  ).toArray()
}

export type AlertStateKind = 'down' | 'cpu' | 'mem' | 'disk'

function readAlertState(sql: SqlStorage, systemId: number, kind: AlertStateKind): { active: number; since: string | null } {
  return sql.exec<{ active: number; since: string | null }>(
    'SELECT active, since FROM agents_alert_state WHERE system_id = ? AND kind = ?',
    systemId,
    kind,
  ).toArray()[0] ?? { active: 0, since: null }
}

function setAlertState(sql: SqlStorage, systemId: number, kind: AlertStateKind, active: 0 | 1, since: string | null): void {
  sql.exec(
    `INSERT INTO agents_alert_state (system_id, kind, active, since)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(system_id, kind) DO UPDATE SET active = excluded.active, since = excluded.since`,
    systemId,
    kind,
    active,
    since,
  )
}

function readThreshold(sql: SqlStorage, key: string): number {
  const row = sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', key).toArray()[0]
  if (!row) return 0
  try {
    const parsed: unknown = JSON.parse(row.value)
    return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 0
  } catch {
    return 0
  }
}

function clearDownAlertState(sql: SqlStorage, systemId: number, name: string, nowIso: string): AlertEvent | null {
  const state = readAlertState(sql, systemId, 'down')
  if (state.active !== 1) return null
  setAlertState(sql, systemId, 'down', 0, null)
  const sinceMs = state.since ? Date.parse(state.since) : NaN
  const nowMs = Date.parse(nowIso)
  const awayMs = Number.isFinite(sinceMs) && Number.isFinite(nowMs) ? Math.max(0, nowMs - sinceMs) : 0
  return { kind: 'up', serverId: systemId, serverName: name, detail: { awayMs } }
}

export function recordHandshake(
  sql: SqlStorage,
  tokenHash: string,
  info: HandshakeInfo,
): { ok: true; systemId: number; name: string; alerts: AlertEvent[] } | { ok: false; error: 'not_found' | 'fingerprint_mismatch' } {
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
  const alerts: AlertEvent[] = []
  if (row.status === 'down') {
    const recovery = clearDownAlertState(sql, row.id, row.name, now)
    if (recovery) alerts.push(recovery)
  }
  return { ok: true, systemId: row.id, name: row.name, alerts }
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

export function renameSystem(
  sql: SqlStorage,
  id: number,
  name: string,
): { ok: true; system: AgentSystemRow } | { ok: false; error: string; status: 400 | 404 | 409 } {
  const row = findSystemById(sql, id)
  if (!row) return { ok: false, error: SERVER_ERRORS.notFound, status: 404 }
  const parsed = parseSystemName(name)
  if (!parsed.ok) return { ok: false, error: parsed.error, status: 400 }

  const dup = sql.exec<{ id: number }>(
    'SELECT id FROM agents_systems WHERE name = ? COLLATE NOCASE AND id != ?',
    parsed.name,
    id,
  ).toArray()[0]
  if (dup) return { ok: false, error: SERVER_ERRORS.nameTaken, status: 409 }

  sql.exec('UPDATE agents_systems SET name = ? WHERE id = ?', parsed.name, id)
  const updated = findSystemById(sql, id)
  if (!updated) return { ok: false, error: SERVER_ERRORS.notFound, status: 404 }
  return { ok: true, system: updated }
}

export async function rotateToken(
  storage: Storage,
  env: { SETTINGS_KEY?: unknown },
  id: number,
  newTokenHash: string,
): Promise<{ ok: true; system: AgentSystemRow; publicKeySsh: string } | { ok: false; error: string; status: 400 | 404 | 409 | 503 }> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) {
    return { ok: false, error: SERVER_ERRORS.keyMissing, status: 503 }
  }
  if (!newTokenHash) {
    return { ok: false, error: 'Token tidak valid.', status: 400 }
  }

  let pendingKey: { encrypted: string; publicKeySsh: string } | null = null
  if (!readHubKeyRow(storage.sql)) {
    const generated = await generateHubEd25519Keypair()
    const encrypted = await encryptSecret(env.SETTINGS_KEY, HUB_KEY_AAD, generated.privateKeyPkcs8)
    pendingKey = { encrypted, publicKeySsh: generated.publicKeySsh }
  }

  return storage.transactionSync(() => {
    const sql = storage.sql
    const row = findSystemById(sql, id)
    if (!row) return { ok: false as const, error: SERVER_ERRORS.notFound, status: 404 as const }
    const dup = sql.exec<{ id: number }>(
      'SELECT id FROM agents_systems WHERE token_hash = ? AND id != ?',
      newTokenHash,
      id,
    ).toArray()[0]
    if (dup) return { ok: false as const, error: 'Token sudah dipakai.', status: 409 as const }

    if (pendingKey) {
      sql.exec(
        'INSERT OR IGNORE INTO agents_hub_keys (id, private_key_encrypted, public_key_ssh, created_at) VALUES (1, ?, ?, ?)',
        pendingKey.encrypted,
        pendingKey.publicKeySsh,
        new Date().toISOString(),
      )
    }
    const hubKey = readHubKeyRow(sql)
    if (!hubKey) return { ok: false as const, error: SERVER_ERRORS.keyMissing, status: 503 as const }

    sql.exec('DELETE FROM agents_alert_state WHERE system_id = ?', id)
    sql.exec(
      `UPDATE agents_systems
       SET token_hash = ?, fingerprint = NULL, status = 'pending', down_since = NULL
       WHERE id = ?`,
      newTokenHash,
      id,
    )
    const updated = findSystemById(sql, id)
    if (!updated) return { ok: false as const, error: SERVER_ERRORS.notFound, status: 404 as const }
    return { ok: true as const, system: updated, publicKeySsh: hubKey.public_key_ssh }
  })
}

export type DownReport = { id: number; lastSeenAt: string }

export function markSystemsDown(
  sql: SqlStorage,
  entries: DownReport[],
  downSinceIso = new Date().toISOString(),
): { marked: Array<{ id: number; name: string }>; alerts: AlertEvent[] } {
  const seenById = new Map<number, string>()
  for (const entry of entries) {
    if (Number.isSafeInteger(entry.id) && entry.id > 0 && entry.lastSeenAt) {
      seenById.set(entry.id, entry.lastSeenAt)
    }
  }
  if (seenById.size === 0) return { marked: [], alerts: [] }
  const ids = [...seenById.keys()]
  const placeholders = ids.map(() => '?').join(', ')
  const targets = sql.exec<{ id: number; name: string; last_seen_at: string | null }>(
    `SELECT id, name, last_seen_at FROM agents_systems WHERE status = 'up' AND id IN (${placeholders})`,
    ...ids,
  ).toArray()
  if (targets.length === 0) return { marked: [], alerts: [] }
  const alerts: AlertEvent[] = []
  const downSinceMs = Date.parse(downSinceIso)
  for (const target of targets) {
    const candidate = seenById.get(target.id)!
    // Never move last_seen_at backward if a newer timestamp is already recorded.
    const nextLastSeen = target.last_seen_at && target.last_seen_at > candidate ? target.last_seen_at : candidate
    sql.exec(
      `UPDATE agents_systems
       SET status = 'down', down_since = COALESCE(down_since, ?), last_seen_at = ?
       WHERE id = ? AND status = 'up'`,
      downSinceIso,
      nextLastSeen,
      target.id,
    )
    const prev = readAlertState(sql, target.id, 'down')
    if (prev.active === 0) {
      setAlertState(sql, target.id, 'down', 1, downSinceIso)
      const lastSeenMs = Date.parse(nextLastSeen)
      const awayMs = Number.isFinite(downSinceMs) && Number.isFinite(lastSeenMs) ? Math.max(0, downSinceMs - lastSeenMs) : 0
      alerts.push({ kind: 'down', serverId: target.id, serverName: target.name, detail: { awayMs } })
    }
  }
  return { marked: targets.map(({ id, name }) => ({ id, name })), alerts }
}

export function markSystemUp(
  sql: SqlStorage,
  systemId: number,
  atIso = new Date().toISOString(),
): { ok: true; wasDown: boolean; name: string; alerts: AlertEvent[] } | { ok: false; error: 'not_found' } {
  const row = findSystemById(sql, systemId)
  if (!row) return { ok: false, error: 'not_found' }
  const wasDown = row.status === 'down'
  if (row.status !== 'up' || row.down_since !== null || row.last_seen_at !== atIso) {
    sql.exec(
      `UPDATE agents_systems SET status = 'up', last_seen_at = ?, down_since = NULL WHERE id = ?`,
      atIso,
      systemId,
    )
  }
  const alerts: AlertEvent[] = []
  if (wasDown) {
    const recovery = clearDownAlertState(sql, systemId, row.name, atIso)
    if (recovery) alerts.push(recovery)
  }
  return { ok: true, wasDown, name: row.name, alerts }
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

export function flushHistory(
  storage: Storage,
  rows: HistoryFlushRow[],
  lastSeenEntries: DownReport[] = [],
  purgeBeforeBucket: number | null = null,
): { inserted: number; purged: number; lastSeenUpdated: number; alerts: AlertEvent[] } {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const existingRows = sql.exec<{ id: number; name: string }>('SELECT id, name FROM agents_systems').toArray()
    const nameById = new Map(existingRows.map(r => [r.id, r.name]))
    const thresholds = {
      cpu: readThreshold(sql, 'alerts.cpuThreshold'),
      mem: readThreshold(sql, 'alerts.memThreshold'),
      disk: readThreshold(sql, 'alerts.diskThreshold'),
    }
    const alerts: AlertEvent[] = []
    const nowIso = new Date().toISOString()

    // Evaluate thresholds in chronological bucket order per server so hysteresis transitions
    // happen deterministically and atomically with the history upsert.
    const sortedRows = [...rows].sort((a, b) => a.bucket - b.bucket || a.systemId - b.systemId)

    let inserted = 0
    for (const row of sortedRows) {
      const serverName = nameById.get(row.systemId)
      if (!serverName || !Number.isFinite(row.bucket) || row.samples <= 0) continue
      sql.exec(
        `INSERT INTO agents_history (system_id, bucket, cpu, mem, dsk, tx, rx, load1, samples)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(system_id, bucket) DO UPDATE SET
           cpu = (agents_history.cpu * agents_history.samples + excluded.cpu * excluded.samples) / (agents_history.samples + excluded.samples),
           mem = (agents_history.mem * agents_history.samples + excluded.mem * excluded.samples) / (agents_history.samples + excluded.samples),
           dsk = (agents_history.dsk * agents_history.samples + excluded.dsk * excluded.samples) / (agents_history.samples + excluded.samples),
           tx = CAST(ROUND((agents_history.tx * agents_history.samples + excluded.tx * excluded.samples) * 1.0 / (agents_history.samples + excluded.samples)) AS INTEGER),
           rx = CAST(ROUND((agents_history.rx * agents_history.samples + excluded.rx * excluded.samples) * 1.0 / (agents_history.samples + excluded.samples)) AS INTEGER),
           load1 = (agents_history.load1 * agents_history.samples + excluded.load1 * excluded.samples) / (agents_history.samples + excluded.samples),
           samples = agents_history.samples + excluded.samples`,
        row.systemId,
        row.bucket,
        row.cpu,
        row.mem,
        row.dsk,
        Math.round(row.tx),
        Math.round(row.rx),
        row.load1,
        Math.round(row.samples),
      )
      inserted += 1

      const committed = sql.exec<{ cpu: number; mem: number; dsk: number }>(
        'SELECT cpu, mem, dsk FROM agents_history WHERE system_id = ? AND bucket = ?',
        row.systemId,
        row.bucket,
      ).toArray()[0]
      if (!committed) continue

      const checks: Array<{ kind: 'cpu' | 'mem' | 'disk'; high: 'cpu_high' | 'mem_high' | 'disk_high'; ok: 'cpu_ok' | 'mem_ok' | 'disk_ok'; value: number; threshold: number }> = [
        { kind: 'cpu', high: 'cpu_high', ok: 'cpu_ok', value: committed.cpu, threshold: thresholds.cpu },
        { kind: 'mem', high: 'mem_high', ok: 'mem_ok', value: committed.mem, threshold: thresholds.mem },
        { kind: 'disk', high: 'disk_high', ok: 'disk_ok', value: committed.dsk, threshold: thresholds.disk },
      ]
      for (const check of checks) {
        const state = readAlertState(sql, row.systemId, check.kind)
        if (check.threshold <= 0) {
          if (state.active === 1) setAlertState(sql, row.systemId, check.kind, 0, null)
          continue
        }
        if (state.active === 0 && check.value >= check.threshold) {
          setAlertState(sql, row.systemId, check.kind, 1, nowIso)
          alerts.push({
            kind: check.high,
            serverId: row.systemId,
            serverName,
            detail: { value: check.value, threshold: check.threshold },
          })
        } else if (state.active === 1 && check.value <= check.threshold - 5) {
          setAlertState(sql, row.systemId, check.kind, 0, null)
          alerts.push({
            kind: check.ok,
            serverId: row.systemId,
            serverName,
            detail: { value: check.value, threshold: check.threshold },
          })
        }
      }
    }

    let lastSeenUpdated = 0
    for (const entry of lastSeenEntries) {
      if (!nameById.has(entry.id) || !entry.lastSeenAt) continue
      const cursor = sql.exec(
        `UPDATE agents_systems
         SET last_seen_at = ?
         WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)`,
        entry.lastSeenAt,
        entry.id,
        entry.lastSeenAt,
      )
      lastSeenUpdated += cursor.rowsWritten
    }

    let purged = 0
    if (purgeBeforeBucket !== null && Number.isFinite(purgeBeforeBucket)) {
      const cursor = sql.exec('DELETE FROM agents_history WHERE bucket < ?', Math.floor(purgeBeforeBucket))
      purged = cursor.rowsWritten
    }

    return { inserted, purged, lastSeenUpdated, alerts }
  })
}

export function getHistory(
  sql: SqlStorage,
  systemId: number,
  range: HistoryRange,
  nowEpochSec = Math.floor(Date.now() / 1000),
): HistoryPoint[] {
  const cfg = HISTORY_RANGES[range]
  const currentBucket = bucketStart(nowEpochSec * 1000)
  const fromBucket = currentBucket - cfg.spanSeconds
  if (cfg.stepSeconds === 600) {
    return sql.exec<HistoryPoint>(
      `SELECT bucket, cpu, mem, dsk, tx, rx, load1, samples
       FROM agents_history
       WHERE system_id = ? AND bucket >= ?
       ORDER BY bucket ASC`,
      systemId,
      fromBucket,
    ).toArray()
  }
  const step = cfg.stepSeconds
  return sql.exec<HistoryPoint>(
    `SELECT
       CAST(bucket / ? AS INTEGER) * ? AS bucket,
       ROUND(SUM(cpu * samples) / SUM(samples), 2) AS cpu,
       ROUND(SUM(mem * samples) / SUM(samples), 2) AS mem,
       ROUND(SUM(dsk * samples) / SUM(samples), 2) AS dsk,
       CAST(ROUND(SUM(tx * samples) * 1.0 / SUM(samples)) AS INTEGER) AS tx,
       CAST(ROUND(SUM(rx * samples) * 1.0 / SUM(samples)) AS INTEGER) AS rx,
       ROUND(SUM(load1 * samples) / SUM(samples), 2) AS load1,
       SUM(samples) AS samples
     FROM agents_history
     WHERE system_id = ? AND bucket >= ?
     GROUP BY 1
     ORDER BY 1 ASC`,
    step,
    step,
    systemId,
    fromBucket,
  ).toArray()
}

export function deleteSystem(sql: SqlStorage, id: number): AgentSystemRow | null {
  const row = findSystemById(sql, id)
  if (!row) return null
  sql.exec('DELETE FROM agents_alert_state WHERE system_id = ?', id)
  sql.exec('DELETE FROM agents_history WHERE system_id = ?', id)
  sql.exec('DELETE FROM agents_systems WHERE id = ?', id)
  return row
}

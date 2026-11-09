import { administrator, sessionHash } from '@/features/auth/server'
import {
  validateSetting,
  type AdminSettingsResult, type SaveSettingsResult, type SecretState, type SettingState, type SettingsError, type SettingsMap,
} from './contract'
import { decryptSecret, encryptSecret, settingsKeyUsable } from './crypto'
import type { SecretSetting, SettingDefinition, SettingValues } from './define'
import { registry as defaultRegistry, type Registry } from './registry'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { key: string; value: string; updated_at: string; updated_by: string | null }

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const badRequest: SettingsError = { error: 'Permintaan tidak valid.', status: 400 }
const unknownSection: SettingsError = { error: 'Bagian pengaturan tidak ditemukan.', status: 404 }
const notEditable = 'Pengaturan tidak dikenal.'
const envLocked = 'Diatur lewat environment dan tidak bisa diubah di sini.'
const keyMissing = 'SETTINGS_KEY belum diatur di server.'

/** A non-empty string binding or variable, otherwise `undefined`. */
function envString(env: object, name: string): string | undefined {
  const value = (env as Record<string, unknown>)[name]
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Saved rows by key, with the username of the last editor. Rows of unregistered keys are included; callers look up by registered key. */
function savedRows(sql: SqlStorage): Map<string, Row> {
  const rows = sql.exec<Row>(`SELECT settings.key, settings.value, settings.updated_at, users.username AS updated_by
    FROM settings LEFT JOIN users ON users.id = settings.updated_by`).toArray()
  return new Map(rows.map(row => [row.key, row]))
}

/** The stored value when it parses and passes the current validation, otherwise `undefined`. */
function storedValue(definition: SettingDefinition, row: Row | undefined): { value: unknown } | undefined {
  if (!row) return undefined
  try {
    const checked = validateSetting(definition, JSON.parse(row.value))
    return checked.ok ? { value: checked.value } : undefined
  } catch {
    return undefined
  }
}

function stateOf(registry: Registry, rows: Map<string, Row>, key: string): SettingState {
  const definition = registry.settings[key as keyof Registry['settings']]!
  const row = rows.get(key)
  const stored = storedValue(definition, row)
  return stored
    ? { value: stored.value, isDefault: false, updated_at: row!.updated_at, updated_by: row!.updated_by }
    : { value: (definition as { default?: unknown }).default, isDefault: true, updated_at: null, updated_by: null }
}

/** Untyped read. Use `getSetting` in application code. Throws for unregistered keys and for secrets. */
export function readSetting(sql: SqlStorage, registry: Registry, key: string): unknown {
  const definition = registry.settings[key as keyof Registry['settings']]
  if (!definition) throw new Error(`Unknown setting "${key}".`)
  if (definition.type === 'secret') throw new Error(`"${key}" is a secret; read it with getSecret.`)
  const row = sql.exec<Row>('SELECT key, value, updated_at, NULL AS updated_by FROM settings WHERE key = ?', key).toArray()[0]
  return stateOf(registry, new Map(row ? [[key, row]] : []), key).value
}

/** Typed read of one setting: the saved value, or the default when nothing valid is saved. No cache; the database is in this process. */
export function getSetting<K extends keyof SettingValues>(sql: SqlStorage, key: K, registry: Registry = defaultRegistry): SettingValues[K] {
  return readSetting(sql, registry, key) as SettingValues[K]
}

/** Values of every `public: true` setting, keyed by setting key. Safe to send to anyone. */
export function publicSettings(sql: SqlStorage, registry: Registry = defaultRegistry): Record<string, unknown> {
  const rows = savedRows(sql)
  const result: Record<string, unknown> = {}
  for (const [key, definition] of Object.entries(registry.settings)) {
    if (definition.type !== 'secret' && definition.public) result[key] = stateOf(registry, rows, key).value
  }
  return result
}

const undecryptable = new Set<string>()

/** The plaintext of a saved secret, or null when it cannot be decrypted (SETTINGS_KEY changed or the data is damaged). */
async function openStored(keyHex: string, key: string, valueJson: string): Promise<string | null> {
  try {
    const stored: unknown = JSON.parse(valueJson)
    if (typeof stored !== 'string') throw new Error('not a string')
    return await decryptSecret(keyHex, key, stored)
  } catch {
    if (!undecryptable.has(key)) {
      undecryptable.add(key)
      console.error(`Secret "${key}" cannot be decrypted (SETTINGS_KEY changed or the data is damaged). Enter it again in Admin > Settings.`)
    }
    return null
  }
}

/**
 * Server-only: the plaintext of a secret setting, or null when none is set. An environment
 * variable named by the declaration wins over the saved value. Never send the result to a client.
 * Throws when a saved value must be decrypted and SETTINGS_KEY is missing or malformed.
 */
export async function getSecret(storage: Storage, env: object, key: string, registry: Registry = defaultRegistry): Promise<string | null> {
  const definition = registry.settings[key as keyof Registry['settings']]
  if (!definition) throw new Error(`Unknown setting "${key}".`)
  if (definition.type !== 'secret') throw new Error(`"${key}" is not a secret.`)
  const fromEnv = definition.env ? envString(env, definition.env) : undefined
  if (fromEnv) return fromEnv
  const row = storage.sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', key).toArray()[0]
  if (!row) return null
  const keyHex = envString(env, 'SETTINGS_KEY')
  if (!settingsKeyUsable(keyHex)) throw new Error('SETTINGS_KEY must be set to 64 hex characters.')
  return openStored(keyHex, key, row.value)
}

async function secretState(env: object, definition: SecretSetting, key: string, row: Row | undefined): Promise<SecretState> {
  const state = { secret: true, updated_at: null, updated_by: null } as const
  if (definition.env && envString(env, definition.env)) return { ...state, configured: true, source: 'env', unavailable: false }
  const keyHex = envString(env, 'SETTINGS_KEY')
  if (!settingsKeyUsable(keyHex)) return { ...state, configured: false, source: null, unavailable: true }
  const plaintext = row ? await openStored(keyHex, key, row.value) : null
  if (plaintext === null) return { ...state, configured: false, source: null, unavailable: false }
  return { secret: true, configured: true, source: 'db', updated_at: row!.updated_at, updated_by: row!.updated_by, unavailable: false }
}

async function formState(registry: Registry, env: object, rows: Map<string, Row>, keys: string[]): Promise<SettingsMap> {
  const settings: SettingsMap = {}
  for (const key of keys) {
    const definition = registry.settings[key as keyof Registry['settings']]!
    if (definition.hidden) continue
    settings[key] = definition.type === 'secret' ? await secretState(env, definition, key, rows.get(key)) : stateOf(registry, rows, key)
  }
  return settings
}

/** Admin only: the current state of every visible setting. Secrets show only whether they are set. */
export async function adminSettings(storage: Storage, env: object, token: string | null, registry: Registry = defaultRegistry): Promise<AdminSettingsResult> {
  const hash = await sessionHash(token)
  const rows = storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    return 'error' in actor ? actor : savedRows(storage.sql)
  })
  if (!(rows instanceof Map)) return rows
  return { settings: await formState(registry, env, rows, Object.keys(registry.settings)) }
}

type Write = { key: string; value: unknown }

/**
 * Admin only: saves changes to one section. `changes` maps setting key → new value, or `null` to
 * reset that key to its default (for a secret: delete it). Everything is validated first; if any
 * key fails nothing is written.
 */
export async function saveSettings(storage: Storage, env: object, token: string | null, sectionId: string, changes: unknown, registry: Registry = defaultRegistry): Promise<SaveSettingsResult> {
  const hash = await sessionHash(token)
  const denied = storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    return 'error' in actor ? actor : null
  })
  if (denied) return denied
  const section = registry.sections.find(candidate => candidate.id === sectionId)
  if (!section) return unknownSection
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return badRequest

  const errors: Record<string, string> = {}
  const writes: Write[] = []
  const keyHex = envString(env, 'SETTINGS_KEY')
  for (const [key, raw] of Object.entries(changes)) {
    const definition = registry.settings[key as keyof Registry['settings']]
    if (!definition || definition.hidden || definition.section !== section.id) { errors[key] = notEditable; continue }
    if (definition.type === 'secret' && definition.env && envString(env, definition.env)) { errors[key] = envLocked; continue }
    if (raw === null) { writes.push({ key, value: null }); continue }
    const checked = validateSetting(definition, raw)
    if (!checked.ok) { errors[key] = checked.error; continue }
    if (definition.type !== 'secret') { writes.push({ key, value: checked.value }); continue }
    if (!settingsKeyUsable(keyHex)) { errors[key] = keyMissing; continue }
    writes.push({ key, value: await encryptSecret(keyHex, key, checked.value as string) })
  }
  if (Object.keys(errors).length) return { errors, status: 422 }

  // The session may have ended while the secrets were being encrypted, so check the admin again.
  const failed = storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    for (const { key, value } of writes) {
      if (value === null) storage.sql.exec('DELETE FROM settings WHERE key = ?', key)
      else {
        storage.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ${NOW}, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), actor.id)
      }
    }
    return null
  })
  if (failed) return failed
  return { settings: await formState(registry, env, savedRows(storage.sql), section.keys) }
}

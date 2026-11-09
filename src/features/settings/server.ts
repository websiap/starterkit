import { administrator, sessionHash } from '@/features/auth/server'
import { validateSetting, type AdminSettingsResult, type SaveSettingsResult, type SettingsError, type SettingsMap } from './contract'
import type { SettingDefinition, SettingValues } from './define'
import { registry as defaultRegistry, type Registry } from './registry'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { key: string; value: string; updated_at: string; updated_by: string | null }

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const badRequest: SettingsError = { error: 'Permintaan tidak valid.', status: 400 }
const unknownSection: SettingsError = { error: 'Bagian pengaturan tidak ditemukan.', status: 404 }
const notEditable = 'Pengaturan tidak dikenal.'

/** Saved rows by key, with the username of the last editor. Rows of unregistered keys are returned too; callers look up by registered key. */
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

function stateOf(registry: Registry, rows: Map<string, Row>, key: string) {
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

function formState(registry: Registry, rows: Map<string, Row>, keys: string[]): SettingsMap {
  const settings: SettingsMap = {}
  for (const key of keys) {
    const definition = registry.settings[key as keyof Registry['settings']]!
    // Secrets are added in a later step; until then they are not listed.
    if (definition.hidden || definition.type === 'secret') continue
    settings[key] = stateOf(registry, rows, key)
  }
  return settings
}

/** Admin only: the current state of every visible setting. */
export async function adminSettings(storage: Storage, token: string | null, registry: Registry = defaultRegistry): Promise<AdminSettingsResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    return { settings: formState(registry, savedRows(storage.sql), Object.keys(registry.settings)) }
  })
}

/**
 * Admin only: saves changes to one section. `changes` maps setting key → new value, or `null` to
 * reset that key to its default. Everything is validated first; if any key fails nothing is written.
 */
export async function saveSettings(storage: Storage, token: string | null, sectionId: string, changes: unknown, registry: Registry = defaultRegistry): Promise<SaveSettingsResult> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    const section = registry.sections.find(candidate => candidate.id === sectionId)
    if (!section) return unknownSection
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return badRequest

    const errors: Record<string, string> = {}
    const writes: Array<{ key: string; value: unknown }> = []
    for (const [key, raw] of Object.entries(changes)) {
      const definition = registry.settings[key as keyof Registry['settings']]
      if (!definition || definition.hidden || definition.section !== section.id) { errors[key] = notEditable; continue }
      if (definition.type === 'secret') { errors[key] = 'Secret belum bisa diubah di sini.'; continue }
      if (raw === null) { writes.push({ key, value: null }); continue }
      const checked = validateSetting(definition, raw)
      if (checked.ok) writes.push({ key, value: checked.value })
      else errors[key] = checked.error
    }
    if (Object.keys(errors).length) return { errors, status: 422 as const }

    for (const { key, value } of writes) {
      if (value === null) storage.sql.exec('DELETE FROM settings WHERE key = ?', key)
      else {
        storage.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ${NOW}, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), actor.id)
      }
    }
    return { settings: formState(registry, savedRows(storage.sql), section.keys) }
  })
}

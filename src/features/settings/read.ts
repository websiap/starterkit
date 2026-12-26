// Reading plain (non-secret) settings. Kept apart from server.ts, which needs the auth module for its
// admin checks, so that auth can read a setting without an import cycle.
import { LOGIN } from '@/app.config'
import { validateSetting, type SettingState } from './contract'
import type { SettingDefinition, SettingValues } from './define'
import { registry as defaultRegistry, type Registry } from './registry'

export type Row = { key: string; value: string; updated_at: string; updated_by: string | null }

// Per-DO-instance cache for publicSettings() on the default registry. Keyed by SqlStorage so fresh test DBs
// never share entries. Invalidated synchronously in putSetting(), and after every write in the Db's write lock
// (src/server/db.ts), which also covers a plugin that writes the table with its own SQL. Reads between writes cost
// 0 SQLite rows while staying fresh.
const publicSettingsCache = new WeakMap<SqlStorage, Record<string, unknown>>()

export function invalidatePublicSettings(sql: SqlStorage): void {
  publicSettingsCache.delete(sql)
}

/** Saved rows by key, with the name the last editor signs in with (username or email). Rows of unregistered keys are included; callers look up by registered key. */
export function savedRows(sql: SqlStorage): Map<string, Row> {
  const rows = sql.exec<Row>(`SELECT settings.key, settings.value, settings.updated_at, users.${LOGIN === 'email' ? 'email' : 'username'} AS updated_by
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

export function stateOf(registry: Registry, rows: Map<string, Row>, key: string): SettingState {
  const definition = registry.settings[key as keyof Registry['settings']]!
  const row = rows.get(key)
  const stored = registry.fixed.has(key) ? undefined : storedValue(definition, row)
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

/** Typed read of one setting: the saved value, or the default when nothing valid is saved or the project hides it. No cache; the database is in this process. */
export function getSetting<K extends keyof SettingValues>(sql: SqlStorage, key: K, registry: Registry = defaultRegistry): SettingValues[K] {
  return readSetting(sql, registry, key) as SettingValues[K]
}

/** Values of every `public: true` setting, keyed by setting key. Safe to send to anyone. */
export function publicSettings(sql: SqlStorage, registry: Registry = defaultRegistry): Record<string, unknown> {
  if (registry === defaultRegistry) {
    const cached = publicSettingsCache.get(sql)
    if (cached) return cached
  }
  const rows = new Map(
    sql.exec<Row>('SELECT key, value, updated_at, NULL AS updated_by FROM settings').toArray().map(row => [row.key, row]),
  )
  const result: Record<string, unknown> = {}
  for (const [key, definition] of Object.entries(registry.settings)) {
    if (definition.type !== 'secret' && definition.public) result[key] = stateOf(registry, rows, key).value
  }
  if (registry === defaultRegistry) publicSettingsCache.set(sql, result)
  return result
}

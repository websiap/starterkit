import { administrator, confirmAdmin, sessionHash } from '@/features/auth/server'
import {
  validateSetting,
  type AdminSettingsResult, type SaveSettingsResult, type SecretState, type SettingsError, type SettingsMap,
} from './contract'
import { decryptSecret, encryptSecret, settingsKeyUsable } from './crypto'
import type { SecretSetting } from './define'
import { invalidatePublicSettings, savedRows, stateOf, type Row } from './read'
import { registry as defaultRegistry, type Registry } from './registry'
import { t } from '@/locale'

export { getSetting, publicSettings, readSetting } from './read'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
const badRequest: SettingsError = { error: t('Permintaan tidak valid.'), status: 400 }
const unknownSection: SettingsError = { error: t('Bagian pengaturan tidak ditemukan.'), status: 404 }
const notEditable = t('Pengaturan tidak dikenal.')
const envLocked = t('Diatur lewat environment dan tidak bisa diubah di sini.')
const keyMissing = t('SETTINGS_KEY belum diatur di server.')

/** A non-empty string binding or variable, otherwise `undefined`. */
function envString(env: object, name: string): string | undefined {
  const value = (env as Record<string, unknown>)[name]
  return typeof value === 'string' && value !== '' ? value : undefined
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
 * variable named by the declaration wins over the saved value, which is ignored when the project hides the setting. Never send the result to a client.
 * Throws when a saved value must be decrypted and SETTINGS_KEY is missing or malformed.
 */
export async function getSecret(storage: Storage, env: object, key: string, registry: Registry = defaultRegistry): Promise<string | null> {
  const definition = registry.settings[key as keyof Registry['settings']]
  if (!definition) throw new Error(`Unknown setting "${key}".`)
  if (definition.type !== 'secret') throw new Error(`"${key}" is not a secret.`)
  const fromEnv = definition.env ? envString(env, definition.env) : undefined
  if (fromEnv) return fromEnv
  if (registry.fixed.has(key)) return null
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
 * Writes one setting as it is (`null` deletes it, so the default applies again). No check: the caller has validated
 * the value (`validateSetting`) and the actor. For a plugin that keeps its own hidden settings in step with its data
 * (the `brand` versions): call it in the same transaction as that data's write.
 */
export function putSetting(sql: SqlStorage, key: string, value: unknown, actorId: number | null) {
  if (value === null) sql.exec('DELETE FROM settings WHERE key = ?', key)
  else {
    sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ${NOW}, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), actorId)
  }
  invalidatePublicSettings(sql)
}

/**
 * Secrets whose `clearOn` settings change value in `writes` (a reset to the default counts) while the secret itself is
 * not written: they are deleted with the save.
 */
function secretsToClear(registry: Registry, rows: Map<string, Row>, writes: Write[]): string[] {
  const written = new Map(writes.map(({ key, value }) => [key, value]))
  return Object.entries(registry.settings).flatMap(([key, definition]) => {
    if (definition.type !== 'secret' || !definition.clearOn || written.has(key)) return []
    const changed = definition.clearOn.some((other) => {
      if (!written.has(other)) return false
      const next = written.get(other)
      const after = next === null ? (registry.settings[other as keyof Registry['settings']] as { default?: unknown }).default : next
      return JSON.stringify(after) !== JSON.stringify(stateOf(registry, rows, other).value)
    })
    return changed ? [key] : []
  })
}

/**
 * Admin only: saves changes to one section. `changes` maps setting key → new value, or `null` to
 * reset that key to its default (for a secret: delete it). Everything is validated first; if any
 * key fails nothing is written. `password`: the admin's own, asked for turning `auth.confirmAdminChanges` off.
 */
export async function saveSettings(storage: Storage, env: object, token: string | null, sectionId: string, changes: unknown, registry: Registry = defaultRegistry, password?: unknown): Promise<SaveSettingsResult> {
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
  // Otherwise whoever holds an admin's open session turns the check off first.
  const CONFIRM = 'auth.confirmAdminChanges'
  const confirmWrite = writes.find(({ key }) => key === CONFIRM)
  if (confirmWrite && stateOf(registry, savedRows(storage.sql), CONFIRM).value === true
    && (confirmWrite.value ?? (registry.settings[CONFIRM] as { default?: unknown }).default) !== true) {
    const refused = await confirmAdmin(storage, envString(env, 'AUTH_PEPPER') ?? '', hash, password)
    if (refused) return refused
  }
  const authChange = !!registry.settings['auth.loginMode'] && writes.some(({ key }) =>
    ['auth.loginMode', 'auth.googleEnabled', 'auth.googleClientId', 'auth.googleClientSecret'].includes(key))
  const secretWrite = writes.find(({ key }) => key === 'auth.googleClientSecret')
  const secretSnapshot = authChange && !secretWrite
    ? storage.sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', 'auth.googleClientSecret').toArray()[0]?.value
    : undefined
  const googleSecretReady = authChange && (secretWrite ? secretWrite.value !== null
    : !!await getSecret(storage, env, 'auth.googleClientSecret', registry).catch(() => null))

  // The session may have ended while the secrets were being encrypted, so check the admin again.
  const failed = storage.transactionSync(() => {
    const actor = administrator(storage.sql, hash)
    if ('error' in actor) return actor
    if (authChange) {
      const rows = savedRows(storage.sql)
      const previousMode = stateOf(registry, rows, 'auth.loginMode').value
      for (const { key, value } of writes) {
        if (value === null) rows.delete(key)
        else rows.set(key, { key, value: JSON.stringify(value), updated_at: '', updated_by: null })
      }
      if (stateOf(registry, rows, 'auth.loginMode').value === 'google-only') {
        if (!stateOf(registry, rows, 'auth.googleEnabled').value || !stateOf(registry, rows, 'auth.googleClientId').value || !googleSecretReady
          || (!secretWrite && rows.get('auth.googleClientSecret')?.value !== secretSnapshot)) {
          const key = section.id === 'auth' ? 'auth.loginMode' : writes.find(write => write.key.startsWith('auth.google'))!.key
          return { errors: { [key]: t('Mode Google-only memerlukan login Google aktif, Client ID, dan Client Secret yang dapat dibaca. Simpan konfigurasi Google terlebih dahulu, atau ubah mode login sebelum menonaktifkannya.') }, status: 422 as const }
        }
        if (previousMode !== 'google-only') storage.sql.exec("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE role <> 'admin')")
      }
    }
    const cleared = secretsToClear(registry, savedRows(storage.sql), writes)
    for (const { key, value } of writes) putSetting(storage.sql, key, value, actor.id)
    for (const key of cleared) putSetting(storage.sql, key, null, actor.id)
    return null
  })
  if (failed) return failed
  return { settings: await formState(registry, env, savedRows(storage.sql), section.keys) }
}

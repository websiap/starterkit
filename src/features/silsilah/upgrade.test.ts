// Upgrade check: rewinds a fresh database to the exact schema of silsilah/v0.2.1, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every silsilah data
// table, applies the migrations added for 0.2.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V021_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'silsilah_0001_tree',
  'silsilah_0002_import',
  'silsilah_0003_undo',
  'silsilah_0004_shares',
  'silsilah_0005_photos',
  'silsilah_0006_share_names',
] as const

// Every table that keeps data in silsilah (plus mcp_grants, altered by mcp_0004_token_names even though mcp is disabled).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients,
// silsilah_import_state, silsilah_import_people, silsilah_import_relationships) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'silsilah_people', orderBy: 'id' },
  { name: 'silsilah_relationships', orderBy: 'id' },
  { name: 'silsilah_access', orderBy: 'user_id' },
  { name: 'silsilah_changes', orderBy: 'id' },
  { name: 'silsilah_meta', orderBy: 'key' },
  { name: 'silsilah_shares', orderBy: 'id' },
  { name: 'silsilah_photos', orderBy: 'key' },
]

const ROWLESS_SILSILAH_TABLES = [
  'silsilah_import_state',
  'silsilah_import_people',
  'silsilah_import_relationships',
] as const

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const silsilahTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'silsilah_%' ORDER BY name")
    .toArray()
    .map(row => row.name)
    .filter(name => !(ROWLESS_SILSILAH_TABLES as readonly string[]).includes(name))

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from silsilah/v0.2.1 to 0.2.2', () => {
  it('keeps every account, setting, starter row, and silsilah row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const expires = '2027-01-30T10:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by silsilah/v0.2.1.
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeNewState = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }
      const silsilahTables = silsilahTablesIn(sql)

      // Starter accounts, settings, Google identity, recovery code, verified email, brand asset, and an older MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Keluarga', '', 1, ''),
                (2, 'editor1', 'pbkdf2$editor', 'member', 0, 1, ?, 'Siti Penyunting', '', 1, 'siti@contoh.id'),
                (3, 'viewer1', 'pbkdf2$viewer', 'member', 0, 1, ?, 'Budi Pembaca', '', 1, '')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('silsilah.title', '"Silsilah Keluarga Besar"', ?, 1),
         ('silsilah.terminology', '"jv-yogyakarta"', ?, 1),
         ('silsilah.hideLivingDetails', 'true', ?, 1),
         ('auth.publicSignup', 'false', ?, 1)`,
        iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('siti@contoh.id', 2, 1)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.id/client', 'https://silsilah.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // Every silsilah data table.
      const photoKey = `photos/${hash('1')}.jpg`
      const photoBytes = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70])
      sql.exec('INSERT INTO silsilah_photos (key, bytes) VALUES (?, ?)', photoKey, photoBytes)
      sql.exec(
        `INSERT INTO silsilah_people (
           id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased,
           birth_order, notes, address_line, city, province, country, postal_code, photo_key,
           created_at, updated_at, updated_by, version
         ) VALUES
         ('p-hartono', 'Hartono', 'male', '1935-04-12', 'exact', '2010-08-03', 1, 1, 'Kakek dari Yogyakarta.', 'Jl. Malioboro 1', 'Yogyakarta', 'DI Yogyakarta', 'Indonesia', '55271', ?, ?, ?, 'admin', 2),
         ('p-sari', 'Sari', 'female', '1965', 'year', NULL, 0, 1, 'Catatan pribadi.', 'Jl. Melati 5', 'Solo', 'Jawa Tengah', 'Indonesia', '57111', NULL, ?, ?, 'editor1', 1),
         ('p-budi', 'Budi', 'male', '1992-07', 'month', NULL, 0, 2, '', '', 'Jakarta', '', 'Indonesia', '', NULL, ?, ?, 'editor1', 1)`,
        photoKey, iso, iso, iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO silsilah_relationships (
           id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date,
           created_at, updated_at, updated_by, version
         ) VALUES
         ('r-parent-1', 'p-hartono', 'p-sari', 'parent', 'biologicalParent', NULL, NULL, ?, ?, 'admin', 1),
         ('r-parent-2', 'p-sari', 'p-budi', 'parent', 'biologicalParent', NULL, NULL, ?, ?, 'editor1', 1)`,
        iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO silsilah_access (user_id, can_edit, person_id) VALUES
         (2, 1, 'p-sari'),
         (3, 0, 'p-budi')`,
      )
      sql.exec(
        `INSERT INTO silsilah_changes (id, at, user_id, user_name, action, entity, entity_id, summary, batch, undo, undone, photo_key) VALUES
         (1, ?, 1, 'Admin Keluarga', 'create', 'person', 'p-hartono', 'Menambah Hartono.', 'batch-1', '{"kind":"deletePerson","id":"p-hartono"}', 0, ?),
         (2, ?, 2, 'Siti Penyunting', 'create', 'person', 'p-sari', 'Menambah Sari.', NULL, NULL, 0, NULL)`,
        iso, photoKey, iso,
      )
      sql.exec("UPDATE silsilah_meta SET value = '3' WHERE key = 'revision'")
      sql.exec(
        `INSERT INTO silsilah_shares (id, token_hash, label, created_at, expires_at, created_by, revoked, show_living) VALUES
         ('sh-masked', ?, 'Kerabat jauh', ?, ?, 'admin', 0, 0),
         ('sh-visible', ?, 'Keluarga inti', ?, ?, 'admin', 1, 1)`,
        hash('d'), iso, expires,
        hash('e'), iso, expires,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.2.1 -> 0.2.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newState = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }

      return { beforeMigrations, beforeNewState, afterMigrations, silsilahTables, before, after, newState }
    })

    // Confirm the test covers every persistent silsilah table.
    const expectedSilsilahTables = SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('silsilah_')).sort()
    expect(result.silsilahTables).toEqual(expectedSilsilahTables)

    expect(result.beforeNewState).toEqual({
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V021_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V021_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }

    expect(result.newState).toEqual({
      auth_google_waiting: 0,
      mcpGrantHasName: true,
    })
  })
})

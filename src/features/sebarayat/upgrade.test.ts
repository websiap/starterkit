// Upgrade check: rewinds a fresh database to the exact schema of sebarayat/v0.1.4, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every sebarayat table
// (including sebarayat_hits), applies the migrations added for 0.1.5, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V014_MIGRATIONS = [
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
  'sebarayat_0001_init',
] as const

// Every table that keeps data in sebarayat (plus sebarayat_hits, which is excluded from backups but still keeps counts,
// and mcp_grants, altered by mcp_0004_token_names even though mcp is disabled).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'sebarayat_curated', orderBy: 'id' },
  { name: 'sebarayat_reciters', orderBy: 'id' },
  { name: 'sebarayat_hits', orderBy: 'day, kind' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const sebarayatTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'sebarayat_%' ORDER BY name")
    .toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from sebarayat/v0.1.4 to 0.1.5', () => {
  it('keeps every account, setting, starter row, and sebarayat row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const day = '2026-12-30'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by sebarayat/v0.1.4.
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
      const sebarayatTables = sebarayatTablesIn(sql)

      // Starter accounts, settings, Google identity, recovery code, verified email, brand asset, and an older MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin SebarAyat', '', 1, ''),
                (2, 'editor1', 'pbkdf2$editor', 'member', 0, 1, ?, 'Amina Editor', '', 1, 'amina@contoh.id')`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"SebarAyat"', ?, 1),
         ('auth.publicSignup', 'false', ?, 1),
         ('sebarayat.qcfFontBaseUrl', '"https://verses.quran.foundation/fonts/quran/hafs/v2/woff2"', ?, 1),
         ('sebarayat.creditText', '"Mushaf Madinah & Terjemahan Kemenag RI"', ?, 1)`,
        iso, iso, iso, iso,
      )
      sql.exec(
        "INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)",
      )
      sql.exec(
        'INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)',
        hash('a'), now,
      )
      sql.exec(
        "INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('amina@contoh.id', 2, 1)",
      )
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.id/client', 'https://sebarayat.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // Every sebarayat table: curated verses, reciters, and daily hit counts.
      sql.exec(
        `INSERT INTO sebarayat_curated (id, surah, from_ayah, to_ayah, theme, title, sort_order, active, created_at)
         VALUES ('cur-1', 2, 152, 152, 'syukur', 'Ingatlah Aku', 1, 1, ?),
                ('cur-2', 94, 5, 6, 'harapan', 'Bersama Kesulitan Ada Kemudahan', 2, 0, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO sebarayat_reciters (id, slug, name, audio_base_url, quran_com_id, sort_order, active)
         VALUES ('rec-1', 'alafasy', 'Mishary Rashid Alafasy', 'https://everyayah.com/data/Alafasy_128kbps', 7, 1, 1),
                ('rec-2', 'custom-qari', 'Qari Kustom', 'https://cdn.example/audio', NULL, 2, 0)`,
      )
      sql.exec(
        `INSERT INTO sebarayat_hits (day, kind, count)
         VALUES (?, 'page', 42),
                (?, 'image_export', 12),
                (?, 'video_export', 3)`,
        day, day, day,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.1.4 -> 0.1.5, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }

      return { beforeMigrations, beforeNewState, afterMigrations, sebarayatTables, before, after, newTables }
    })

    // Guard against forgetting a sebarayat table when a future migration adds one.
    expect(result.sebarayatTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('sebarayat_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V014_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V014_MIGRATIONS.length)
    expect(result.beforeNewState).toEqual({
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.newTables).toEqual({ auth_google_waiting: 0 })
  })
})

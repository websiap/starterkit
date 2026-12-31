// Upgrade check: rewinds a fresh database to the exact schema of wilayah/v0.5.1, fills accounts, settings, and every
// data-keeping table in the database (wilayah itself has no tables; mcp_grants is altered by mcp_0004_token_names even
// though it is excluded from backups), applies the migration added for 0.5.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ROWLESS_TABLES } from '@/features/backup/dump'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V051_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
] as const

// Every table that keeps data in wilayah (plus mcp_grants, altered by mcp_0004_token_names).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
] as const

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const dataTables = (sql: SqlStorage) => {
  const skip = new Set([...ROWLESS_TABLES.filter(name => name !== 'mcp_grants'), 'notes'])
  return sql.exec<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name != '_migrations' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
     ORDER BY name`,
  ).toArray().map(row => row.name).filter(name => !skip.has(name))
}

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from wilayah/v0.5.1 to 0.5.2', () => {
  it('keeps every account, setting, brand asset, auth record, and MCP grant row intact', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-31T00:00:00.000Z'
      const fp = 'a'.repeat(64)
      const codeHash = 'b'.repeat(64)

      // Rewind a fresh database to the exact schema created by wilayah/v0.5.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeGrantColumns = columnNames(sql, 'mcp_grants')
      const tables = dataTables(sql)

      // Accounts (admin, password member, Google-only member).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Wilayah', '', 1, 'admin@example.test'),
                (2, 'operator', 'pbkdf2$operator', 'member', 0, 1, ?, 'Operator', '', 0, ''),
                (3, 'tamu', '__no_password__', 'member', 0, 1, ?, 'Tamu Google', 'https://lh3.googleusercontent.com/a/example', 0, 'tamu@example.test')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"Wilayah"', ?, 1),
                ('mcp.enabled', 'true', ?, 1),
                ('mcp.access', '"admin"', ?, 1)`,
        iso, iso, iso,
      )
      sql.exec(
        "INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-tamu', 3)",
      )
      sql.exec(
        'INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)',
        codeHash, now,
      )
      sql.exec(
        "INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('tamu@example.test', 3, 1)",
      )
      sql.exec(
        "INSERT INTO auth_google_waiting (email, user_id) VALUES ('operator@example.test', 2)",
      )
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', ?, 2)",
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'mcp-manual-token', 'https://wilayah.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (2, 1, 'https://claude.ai/oauth/claude-code-client-metadata', 'https://wilayah.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migration from 0.5.1 -> 0.5.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterGrantColumns = columnNames(sql, 'mcp_grants')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      return { tables, beforeMigrations, beforeGrantColumns, afterMigrations, afterGrantColumns, before, after }
    })

    // Guard against forgetting a data table when a future migration adds one.
    expect(result.tables).toEqual(SEEDED_TABLES.map(t => t.name).sort())
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V051_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V051_MIGRATIONS.length)
    expect(result.beforeGrantColumns).not.toContain('name')

    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))
    expect(result.afterGrantColumns).toContain('name')

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
  })
})

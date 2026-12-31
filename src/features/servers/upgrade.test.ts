// Upgrade check: rewinds a fresh database to the exact schema of server-manager/v0.3.1, fills accounts, settings,
// starter tables (including mcp_grants, which mcp_0004_token_names alters even though mcp is disabled), and every
// servers and alerts data table, applies the migration added for 0.3.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V031_MIGRATIONS = [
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
  'servers_0001_core',
  'servers_0002_sessions',
  'servers_0003_audit',
  'servers_0004_login',
  'alerts_0001_log',
] as const

// Every table that keeps data in server-manager (plus mcp_grants, altered by mcp_0004_token_names even though mcp is
// disabled). Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients, srv_enroll_tokens,
// srv_reauth) and disabled brand/notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'srv_servers', orderBy: 'id' },
  { name: 'srv_grants', orderBy: 'server_id, user_id' },
  { name: 'srv_sessions', orderBy: 'id' },
  { name: 'srv_access_log', orderBy: 'id' },
  { name: 'alr_log', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const projectTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND (name LIKE 'srv_%' OR name LIKE 'alr_%')
       AND name NOT IN ('srv_enroll_tokens', 'srv_reauth')
     ORDER BY name`,
  ).toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from server-manager/v0.3.1 to 0.3.2', () => {
  it('keeps every account, setting, starter row, server row, and alert row intact when applying mcp_0004_token_names', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by server-manager/v0.3.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const mcpGrantHadName = columnNames(sql, 'mcp_grants').includes('name')
      const projectTables = projectTablesIn(sql)

      // Starter accounts, settings, Google identity, recovery code, verified email, waiting Google member, and an older MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Tim', '', 1, ''),
                (2, 'budi', 'pbkdf2$budi', 'member', 0, 1, ?, 'Budi Ops', '', 1, 'budi@contoh.id'),
                (3, 'siti', '!no-password', 'member', 0, 1, ?, 'siti@contoh.id', '', 0, '')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"Server Manager Tim"', ?, 1),
         ('servers.idleMinutes', '45', ?, 1),
         ('servers.maxHours', '12', ?, 1),
         ('alerts.enabled', 'true', ?, 1),
         ('alerts.chatId', '"-1001234567890"', ?, 1)`,
        iso, iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('budi@contoh.id', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('siti@contoh.id', 3)")
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.id/client', 'https://srv.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('c'), hash('u'), now, now + 60_000, now + 120_000, now,
      )

      // servers plugin tables: active and unenrolled servers, grant, access log (active and deleted server),
      // and sessions (open with login_hash, ended with recording available, and deleted server with NULL server_id).
      sql.exec(
        `INSERT INTO srv_servers (id, name, secret_hash, online, last_seen, hostname, os, arch, agent_version, created_at)
         VALUES (1, 'Produksi 1', ?, 1, ?, 'prod-1', 'Ubuntu 24.04', 'amd64', '0.2.0', ?),
                (2, 'Cadangan', NULL, 0, NULL, NULL, NULL, NULL, NULL, ?)`,
        hash('s'), iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_grants (server_id, user_id, granted_by, created_at) VALUES (1, 2, 1, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO srv_sessions (id, server_id, server_name, user_id, user_name, created_at, started_at, ended_at, end_reason, recording_purged, login_hash)
         VALUES (1, 1, 'Produksi 1', 2, 'Budi Ops', ?, ?, NULL, NULL, 0, ?),
                (2, 1, 'Produksi 1', 1, 'Admin Tim', ?, ?, ?, 'exit', 0, ?),
                (3, NULL, 'Server Lama', 2, 'Budi Ops', ?, ?, ?, 'closed', 1, NULL)`,
        now, iso, hash('l'),
        now - 10_000, iso, iso, hash('m'),
        now - 20_000, iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_access_log (id, server_id, server_name, action, user_name, actor_name, at)
         VALUES (1, 1, 'Produksi 1', 'grant', 'Budi Ops', 'Admin Tim', ?),
                (2, NULL, 'Server Lama', 'revoke', 'Budi Ops', 'Admin Tim', ?)`,
        iso, iso,
      )

      // alerts plugin table: down, up, and test entries.
      sql.exec(
        `INSERT INTO alr_log (id, created_at, kind, server_id, server_name, status, error)
         VALUES (1, ?, 'down', 1, 'Produksi 1', 'sent', NULL),
                (2, ?, 'up', 1, 'Produksi 1', 'failed', 'Bad Request: chat not found'),
                (3, ?, 'test', NULL, NULL, 'off', NULL)`,
        iso, iso, iso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the migration from 0.3.1 -> 0.3.2, and confirm a second call is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const mcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      return { beforeMigrations, afterMigrations, mcpGrantHadName, mcpGrantHasName, projectTables, before, after }
    })

    // Ensure no new servers/alerts data table was left unseeded.
    expect(result.projectTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('srv_') || name.startsWith('alr_')).sort(),
    )
    expect(result.mcpGrantHadName).toBe(false)
    expect(result.mcpGrantHasName).toBe(true)

    // Compare _migrations as sets where order differs from a fresh database, and check only NEW_MIGRATIONS were added.
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V031_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V031_MIGRATIONS.length)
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
  })
})

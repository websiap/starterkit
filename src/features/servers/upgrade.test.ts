// Upgrade checks: rewinds a fresh database to the exact schemas of server-manager/v0.3.2 and server-manager/v0.4.0,
// fills accounts, settings, starter tables, and every servers and alerts data table, applies the newer migrations,
// and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'servers_0005_linux_user',
  'servers_0006_agent_updates',
  'servers_0007_pending_secret',
  'servers_0008_session_deletion',
] as const

const V040_NEW_MIGRATIONS = [
  'servers_0007_pending_secret',
  'servers_0008_session_deletion',
] as const

const V041_NEW_MIGRATIONS = [
  'servers_0008_session_deletion',
] as const

const V032_MIGRATIONS = [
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
  'mcp_0004_token_names',
  '0002_notes',
  '0004_settings',
  'servers_0001_core',
  'servers_0002_sessions',
  'servers_0003_audit',
  'servers_0004_login',
  'alerts_0001_log',
] as const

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
  { name: 'srv_agent_updates', orderBy: 'id' },
  { name: 'srv_history_deletions', orderBy: 'id' },
  { name: 'srv_recording_deletes', orderBy: 'session_id' },
  { name: 'alr_log', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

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

describe('upgrade from server-manager/v0.3.2 to 0.4.0', () => {
  it('keeps every row intact and defaults old grants, sessions, and access log entries to root', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by server-manager/v0.3.2.
      sql.exec('DROP TABLE srv_recording_deletes')
      sql.exec('DROP TABLE srv_history_deletions')
      sql.exec('ALTER TABLE srv_servers DROP COLUMN pending_secret_hash')
      sql.exec('DROP TABLE srv_agent_updates')
      sql.exec('ALTER TABLE srv_grants DROP COLUMN linux_user')
      sql.exec('ALTER TABLE srv_grants DROP COLUMN privileged_groups')
      sql.exec('ALTER TABLE srv_sessions DROP COLUMN linux_user')
      sql.exec(`CREATE TABLE srv_access_log_old (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
        server_name TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('grant', 'revoke')),
        user_name TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        at TEXT NOT NULL
      )`)
      sql.exec('DROP TABLE srv_access_log')
      sql.exec('ALTER TABLE srv_access_log_old RENAME TO srv_access_log')
      sql.exec('CREATE INDEX srv_access_log_server ON srv_access_log(server_id, id)')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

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
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
         VALUES (1, 1, 'https://contoh.id/client', 'https://srv.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?, 'Token 1')`,
        hash('c'), hash('u'), now, now + 60_000, now + 120_000, now,
      )
      sql.exec(
        `INSERT INTO srv_servers (id, name, secret_hash, online, last_seen, hostname, os, arch, agent_version, created_at)
         VALUES (1, 'Produksi 1', ?, 1, ?, 'prod-1', 'Ubuntu 24.04', 'amd64', '0.2.0', ?),
                (2, 'Cadangan', NULL, 0, NULL, NULL, NULL, NULL, NULL, ?)`,
        hash('s'), iso, iso, iso,
      )
      sql.exec('INSERT INTO srv_grants (server_id, user_id, granted_by, created_at) VALUES (1, 2, 1, ?)', iso)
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
      sql.exec(
        `INSERT INTO alr_log (id, created_at, kind, server_id, server_name, status, error)
         VALUES (1, ?, 'down', 1, 'Produksi 1', 'sent', NULL),
                (2, ?, 'up', 1, 'Produksi 1', 'failed', 'Bad Request: chat not found'),
                (3, ?, 'test', NULL, NULL, 'off', NULL)`,
        iso, iso, iso,
      )

      const before = Object.fromEntries(
        SEEDED_TABLES.filter(t => !['srv_agent_updates', 'srv_history_deletions', 'srv_recording_deletes'].includes(t.name))
          .map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]),
      )

      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const projectTables = projectTablesIn(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Prove rebuilt srv_access_log accepts `change` action and continues autoincrement after id 2.
      const inserted = sql.exec<{ id: number }>(
        `INSERT INTO srv_access_log (server_id, server_name, action, user_name, actor_name, linux_user, at)
         VALUES (1, 'Produksi 1', 'change', 'Budi Ops', 'Admin Tim', 'deploy', ?) RETURNING id`,
        iso,
      ).one()

      return { beforeMigrations, afterMigrations, projectTables, before, after, insertedId: inserted.id }
    })

    expect(result.projectTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('srv_') || name.startsWith('alr_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V032_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V032_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      if (name === 'srv_servers') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(row => ({ ...row, pending_secret_hash: null })))
      } else if (name === 'srv_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(row => ({ ...row, linux_user: 'root', privileged_groups: null })))
      } else if (name === 'srv_sessions' || name === 'srv_access_log') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(row => ({ ...row, linux_user: 'root' })))
      } else if (name === 'srv_agent_updates' || name === 'srv_history_deletions' || name === 'srv_recording_deletes') {
        expect(result.after[name], name).toEqual([])
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.insertedId).toBe(3)
  })
})

describe('upgrade from server-manager/v0.4.0 to 0.4.1', () => {
  it('keeps every row across all data-holding tables and adds nullable pending secret columns', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-31T10:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by server-manager/v0.4.0.
      sql.exec('DROP TABLE srv_recording_deletes')
      sql.exec('DROP TABLE srv_history_deletions')
      sql.exec('ALTER TABLE srv_servers DROP COLUMN pending_secret_hash')
      for (const name of V040_NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Tim', '', 1, ''),
                (2, 'budi', 'pbkdf2$budi', 'member', 0, 1, ?, 'Budi Ops', '', 1, 'budi@contoh.id')`,
        iso, iso,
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
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-456', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('b'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('budi@contoh.id', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('siti@contoh.id', 2)")
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
         VALUES (1, 1, 'https://contoh.id/client', 'https://srv.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?, 'Token 1')`,
        hash('c'), hash('u'), now, now + 60_000, now + 120_000, now,
      )
      sql.exec(
        `INSERT INTO srv_servers (id, name, secret_hash, online, last_seen, hostname, os, arch, agent_version, created_at)
         VALUES (1, 'Produksi 1', ?, 1, ?, 'prod-1', 'Ubuntu 24.04', 'amd64', '0.3.0', ?),
                (2, 'Lama', ?, 1, ?, 'lama-1', 'Debian 12', 'amd64', '0.2.0', ?),
                (3, 'Baru', NULL, 0, NULL, NULL, NULL, NULL, NULL, ?)`,
        hash('s'), iso, iso,
        hash('t'), iso, iso,
        iso,
      )
      sql.exec(
        `INSERT INTO srv_grants (server_id, user_id, granted_by, created_at, linux_user, privileged_groups)
         VALUES (1, 2, 1, ?, 'deploy', '["docker"]'),
                (2, 2, 1, ?, 'root', NULL)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_sessions (id, server_id, server_name, user_id, user_name, created_at, started_at, ended_at, end_reason, recording_purged, login_hash, linux_user)
         VALUES (1, 1, 'Produksi 1', 2, 'Budi Ops', ?, ?, NULL, NULL, 0, ?, 'deploy'),
                (2, 2, 'Lama', 1, 'Admin Tim', ?, ?, ?, 'exit', 0, ?, 'root')`,
        now, iso, hash('l'),
        now - 10_000, iso, iso, hash('m'),
      )
      sql.exec(
        `INSERT INTO srv_access_log (id, server_id, server_name, action, user_name, actor_name, linux_user, at)
         VALUES (1, 1, 'Produksi 1', 'grant', 'Budi Ops', 'Admin Tim', 'deploy', ?),
                (2, 1, 'Produksi 1', 'change', 'Budi Ops', 'Admin Tim', 'deploy', ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_agent_updates (id, server_id, server_name, actor_name, from_version, to_version, status, error, started_at, finished_at)
         VALUES (1, 1, 'Produksi 1', 'Admin Tim', '0.2.0', '0.3.0', 'succeeded', NULL, ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO alr_log (id, created_at, kind, server_id, server_name, status, error)
         VALUES (1, ?, 'down', 1, 'Produksi 1', 'sent', NULL)`,
        iso,
      )

      const before = Object.fromEntries(
        SEEDED_TABLES.filter(t => !['srv_history_deletions', 'srv_recording_deletes'].includes(t.name))
          .map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]),
      )

      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const projectTables = projectTablesIn(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      return { beforeMigrations, afterMigrations, projectTables, before, after }
    })

    expect(result.projectTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('srv_') || name.startsWith('alr_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(migrations.map(m => m.name).filter(name => !(V040_NEW_MIGRATIONS as readonly string[]).includes(name))))
    expect(result.beforeMigrations.length).toBe(migrations.length - V040_NEW_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(V040_NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      if (name === 'srv_servers') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(row => ({ ...row, pending_secret_hash: null })))
      } else if (name === 'srv_history_deletions' || name === 'srv_recording_deletes') {
        expect(result.after[name], name).toEqual([])
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
  })
})

describe('upgrade from server-manager/v0.4.1 to 0.5.0', () => {
  it('keeps every row across all data-holding tables and adds history deletion and R2 queue tables', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_225_600_000
      const iso = '2027-01-01T00:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by server-manager/v0.4.1.
      sql.exec('DROP TABLE srv_recording_deletes')
      sql.exec('DROP TABLE srv_history_deletions')
      for (const name of V041_NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Tim', '', 1, ''),
                (2, 'budi', 'pbkdf2$budi', 'member', 0, 1, ?, 'Budi Ops', '', 1, 'budi@contoh.id')`,
        iso, iso,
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
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-789', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('d'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('budi@contoh.id', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('siti@contoh.id', 2)")
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
         VALUES (1, 1, 'https://contoh.id/client', 'https://srv.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?, 'Token 1')`,
        hash('c'), hash('u'), now, now + 60_000, now + 120_000, now,
      )
      sql.exec(
        `INSERT INTO srv_servers (id, name, secret_hash, pending_secret_hash, online, last_seen, hostname, os, arch, agent_version, created_at)
         VALUES (1, 'Produksi 1', ?, ?, 1, ?, 'prod-1', 'Ubuntu 24.04', 'amd64', '0.3.0', ?),
                (2, 'Lama', ?, NULL, 1, ?, 'lama-1', 'Debian 12', 'amd64', '0.2.0', ?)`,
        hash('s'), hash('p'), iso, iso,
        hash('t'), iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_grants (server_id, user_id, granted_by, created_at, linux_user, privileged_groups)
         VALUES (1, 2, 1, ?, 'deploy', '["docker"]'),
                (2, 2, 1, ?, 'root', NULL)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_sessions (id, server_id, server_name, user_id, user_name, created_at, started_at, ended_at, end_reason, recording_purged, login_hash, linux_user)
         VALUES (1, 1, 'Produksi 1', 2, 'Budi Ops', ?, ?, NULL, NULL, 0, ?, 'deploy'),
                (2, 2, 'Lama', 1, 'Admin Tim', ?, ?, ?, 'exit', 0, ?, 'root'),
                (3, NULL, 'Terhapus', 2, 'Budi Ops', ?, ?, ?, 'closed', 0, NULL, 'root')`,
        now, iso, hash('l'),
        now - 10_000, iso, iso, hash('m'),
        now - 20_000, iso, iso,
      )
      sql.exec(
        `INSERT INTO srv_access_log (id, server_id, server_name, action, user_name, actor_name, linux_user, at)
         VALUES (1, 1, 'Produksi 1', 'grant', 'Budi Ops', 'Admin Tim', 'deploy', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO srv_agent_updates (id, server_id, server_name, actor_name, from_version, to_version, status, error, started_at, finished_at)
         VALUES (1, 1, 'Produksi 1', 'Admin Tim', '0.2.0', '0.3.0', 'succeeded', NULL, ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO alr_log (id, created_at, kind, server_id, server_name, status, error)
         VALUES (1, ?, 'down', 1, 'Produksi 1', 'sent', NULL)`,
        iso,
      )

      const before = Object.fromEntries(
        SEEDED_TABLES.filter(t => !['srv_history_deletions', 'srv_recording_deletes'].includes(t.name))
          .map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]),
      )

      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const projectTables = projectTablesIn(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Prove new tables accept valid rows.
      sql.exec(
        `INSERT INTO srv_history_deletions (server_id, server_name, actor_name, at, kind, range_days, deleted_count, target_user_name, target_started_at)
         VALUES (1, 'Produksi 1', 'Admin Tim', ?, 'bulk', 30, 5, NULL, NULL)`,
        iso,
      )
      sql.exec(
        `INSERT INTO srv_recording_deletes (session_id, queued_at, attempts, next_at, clean_after, last_error)
         VALUES (999, ?, 0, ?, NULL, NULL)`,
        now, now,
      )
      const deletionsCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM srv_history_deletions').one().n
      const queueCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM srv_recording_deletes').one().n

      return { beforeMigrations, afterMigrations, projectTables, before, after, deletionsCount, queueCount }
    })

    expect(result.projectTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('srv_') || name.startsWith('alr_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(migrations.map(m => m.name).filter(name => !(V041_NEW_MIGRATIONS as readonly string[]).includes(name))))
    expect(result.beforeMigrations.length).toBe(migrations.length - V041_NEW_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(result.afterMigrations.slice(result.beforeMigrations.length)).toEqual([...V041_NEW_MIGRATIONS])

    for (const { name } of SEEDED_TABLES) {
      if (name === 'srv_history_deletions' || name === 'srv_recording_deletes') {
        expect(result.after[name], name).toEqual([])
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.deletionsCount).toBe(1)
    expect(result.queueCount).toBe(1)
  })
})

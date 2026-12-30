// Upgrade check: rewinds a fresh database to the exact schema of flowkit/v0.1.0, fills accounts,
// settings, MCP grants/tokens, starter data tables, and ALL Flowkit tables, applies the migrations
// added for 0.1.1, and verifies every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0003_native_clients',
  'mcp_0004_token_names',
] as const

const V010_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'flowkit_0001_init',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  '0002_notes',
  '0004_settings',
] as const

const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'mcp_access_tokens', orderBy: 'token_hash' },
  { name: 'flowkit_folders', orderBy: 'id' },
  { name: 'flowkit_connections', orderBy: 'id' },
  { name: 'flowkit_flows', orderBy: 'id' },
  { name: 'flowkit_steps', orderBy: 'id' },
  { name: 'flowkit_executions', orderBy: 'id' },
  { name: 'flowkit_execution_steps', orderBy: 'id' },
  { name: 'flowkit_jobs', orderBy: 'id' },
  { name: 'flowkit_poll_seen', orderBy: 'step_id, item_key' },
  { name: 'flowkit_datastore', orderBy: 'user_id, key' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const normalizeValue = (value: SqlStorageValue): unknown =>
  value instanceof ArrayBuffer ? Array.from(new Uint8Array(value)) : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, normalizeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from flowkit/v0.1.0 to 0.1.1', () => {
  it('keeps every account, setting, MCP row, and Flowkit row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_766_000_000_000
      const fp = 'a'.repeat(64)
      const tokenHash = 'b'.repeat(64)
      const recoveryHash = 'c'.repeat(64)

      // Rewind a fresh database to the exact schema created by flowkit/v0.1.0.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('DROP TABLE mcp_native_clients')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      // Accounts (admin and member), Google identity, used recovery code, brand asset, and settings.
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email) VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, '2026-12-01T00:00:00.000Z', 'Admin Flowkit', '', 1, 'admin@example.com')",
      )
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email) VALUES (2, 'budi', 'pbkdf2$budi', 'member', 0, 1, '2026-12-01T01:00:00.000Z', 'Budi Santoso', 'https://lh3.googleusercontent.com/a/example', 0, 'budi@example.com')",
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-budi', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', recoveryHash, now)
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', ?, 1)",
        new Uint8Array([137, 80, 78, 71]),
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Flowkit Utama\"', '2026-12-02T00:00:00.000Z', 1)",
      )

      // MCP grant (without `name` column, matching 0.1.0) and access token.
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://flowkit.example/mcp', 'mcp:read mcp:write', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )
      sql.exec(
        'INSERT INTO mcp_access_tokens (token_hash, grant_id, expires_at) VALUES (?, 1, ?)',
        tokenHash, now + 60_000,
      )

      // Every Flowkit table.
      sql.exec("INSERT INTO flowkit_folders (id, user_id, name, created_at) VALUES (1, 1, 'Notifikasi', ?)", now)
      sql.exec(
        `INSERT INTO flowkit_connections (id, user_id, app_key, name, credentials_enc, meta_json, created_at, updated_at)
         VALUES (1, 1, 'telegram', 'Bot Utama', 'enc:v1:telegram', '{"bot":"***1234"}', ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO flowkit_flows (id, user_id, folder_id, name, status, hook_token, hook_secret_enc, created_at, updated_at)
         VALUES (1, 1, 1, 'Alert Order Baru', 'active', 'wh_0123456789abcdef0123456789abcdef', 'enc:v1:secret', ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO flowkit_steps (id, flow_id, position, type, app_key, action_key, name, connection_id, parameters_json, last_test_json, created_at, updated_at)
         VALUES (1, 1, 0, 'trigger', 'rss', 'newFeedItem', 'Pantau RSS', NULL, '{"feedUrl":"https://blog.example.com/rss.xml"}', '{"title":"Hello"}', ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO flowkit_steps (id, flow_id, position, type, app_key, action_key, name, connection_id, parameters_json, last_test_json, created_at, updated_at)
         VALUES (2, 1, 1, 'action', 'telegram', 'sendMessage', 'Kirim Telegram', 1, '{"chatId":"123","text":"{{trigger.title}}"}', NULL, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO flowkit_executions (id, flow_id, user_id, status, trigger_source, started_at, finished_at, error)
         VALUES (1, 1, 1, 'succeeded', 'poll', ?, ?, NULL)`,
        now, now + 500,
      )
      sql.exec(
        `INSERT INTO flowkit_execution_steps (id, execution_id, step_id, position, app_key, action_key, status, input_json, output_json, error, started_at, finished_at)
         VALUES (1, 1, 2, 1, 'telegram', 'sendMessage', 'succeeded', '{"chatId":"123"}', '{"ok":true}', NULL, ?, ?)`,
        now + 100, now + 450,
      )
      sql.exec(
        `INSERT INTO flowkit_jobs (id, kind, flow_id, execution_id, step_id, payload_json, status, attempts, run_at, claimed_at, last_error, created_at)
         VALUES (1, 'poll_tick', 1, NULL, 1, '{}', 'pending', 0, ?, NULL, NULL, ?)`,
        now + 60_000, now,
      )
      sql.exec(
        "INSERT INTO flowkit_poll_seen (step_id, item_key, seen_at) VALUES (1, 'https://blog.example.com/post-1', ?)",
        now,
      )
      sql.exec(
        `INSERT INTO flowkit_datastore (user_id, key, value_json, updated_at)
         VALUES (1, 'last_order_id', '42', ?)`,
        now,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.1.0 -> 0.1.1, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails') ? readRows(sql, 'auth_verified_emails', 'email, user_id').length : -1,
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
        mcp_native_clients: hasTable(sql, 'mcp_native_clients') ? readRows(sql, 'mcp_native_clients', 'client_id').length : -1,
      }

      return { beforeMigrations, afterMigrations, before, after, newTables }
    })

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V010_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V010_MIGRATIONS.length)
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
    expect(result.newTables).toEqual({
      auth_verified_emails: 0,
      auth_google_waiting: 0,
      mcp_native_clients: 0,
    })
  })
})

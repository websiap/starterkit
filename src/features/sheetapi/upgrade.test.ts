// Upgrade check: rewinds a fresh database to the exact schema of sheetapi/v0.2.2, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every SheetAPI table
// that keeps data, applies the migration added for 0.2.3, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from '@/features/mcp/tokens'
import { encryptSecret } from '@/features/settings/crypto'
import { applyMigrations, migrations } from '@/server/migrations'
import { authorize, getApiDetail } from './server'
import { googleSetting } from './settings'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V022_MIGRATIONS = [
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
  'sheetapi_0001_init',
  'sheetapi_0002_apis',
] as const

// Every table that keeps data in SheetAPI (plus mcp_grants, altered by mcp_0004_token_names even though mcp is disabled,
// and sheetapi_usage_daily, which is rowless for backups but stores the app's 30-day usage counts).
// Excludes short-lived operational tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'sheetapi_apis', orderBy: 'id' },
  { name: 'sheetapi_usage_daily', orderBy: 'api_id, day_utc' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const sheetapiTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'sheetapi_%' ORDER BY name")
    .toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from sheetapi/v0.2.2 to 0.2.3', () => {
  it('keeps every account, setting, starter row, API, key hash, permission, and usage count intact', async () => {
    const connection = {
      revision: 'rev-v022',
      credentials: { client_email: 'sheetapi@example.iam.gserviceaccount.com', project_id: 'sheetapi-proj', private_key: 'test-private-key' },
    }
    const encryptedGoogle = await encryptSecret(env.SETTINGS_KEY, googleSetting, JSON.stringify(connection))
    const activeKey = `shapi_${'A'.repeat(43)}`
    const readOnlyKey = `shapi_${'B'.repeat(43)}`
    const activeKeyHash = await sha256Hex(activeKey)
    const readOnlyKeyHash = await sha256Hex(readOnlyKey)
    const now = 1_798_704_000_000 // 2026-12-31T08:00:00.000Z
    const iso = '2026-12-20T00:00:00.000Z'
    const unix = 1_797_724_800
    const hash = (char: string) => char.repeat(64)

    const result = await inFreshDb(async storage => {
      const sql = storage.sql

      // Rewind a fresh database to the exact schema created by sheetapi/v0.2.2.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const sheetapiTables = sheetapiTablesIn(sql)

      // Accounts (admin, member, and a waiting Google-only member).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin SheetAPI', '', 1, 'admin@example.test'),
                (2, 'staf', 'pbkdf2$staf', 'member', 0, 1, ?, 'Staf', 'https://lh3.googleusercontent.com/a/example', 0, 'staf@example.test'),
                (3, 'menunggu', '!no-password', 'member', 0, 1, ?, 'Pengguna Baru', '', 1, 'menunggu@example.test')`,
        iso, iso, iso,
      )

      // Settings: site title, SheetAPI timezone offset, and encrypted Google Service Account credentials.
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"SheetAPI Kantor"', ?, 1),
                ('sheetapi.tzOffset', '8', ?, 1),
                (?, ?, ?, 1)`,
        iso, iso, googleSetting, JSON.stringify(encryptedGoogle), iso,
      )

      // Starter auth & brand data tables, plus an older mcp_grants row.
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-2', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('1'), now)
      sql.exec(
        `INSERT INTO auth_verified_emails (email, user_id, google)
         VALUES ('admin@example.test', 1, 0),
                ('staf@example.test', 2, 1)`,
      )
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('menunggu@example.test', 3)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://sheetapi.example.test/mcp', 'account:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('a'), hash('b'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // SheetAPI APIs: one read/write keyed API, one public read-only API, and one inactive API.
      sql.exec(
        `INSERT INTO sheetapi_apis (id, spreadsheet_id, name, active, public_read, can_read, can_search, can_create, can_update, can_delete, key_hash, created_at, updated_at)
         VALUES ('api-orders', 'sheet-orders-1', 'Pesanan', 1, 0, 1, 1, 1, 1, 1, ?, ?, ?),
                ('api-catalog', 'sheet-catalog-2', 'Katalog Publik', 1, 1, 1, 1, 0, 0, 0, ?, ?, ?),
                ('api-paused', 'sheet-paused-3', 'Arsip', 0, 0, 1, 0, 0, 0, 0, ?, ?, ?)`,
        activeKeyHash, unix, unix, readOnlyKeyHash, unix, unix, hash('f'), unix, unix,
      )

      // SheetAPI daily usage counts (across December 2026, ending on the last day of the year).
      sql.exec(
        `INSERT INTO sheetapi_usage_daily (api_id, day_utc, request_count)
         VALUES ('api-orders', '2026-12-02', 12),
                ('api-orders', '2026-12-30', 45),
                ('api-orders', '2026-12-31', 7),
                ('api-catalog', '2026-12-31', 19)`,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migration from 0.2.2 -> 0.2.3, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Verify old API keys, permissions, encrypted Google credentials, and usage counts still work after upgrade.
      const authActiveWrite = await authorize(storage, env, 'api-orders', 'update', activeKey)
      const authActiveWrongKey = await authorize(storage, env, 'api-orders', 'read', readOnlyKey)
      const authPublicRead = await authorize(storage, env, 'api-catalog', 'read', null)
      const authPublicWriteDenied = await authorize(storage, env, 'api-catalog', 'create', readOnlyKey)
      const authPaused = await authorize(storage, env, 'api-paused', 'read', activeKey)
      const detail = getApiDetail(sql, 'api-orders', now)

      return {
        beforeMigrations,
        beforeMcpGrantHasName,
        afterMigrations,
        afterMcpGrantHasName,
        sheetapiTables,
        before,
        after,
        authActiveWrite,
        authActiveWrongKey,
        authPublicRead,
        authPublicWriteDenied,
        authPaused,
        detail,
      }
    })

    // Guard against forgetting a sheetapi table when a future migration adds one.
    expect(result.sheetapiTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('sheetapi_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V022_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V022_MIGRATIONS.length)
    expect(result.beforeMcpGrantHasName).toBe(false)

    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))
    expect(result.afterMcpGrantHasName).toBe(true)

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }

    expect(result.authActiveWrite).toMatchObject({
      spreadsheetId: 'sheet-orders-1',
      connection,
      publicRead: false,
      permissions: { read: true, search: true, create: true, update: true, delete: true },
    })
    expect(result.authActiveWrongKey).toEqual({ status: 401 })
    expect(result.authPublicRead).toMatchObject({
      spreadsheetId: 'sheet-catalog-2',
      connection,
      publicRead: true,
      permissions: { read: true, search: true, create: false, update: false, delete: false },
    })
    expect(result.authPublicWriteDenied).toEqual({ status: 403 })
    expect(result.authPaused).toEqual({ status: 404 })
    expect(result.detail?.usage.length).toBe(30)
    expect(result.detail?.usage.find(entry => entry.day === '2026-12-02')?.count).toBe(12)
    expect(result.detail?.usage.find(entry => entry.day === '2026-12-30')?.count).toBe(45)
    expect(result.detail?.usage.find(entry => entry.day === '2026-12-31')?.count).toBe(7)
    expect(result.detail?.usage.reduce((sum, entry) => sum + entry.count, 0)).toBe(64)
  })
})

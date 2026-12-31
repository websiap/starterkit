// Upgrade check: rewinds a fresh database to the exact schema of ulaslink/v0.1.1, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters), and every UlasLink table that keeps data, applies
// the migration added for 0.1.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = ['mcp_0004_token_names'] as const

const V011_MIGRATIONS = [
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
  'ulaslink_0001_accounts',
  'ulaslink_0002_businesses',
] as const

// Every table that keeps data in ulaslink (all active plugins, plus mcp_grants which mcp_0004_token_names alters).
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
  { name: 'auth_tokens', orderBy: 'id' },
  { name: 'businesses', orderBy: 'id' },
  { name: 'scan_events', orderBy: 'id' },
] as const

const ROWLESS_TABLES = new Set([
  'auth_sessions',
  'auth_attempts',
  'auth_google_flows',
  'backup_export_codes',
  'mail_outbox',
  'mcp_access_tokens',
  'mcp_refresh_tokens',
  'mcp_consents',
  'mcp_codes',
  'mcp_native_clients',
])

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasColumn = (sql: SqlStorage, table: string, column: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().some(col => col.name === column)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from ulaslink/v0.1.1 to 0.1.2', () => {
  it('keeps every account, setting, starter row, and UlasLink row intact when applying mcp_0004_token_names', async () => {
    const now = Date.parse('2026-12-30T10:00:00.000Z')
    const iso = '2026-12-30T10:00:00.000Z'
    const hex64 = (char: string) => char.repeat(64)

    const result = await inFreshDb(storage => {
      const sql = storage.sql
      applyMigrations(storage)

      // Rewind the fresh HEAD schema to the exact schema of ulaslink/v0.1.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      sql.exec("DELETE FROM _migrations WHERE name = 'mcp_0004_token_names'")

      const beforeMigrations = recorded(sql)
      const beforeHasName = hasColumn(sql, 'mcp_grants', 'name')
      const allPersistentTables = sql.exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_migrations', 'notes') ORDER BY name",
      ).toArray().map(row => row.name).filter(name => !ROWLESS_TABLES.has(name))

      // Accounts: one Super admin and two Pemilik (one active, one awaiting activation).
      sql.exec(
        `INSERT INTO users (id, username, email, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES
           (1, '00000000-0000-0000-0000-000000000001', 'admin@example.test', 'pbkdf2$100000$salt$hash', 'admin', 0, 1, ?, 'Super Admin', '', 1, 'admin@example.test'),
           (2, '00000000-0000-0000-0000-000000000002', 'pemilik1@example.test', 'pbkdf2$100000$salt$hash', 'member', 0, 1, ?, 'Pemilik Kopi', '', 1, 'pemilik1@example.test'),
           (3, '00000000-0000-0000-0000-000000000003', 'pemilik2@example.test', 'pbkdf2$100000$salt$hash', 'member', 1, 1, ?, '', '', 0, '')`,
        iso, iso, iso,
      )

      // Settings across site, card shop, integrations, auth, and MCP.
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
           ('site.title', '"Ulasan Kita"', ?, 1),
           ('ulaslink.tokopediaUrl', '"https://www.tokopedia.com/ulasan-kita"', ?, 1),
           ('ulaslink.shopeeUrl', '"https://shopee.co.id/ulasan-kita"', ?, 1),
           ('ulaslink.cardPrice', '"Rp49.000"', ?, 1),
           ('ulaslink.googleMapsApiKey', '"AIzaSyTestKey0123456789"', ?, 1),
           ('mcp.enabled', 'true', ?, 1),
           ('auth.confirmAdminChanges', 'true', ?, 1)`,
        iso, iso, iso, iso, iso, iso, iso,
      )

      // Starter auth persistent tables.
      sql.exec(
        "INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-1', 2)",
      )
      sql.exec(
        'INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)',
        hex64('a'), now - 60_000,
      )
      sql.exec(
        "INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('pemilik1@example.test', 2, 1)",
      )
      sql.exec(
        "INSERT INTO auth_google_waiting (email, user_id) VALUES ('pemilik2@example.test', 3)",
      )

      // Brand asset.
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo', 'image/png', ?, 1)",
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      )

      // Existing MCP grants (an OAuth grant and a manual token grant, before mcp_0004_token_names added `name`).
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES
           (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://ulaslink.example.test/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
           (2, 2, 'manual-token', 'https://ulaslink.example.test/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hex64('b'), hex64('c'), now - 86_400_000, now + 6 * 86_400_000, now + 29 * 86_400_000, now - 3_600_000,
        hex64('d'), hex64('e'), now - 3_600_000, now + 29 * 86_400_000, now + 29 * 86_400_000, now - 3_600_000,
      )

      // UlasLink activation/reset tokens.
      sql.exec(
        `INSERT INTO auth_tokens (id, user_id, token_hash, purpose, expires_at, used_at, created_at)
         VALUES
           ('tok-1', 3, ?, 'activation', ?, NULL, ?),
           ('tok-2', 2, ?, 'reset', ?, ?, ?)`,
        hex64('1'), now + 86_400_000, now,
        hex64('2'), now + 86_400_000, now - 1_000, now - 3_600_000,
      )

      // UlasLink businesses: one direct Google with a printed QR code, one with review gating and website.
      sql.exec(
        `INSERT INTO businesses (id, slug, name, google_review_url, rating_threshold, gating_enabled, owner_id, whatsapp_contact, website, qr_code, created_at)
         VALUES
           ('biz-1', 'kopi-sore', 'Kopi Sore', 'https://g.page/r/kopi-sore/review', 4, 0, 2, '6281234567890', NULL, 'qr123456.sig123456', ?),
           ('biz-2', 'salon-rapi', 'Salon Rapi', 'https://search.google.com/local/writereview?placeid=ChIJTest', 5, 1, 3, '6281111222233', 'https://salonrapi.example.test', NULL, ?)`,
        iso, iso,
      )

      // UlasLink scan events.
      sql.exec(
        `INSERT INTO scan_events (id, business_id, created_at) VALUES
           (1, 'biz-1', '2026-12-28T08:00:00.000Z'),
           (2, 'biz-1', '2026-12-29T09:15:00.000Z'),
           (3, 'biz-2', '2026-12-30T07:30:00.000Z')`,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the migration added for 0.1.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      return { beforeMigrations, beforeHasName, afterMigrations, allPersistentTables, before, after }
    })

    // Guard against missing any persistent table in this database.
    expect(result.allPersistentTables).toEqual(SEEDED_TABLES.map(table => table.name).sort())
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V011_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V011_MIGRATIONS.length)
    expect(result.beforeHasName).toBe(false)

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
  })
})

// Upgrade check: rewinds a fresh database to the exact schema of infaqlink/v0.1.1, fills accounts, settings, starter
// tables (including mcp_grants, altered by mcp_0004_token_names), and every infaqlink data table, applies the migration
// added for 0.1.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { plugins } from '@/server/plugins'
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
  'infaqlink_0001_domain',
  'infaqlink_0002_archive',
  'infaqlink_0003_brand_base',
] as const

// Every table that keeps data in infaqlink (plus mcp_grants, altered by mcp_0004_token_names).
// Excludes short-lived rowless tables (except mcp_grants) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'links', orderBy: 'id' },
  { name: 'transactions', orderBy: 'id' },
  { name: 'payment_events', orderBy: 'id' },
  { name: 'vouchers', orderBy: 'code' },
  { name: 'gate_views', orderBy: 'day, link_id' },
  { name: 'audit_log', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const persistentTablesIn = (sql: SqlStorage) => {
  const rowless = new Set(plugins.all.flatMap(plugin => plugin.rowlessTables ?? []))
  const excluded = new Set([...rowless, '_migrations', 'notes'])
  return sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .toArray()
    .map(row => row.name)
    .filter(name => !excluded.has(name))
}

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from infaqlink/v0.1.1 to 0.1.2', () => {
  it('keeps every account, setting, starter row, and infaqlink row intact when applying the new migration', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const day = '2026-12-30'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by infaqlink/v0.1.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const persistentTables = persistentTablesIn(sql)

      // Starter accounts, settings, Google identities/waiting, recovery code, verified email, brand asset, and older MCP grants.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Takmir Utama', '', 1, 'admin@masjid.example'),
                (2, 'bendahara', 'pbkdf2$bendahara', 'member', 0, 1, ?, 'Siti Aminah', '', 1, 'siti@masjid.example'),
                (3, 'calon_google', '!google', 'member', 0, 1, ?, 'Budi Calon', '', 0, 'budi@masjid.example')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"InfaqLink Masjid"', ?, 1),
         ('auth.publicSignup', 'false', ?, 1),
         ('infaq.brand_base', 'legacy', ?, NULL),
         ('infaq.gate', '{"presets":[5000,10000,25000,100000],"minAmount":5000,"qrisExpiryMinutes":10,"popExpiryMinutes":60}', ?, 1),
         ('infaq.brand', '{"nameMain":"Masjid Al-Huda","nameAccent":"","homeUrl":"https://alhuda.example"}', ?, 1)`,
        iso, iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('siti@masjid.example', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('budi@masjid.example', 3)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 2,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://infaq.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (2, 1, 'manual', 'https://infaq.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
        hash('d'), hash('e'), now, now + 604_800_000, now + 604_800_000, now,
      )

      // Every infaqlink domain table: active and archived materials, transactions across flows/statuses, events, vouchers, views, audit.
      sql.exec(
        `INSERT INTO links (id, title, url, active, created_at, updated_at)
         VALUES ('kajian-subuh', 'Kajian Subuh', 'https://alhuda.example/kajian-subuh', 1, ?, ?),
                ('arsip-ramadhan', 'Arsip Ramadhan', 'https://alhuda.example/ramadhan', 0, ?, ?)`,
        now - 86_400_000, now - 86_400_000, now - 172_800_000, now - 3_600_000,
      )
      sql.exec(
        `INSERT INTO transactions (id, link_id, target_url, amount, flow, status, reference, payment_code, qr_string, voucher_code, created_at, expires_at, paid_at, updated_at, ip_masked, country, city, region, archived_at)
         VALUES ('INF-001', 'kajian-subuh', 'https://alhuda.example/kajian-subuh', 25000, 'qris', 'paid', 'REF-QRIS-1', 'SP', '000201010212QR', NULL, ?, ?, ?, ?, '103.1.xxx.xxx', 'ID', 'Jakarta', 'JK', NULL),
                ('INF-002', 'kajian-subuh', 'https://alhuda.example/kajian-subuh', 50000, 'pop', 'pending', 'REF-POP-2', '', '', NULL, ?, ?, NULL, ?, '103.2.xxx.xxx', 'ID', 'Bandung', 'JB', NULL),
                ('INF-003', 'arsip-ramadhan', 'https://alhuda.example/ramadhan', 10000, 'qris', 'expired', 'REF-QRIS-3', 'SP', '000201010212EX', NULL, ?, ?, NULL, ?, NULL, NULL, NULL, NULL, ?),
                ('INF-004', 'kajian-subuh', 'https://alhuda.example/kajian-subuh', 10000, 'voucher', 'paid', 'VOUCHER-INF-004', 'VOUCHER', '', 'JAMAAH10', ?, ?, ?, ?, '103.3.xxx.xxx', 'ID', 'Surabaya', 'JI', NULL)`,
        now - 7_200_000, now - 6_600_000, now - 7_000_000, now - 7_000_000,
        now - 600_000, now + 3_000_000, now - 600_000,
        now - 86_400_000, now - 85_800_000, now - 80_000_000, now - 3_600_000,
        now - 1_800_000, now - 1_800_000, now - 1_800_000, now - 1_800_000,
      )
      sql.exec(
        `INSERT INTO payment_events (id, transaction_id, at, source, status_from, status_to, note, raw)
         VALUES (1, 'INF-001', ?, 'create', NULL, 'pending', 'QRIS dibuat', '{"statusCode":"00"}'),
                (2, 'INF-001', ?, 'webhook', 'pending', 'paid', 'Callback Duitku', '{"resultCode":"00"}'),
                (3, 'INF-003', ?, 'expiry', 'pending', 'expired', 'Melewati batas waktu', NULL)`,
        now - 7_200_000, now - 7_000_000, now - 85_800_000,
      )
      sql.exec(
        `INSERT INTO vouchers (code, label, max_uses, used, active, created_at)
         VALUES ('JAMAAH10', 'Gratis kajian', 10, 1, 1, ?),
                ('LAMA', 'Voucher lama', 5, 5, 0, ?)`,
        now - 86_400_000, now - 172_800_000,
      )
      sql.exec(
        `INSERT INTO gate_views (day, link_id, views)
         VALUES (?, '', 12),
                (?, 'kajian-subuh', 34)`,
        day, day,
      )
      sql.exec(
        `INSERT INTO audit_log (id, at, admin_id, event, detail)
         VALUES (1, ?, 1, 'link.create', 'kajian-subuh'),
                (2, ?, 1, 'voucher.create', 'JAMAAH10')`,
        now - 86_400_000, now - 86_000_000,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migration from 0.1.1 -> 0.1.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Verify the CHECK constraint on mcp_grants.name after upgrade.
      const maxName = 'a'.repeat(60)
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
         VALUES (3, 1, 'manual', 'https://infaq.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?, ?)`,
        hash('f'), hash('g'), now, now + 604_800_000, now + 604_800_000, now, maxName,
      )
      let rejectedTooLong = false
      try {
        sql.exec(
          `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
           VALUES (4, 1, 'manual', 'https://infaq.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?, ?)`,
          hash('h'), hash('i'), now, now + 604_800_000, now + 604_800_000, now, maxName + 'x',
        )
      } catch {
        rejectedTooLong = true
      }

      return {
        beforeMigrations,
        afterMigrations,
        beforeMcpGrantHasName,
        afterMcpGrantHasName,
        persistentTables,
        before,
        after,
        rejectedTooLong,
      }
    })

    // Ensure SEEDED_TABLES covers every persistent table in the database (plus mcp_grants).
    const expectedPersistent = SEEDED_TABLES.map(t => t.name).filter(name => name !== 'mcp_grants').sort()
    expect(result.persistentTables).toEqual(expectedPersistent)

    expect(result.beforeMcpGrantHasName).toBe(false)
    expect(result.afterMcpGrantHasName).toBe(true)
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V011_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V011_MIGRATIONS.length)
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
    expect(result.rejectedTooLong).toBe(true)
  })
})

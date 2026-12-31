// Upgrade check: rewinds a fresh database to the exact schema of pintaslink/v0.1.3, fills accounts, settings, starter
// data tables (plus mcp_grants, altered by mcp_0004_token_names), and every pintaslink table, applies the migration
// added for 0.1.4, and proves every old row, link redirect, QR code, and visit count stay intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { call } from '../../../tests/helpers'
import { getLink, resolve } from './links'
import { qrContent } from './qr'
import { readStats } from './stats'

const NEW_MIGRATIONS = ['mcp_0004_token_names'] as const

const V013_MIGRATIONS = [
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
  'pintaslink_0001_links',
  'pintaslink_0002_visits',
] as const

// Every table that keeps data in pintaslink (plus mcp_grants, altered by mcp_0004_token_names).
// Excludes disabled notes and short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows,
// backup_export_codes, mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes,
// mcp_native_clients).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'pintaslink_links', orderBy: 'id' },
  { name: 'pintaslink_tags', orderBy: 'link_id, tag' },
  { name: 'pintaslink_visits', orderBy: 'id' },
  { name: 'pintaslink_daily', orderBy: 'link_id, day' },
  { name: 'pintaslink_breakdown', orderBy: 'link_id, day, dimension, value' },
  { name: 'pintaslink_rollup', orderBy: 'id' },
]

const PINTASLINK_TABLES = SEEDED_TABLES.map(table => table.name).filter(name => name.startsWith('pintaslink_')).sort()
const EXCLUDED_TABLES = new Set([
  '_migrations',
  'notes',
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

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const appTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

function rewindToV013(sql: SqlStorage) {
  sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
  for (const name of NEW_MIGRATIONS) {
    sql.exec('DELETE FROM _migrations WHERE name = ?', name)
  }
}

describe('upgrade from pintaslink/v0.1.3 to 0.1.4', () => {
  it('keeps every account, setting, starter row, link, QR style, and visit row intact', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-26T10:00:00.000Z'
      const closedDay = '2026-12-25'
      const rawDay = '2026-12-26'
      const hash = (ch: string) => ch.repeat(64)

      rewindToV013(sql)

      const beforeMigrations = recorded(sql)
      const mcpHadNameBefore = columnNames(sql, 'mcp_grants').includes('name')
      const allTables = appTablesIn(sql)

      // Starter accounts, settings, Google identity, recovery code, verified email, waiting Google member, brand asset, MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Pemilik Link', '', 1, ''),
                (2, 'anggota', 'pbkdf2$anggota', 'member', 0, 1, ?, 'Anggota Satu', '', 1, 'anggota@contoh.id'),
                (3, 'menunggu', '!', 'member', 0, 1, ?, 'Calon Google', '', 1, 'calon@contoh.id')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"PintasLink Saya"', ?, 1),
         ('pintaslink.baseUrl', '"https://go.contoh.id"', ?, 1),
         ('pintaslink.timezone', '"Asia/Jakarta"', ?, 1),
         ('auth.publicSignup', 'true', ?, 1),
         ('mcp.enabled', 'true', ?, 1)`,
        iso, iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('anggota@contoh.id', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('calon@contoh.id', 3)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 2,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://go.contoh.id/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // PintasLink data: active, archived, off, and deleted tombstone links, tags, raw visits, daily rollup, breakdowns, rollup cursor.
      const qrStyle = JSON.stringify({ fg: '#112233', bg: '#ffffff', margin: 4, ecc: 'Q' })
      sql.exec(
        `INSERT INTO pintaslink_links (id, code, destination, title, state, qr_style, created_at, updated_at, deleted_at) VALUES
         (1, 'promo-lama', 'https://contoh.id/tujuan-lama', 'Promo Lama', 'active', ?, ?, ?, NULL),
         (2, 'arsip-lama', 'https://contoh.id/arsip', 'Arsip Lama', 'archived', '{}', ?, ?, NULL),
         (3, 'mati-lama', 'https://contoh.id/mati', 'Mati Lama', 'off', '{}', ?, ?, NULL),
         (4, 'hapus-lama', '', '', 'off', '{}', ?, ?, ?)`,
        qrStyle, iso, iso, iso, iso, iso, iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO pintaslink_tags (link_id, tag) VALUES (1, 'Promo'), (1, 'QR'), (2, 'Arsip')")
      sql.exec(
        `INSERT INTO pintaslink_visits (id, link_id, at, day, qr, visitor, country, city, device, browser, referrer) VALUES
         (1, 1, ?, ?, 0, '0123456789abcdef', 'ID', 'Jakarta', 'Android', 'Chrome', 'instagram.com'),
         (2, 1, ?, ?, 1, 'fedcba9876543210', 'ID', 'Bandung', 'iPhone', 'Safari', ''),
         (3, 1, ?, ?, 0, 'aaaabbbbccccdddd', 'ID', 'Surabaya', 'Android', 'Chrome', 'whatsapp.com')`,
        now - 86_400_000, closedDay,
        now - 86_400_000 + 60_000, closedDay,
        now, rawDay,
      )
      sql.exec(
        `INSERT INTO pintaslink_daily (link_id, day, clicks, scans, visitors) VALUES
         (1, ?, 1, 1, 2),
         (1, ?, 1, 0, 0)`,
        closedDay, rawDay,
      )
      sql.exec(
        `INSERT INTO pintaslink_breakdown (link_id, day, dimension, value, visits) VALUES
         (1, ?, 'country', 'ID', 2),
         (1, ?, 'city', 'Jakarta', 1),
         (1, ?, 'city', 'Bandung', 1),
         (1, ?, 'device', 'Android', 1),
         (1, ?, 'device', 'iPhone', 1),
         (1, ?, 'browser', 'Chrome', 1),
         (1, ?, 'browser', 'Safari', 1),
         (1, ?, 'referrer', 'instagram.com', 1),
         (1, ?, 'referrer', '', 1)`,
        closedDay, closedDay, closedDay, closedDay, closedDay, closedDay, closedDay, closedDay, closedDay,
      )
      sql.exec('UPDATE pintaslink_rollup SET last_day = ?, last_id = 2 WHERE id = 1', closedDay)

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const linkBefore = getLink(sql, 1)
      const statsBefore = readStats(sql, 1, closedDay, rawDay, Date.parse('2026-12-26T12:00:00.000Z'))

      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const mcpHasNameAfter = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      return {
        allTables,
        beforeMigrations,
        afterMigrations,
        mcpHadNameBefore,
        mcpHasNameAfter,
        before,
        after,
        linkBefore,
        linkAfter: getLink(sql, 1),
        statsBefore,
        statsAfter: readStats(sql, 1, closedDay, rawDay, Date.parse('2026-12-26T12:00:00.000Z')),
        resolvedActive: resolve(sql, 'promo-lama'),
        resolvedArchived: resolve(sql, 'arsip-lama'),
        resolvedOff: resolve(sql, 'mati-lama'),
        resolvedDeleted: resolve(sql, 'hapus-lama'),
      }
    })

    // Cover every pintaslink table and every non-excluded table in the schema.
    expect(result.allTables.filter(name => name.startsWith('pintaslink_'))).toEqual(PINTASLINK_TABLES)
    expect(result.allTables.filter(name => !EXCLUDED_TABLES.has(name)).sort()).toEqual(SEEDED_TABLES.map(table => table.name).sort())

    // Migration sets match v0.1.3 before and HEAD after; existing order stays intact, rerun is a no-op.
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V013_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V013_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(migration => migration.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    expect(result.mcpHadNameBefore).toBe(false)
    expect(result.mcpHasNameAfter).toBe(true)

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }

    // Old link, QR style, QR payload, redirects, and visit stats remain unchanged.
    expect(result.linkAfter).toEqual(result.linkBefore)
    expect(result.linkAfter?.qr).toEqual({ fg: '#112233', bg: '#ffffff', margin: 4, ecc: 'Q' })
    expect(qrContent('https://go.contoh.id', result.linkAfter!.code)).toBe('https://go.contoh.id/promo-lama?q')
    expect(result.statsAfter).toEqual(result.statsBefore)
    expect(result.statsAfter?.totals).toEqual({ clicks: 2, scans: 1, visitors: 3 })
    expect(result.resolvedActive).toEqual({ id: 1, destination: 'https://contoh.id/tujuan-lama' })
    expect(result.resolvedArchived).toEqual({ id: 2, destination: 'https://contoh.id/arsip' })
    expect(result.resolvedOff).toBe('gone')
    expect(result.resolvedDeleted).toBe('gone')
  })

  it('redirects old short links after upgrade on GET and HEAD without counting HEAD', async () => {
    const iso = '2026-12-26T10:00:00.000Z'
    const agent = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36'
    await runInDurableObject(database(env), (_, state) => {
      rewindToV013(state.storage.sql)
      state.storage.sql.exec(
        `INSERT INTO pintaslink_links (id, code, destination, title, state, qr_style, created_at, updated_at, deleted_at)
         VALUES (1, 'promo-lama', 'https://contoh.id/tujuan-lama', 'Promo Lama', 'active', '{}', ?, ?, NULL)`,
        iso, iso,
      )
      applyMigrations(state.storage)
    })

    const head = await call('/promo-lama', { method: 'HEAD', headers: { 'User-Agent': agent } })
    expect([head.status, head.headers.get('Location'), head.headers.get('Cache-Control'), await head.text()])
      .toEqual([302, 'https://contoh.id/tujuan-lama', 'no-store', ''])
    await new Promise(resolve => setTimeout(resolve, 30))

    const afterHead = await runInDurableObject(database(env), (_, state) =>
      state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM pintaslink_visits').one().n)
    expect(afterHead).toBe(0)

    const get = await call('/promo-lama', { method: 'GET', headers: { 'User-Agent': agent } })
    expect([get.status, get.headers.get('Location'), get.headers.get('Cache-Control')])
      .toEqual([302, 'https://contoh.id/tujuan-lama', 'no-store'])
    await new Promise(resolve => setTimeout(resolve, 30))

    const afterGet = await runInDurableObject(database(env), (_, state) =>
      state.storage.sql.exec<{ clicks: number; scans: number }>('SELECT clicks, scans FROM pintaslink_daily WHERE link_id = 1').one())
    expect(afterGet).toEqual({ clicks: 1, scans: 0 })

    const scan = await call('/promo-lama?q', { method: 'GET', headers: { 'User-Agent': agent } })
    expect([scan.status, scan.headers.get('Location'), scan.headers.get('Cache-Control')])
      .toEqual([302, 'https://contoh.id/tujuan-lama', 'no-store'])
    await new Promise(resolve => setTimeout(resolve, 30))

    const afterScan = await runInDurableObject(database(env), (_, state) =>
      state.storage.sql.exec<{ clicks: number; scans: number }>('SELECT clicks, scans FROM pintaslink_daily WHERE link_id = 1').one())
    expect(afterScan).toEqual({ clicks: 1, scans: 1 })
  })
})

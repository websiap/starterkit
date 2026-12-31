// Upgrade check: rewinds a fresh database to the exact schema of cf-manager/v0.4.3, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every cf-manager data
// table across all five project plugins, applies the migrations added for 0.4.4, and proves every old row stays intact
// and the saved Cloudflare token still decrypts with CF_TOKEN_KEY.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { openToken, sealToken } from './crypto'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V043_MIGRATIONS = [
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
  'cf_0001_core',
  'cf_0002_sync_progress',
  'cfdns_0001_records',
  'cftunnel_0001_tunnels',
  'cfworkers_0001_workers',
  'cfworkers_0002_details',
  'cfanalytics_0001_usage',
] as const

// Every table that keeps data in cf-manager: starter tables (plus mcp_grants, altered by mcp_0004_token_names even
// though mcp is disabled) and all 13 project plugin data tables across cf, cfdns, cftunnel, cfworkers, and cfanalytics.
// Short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes, mail_outbox,
// mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes are excluded.
const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'cf_tokens', orderBy: 'id' },
  { name: 'cf_accounts', orderBy: 'account_id' },
  { name: 'cf_zones', orderBy: 'zone_id' },
  { name: 'cf_activity', orderBy: 'id' },
  { name: 'cfdns_records', orderBy: 'record_id' },
  { name: 'cfdns_worker_domains', orderBy: 'hostname' },
  { name: 'cftunnel_tunnels', orderBy: 'tunnel_id' },
  { name: 'cftunnel_routes', orderBy: 'tunnel_id, position' },
  { name: 'cfworkers_scripts', orderBy: 'account_id, name' },
  { name: 'cfworkers_domains', orderBy: 'hostname' },
  { name: 'cfworkers_routes', orderBy: 'route_id' },
  { name: 'cfworkers_subdomains', orderBy: 'account_id' },
  { name: 'cfanalytics_usage', orderBy: 'account_id' },
] as const

const PROJECT_TABLES = SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('cf'))

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const projectTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'cf%' ORDER BY name")
    .toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage, cfEnv: Cloudflare.Env) => R | Promise<R>) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage, env))
}

describe('upgrade from cf-manager/v0.4.3 to 0.4.4', () => {
  it('keeps every account, setting, starter row, project table row, and decryptable token intact when applying the new migration', async () => {
    const fakeToken = 'cf_fake_upgrade_token_0000000000001234'

    const result = await inFreshDb(async (storage, cfEnv) => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)
      const accId = '1'.repeat(32)
      const zoneId = '2'.repeat(32)
      const tunnelId = '3'.repeat(32)

      // Rewind a fresh database to the exact schema created by cf-manager/v0.4.3.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpHasName = columnNames(sql, 'mcp_grants').includes('name')
      const actualProjectTables = projectTablesIn(sql)

      // Seal a fake Cloudflare token using the Worker's CF_TOKEN_KEY before upgrading.
      const sealed = await sealToken(cfEnv, fakeToken)

      // Starter accounts, settings, Google login tables, recovery code, brand asset, and an older MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin CF', '', 1, 'admin@contoh.id'),
                (2, 'viewer1', 'no-password', 'member', 0, 1, ?, 'Google Pending', '', 1, 'google@contoh.id')`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"CF Manager"', ?, 1),
         ('cf.syncHours', '"6"', ?, 1),
         ('cf.syncParallel', '3', ?, 1),
         ('cf.tunnelAutoDns', 'true', ?, 1)`,
        iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 1)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('admin@contoh.id', 1, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('google@contoh.id', 2)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.id/client', 'https://cf.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // cf: tokens, accounts, zones, activity.
      sql.exec(
        `INSERT INTO cf_tokens (id, label, ciphertext, iv, last4, status, legacy, verified_at, created_at)
         VALUES (1, 'Akun Utama', ?, ?, ?, 'ok', 0, ?, ?)`,
        sealed.ciphertext, sealed.iv, fakeToken.slice(-4), iso, iso,
      )
      sql.exec(
        `INSERT INTO cf_accounts (account_id, token_id, name, perms, synced_at, sync_status, sync_error, queued, sync_progress)
         VALUES (?, 1, 'Akun Utama', ?, ?, 'ok', NULL, 0, NULL)`,
        accId, JSON.stringify(['zone', 'dns', 'tunnel', 'account', 'workers', 'routes', 'ci', 'analytics']), iso,
      )
      sql.exec(
        `INSERT INTO cf_zones (zone_id, account_id, name, status, plan)
         VALUES (?, ?, 'contoh.id', 'active', 'Free Website')`,
        zoneId, accId,
      )
      sql.exec(
        `INSERT INTO cf_activity (id, at, account_id, kind, action, target, before, after)
         VALUES (1, ?, ?, 'dns', 'Ubah record', 'app.contoh.id', '192.0.2.1', '192.0.2.2')`,
        iso, accId,
      )

      // cfdns: records and worker domains.
      sql.exec(
        `INSERT INTO cfdns_records (record_id, zone_id, account_id, type, name, content, proxied, ttl, priority)
         VALUES ('rec-1', ?, ?, 'A', 'app.contoh.id', '192.0.2.2', 1, 1, NULL),
                ('rec-2', ?, ?, 'MX', 'contoh.id', 'mail.contoh.id', 0, 300, 10)`,
        zoneId, accId, zoneId, accId,
      )
      sql.exec(
        `INSERT INTO cfdns_worker_domains (hostname, account_id, service)
         VALUES ('api.contoh.id', ?, 'api-worker')`,
        accId,
      )

      // cftunnel: tunnels and ingress routes.
      sql.exec(
        `INSERT INTO cftunnel_tunnels (tunnel_id, account_id, name, status, managed, version, conns)
         VALUES (?, ?, 'server-rumah', 'healthy', 'remote', 7, 4)`,
        tunnelId, accId,
      )
      sql.exec(
        `INSERT INTO cftunnel_routes (tunnel_id, position, hostname, path, service)
         VALUES (?, 0, 'app.contoh.id', '', 'http://localhost:8080')`,
        tunnelId,
      )

      // cfworkers: scripts, domains, routes, subdomains.
      sql.exec(
        `INSERT INTO cfworkers_scripts (account_id, name, modified_on, tag, workers_dev, repo)
         VALUES (?, 'api-worker', ?, 'tag-1', 1, ?)`,
        accId, iso, JSON.stringify({ provider: 'github', owner: 'contoh', name: 'api', branch: 'main', url: 'https://github.com/contoh/api' }),
      )
      sql.exec(
        `INSERT INTO cfworkers_domains (hostname, account_id, service)
         VALUES ('api.contoh.id', ?, 'api-worker')`,
        accId,
      )
      sql.exec(
        `INSERT INTO cfworkers_routes (route_id, zone_id, account_id, pattern, script)
         VALUES ('rt-1', ?, ?, 'contoh.id/api/*', 'api-worker')`,
        zoneId, accId,
      )
      sql.exec(
        `INSERT INTO cfworkers_subdomains (account_id, subdomain)
         VALUES (?, 'contoh-dev')`,
        accId,
      )

      // cfanalytics: usage snapshot.
      const report = {
        day: '2026-12-30',
        monthStart: '2026-12-01',
        daily: { workerRequests: 1200, workerErrors: 3, workerCpuMs: 2.5, workerDurationMs: 12, doRequests: 40, doDurationGbSec: 0.5, doRowsRead: 100, doRowsWritten: 20, aiNeurons: 50, r2ClassA: 5, r2ClassB: 20 },
        monthly: { workerRequests: 35000, doRequests: 1000, r2ClassA: 100, r2ClassB: 400 },
        stored: { doBytes: 1024, r2Bytes: 2048, doNamespaces: 1 },
        workers: [{ name: 'api-worker', requests: 1200, errors: 3, cpuP50Ms: 1.2, cpuP99Ms: 2.5 }],
        partial: [],
      }
      sql.exec(
        `INSERT INTO cfanalytics_usage (account_id, day, month_start, max_share, worker_requests, worker_errors, do_requests, do_bytes, r2_bytes, ai_neurons, report_json, fetched_at)
         VALUES (?, '2026-12-30', '2026-12-01', 0.012, 1200, 3, 40, 1024, 2048, 50, ?, ?)`,
        accId, JSON.stringify(report), iso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migration from 0.4.3 -> 0.4.4, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterMcpHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Decrypt the stored token after upgrade using the same CF_TOKEN_KEY.
      const saved = sql.exec<{ ciphertext: string; iv: string }>('SELECT ciphertext, iv FROM cf_tokens WHERE id = 1').one()
      const decryptedToken = await openToken(cfEnv, saved)

      return { beforeMigrations, afterMigrations, beforeMcpHasName, afterMcpHasName, actualProjectTables, before, after, decryptedToken }
    })

    expect(result.beforeMcpHasName).toBe(false)
    expect(result.afterMcpHasName).toBe(true)
    expect(new Set(result.actualProjectTables)).toEqual(new Set(PROJECT_TABLES))

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V043_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V043_MIGRATIONS.length)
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
    expect(result.decryptedToken).toBe(fakeToken)
  })
})

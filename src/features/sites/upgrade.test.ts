// Upgrade check: rewinds a fresh database to the exact schema of jagawp/v0.7.1, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even though mcp is disabled), and every data table of
// all six JagaWP plugins (sites, siteposts, sitebackup, monitor, alerts, reports), applies the migrations added for
// 0.7.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V071_MIGRATIONS = [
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
  'sites_0001_tables',
  'sites_0002_enrollment_keys',
  'sites_0003_ignored',
  'sites_0004_schedules',
  'sites_0005_clients',
  'sites_0006_job_hold',
  'monitor_0001_uptime',
  'monitor_0002_vulns',
  'monitor_0003_drop_next_index',
  'monitor_0004_performance',
  'monitor_0005_component_active',
  'sitebackup_0001_tables',
  'sitebackup_0002_restores',
  'siteposts_0001_articles',
  'alerts_0001_log',
  'reports_0001_reports',
] as const

// Every table that keeps data in JagaWP, plus mcp_grants (altered by mcp_0004_token_names even though mcp is disabled).
// Leaves out short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients, sit_enrollments,
// pst_images) and the disabled notes plugin.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  // sites
  { name: 'sit_clients', orderBy: 'id' },
  { name: 'sit_sites', orderBy: 'id' },
  { name: 'sit_snapshots', orderBy: 'site_id' },
  { name: 'sit_tags', orderBy: 'id' },
  { name: 'sit_site_tags', orderBy: 'site_id, tag_id' },
  { name: 'sit_jobs', orderBy: 'id' },
  { name: 'sit_activity', orderBy: 'id' },
  { name: 'sit_ignored', orderBy: 'id' },
  { name: 'sit_schedules', orderBy: 'id' },
  // siteposts
  { name: 'pst_articles', orderBy: 'id' },
  { name: 'pst_publications', orderBy: 'id' },
  // sitebackup
  { name: 'bak_sites', orderBy: 'site_id' },
  { name: 'bak_backups', orderBy: 'id' },
  { name: 'bak_restores', orderBy: 'id' },
  // monitor
  { name: 'mon_incidents', orderBy: 'id' },
  { name: 'mon_checks', orderBy: 'site_id' },
  { name: 'mon_daily', orderBy: 'site_id, day' },
  { name: 'mon_components', orderBy: 'site_id, kind, slug' },
  { name: 'mon_vulns', orderBy: 'kind, slug' },
  { name: 'mon_findings', orderBy: 'site_id, kind, slug, vuln_id' },
  { name: 'mon_performance', orderBy: 'id' },
  { name: 'mon_fixed', orderBy: 'id' },
  // alerts
  { name: 'alr_log', orderBy: 'id' },
  // reports
  { name: 'rep_reports', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const rows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from jagawp/v0.7.1 to 0.7.2', () => {
  it('keeps every account, setting, starter row, and JagaWP plugin row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T00:00:00.000Z'
      const later = '2026-12-31T00:00:00.000Z'
      const fp = 'a'.repeat(64)
      const hash = 'b'.repeat(64)
      const snapshotJson = JSON.stringify({
        wp: '6.7', php: '8.3.10', db: '8.0.35', connector: '0.6.1',
        self_update: true, file_mods: true,
        plugins: [{ file: 'classic-editor/classic-editor.php', slug: 'classic-editor', name: 'Classic Editor', version: '1.6.5', active: true, update: '1.6.7', package: true, origin: 'wporg', parent: null, previous: '1.6.4' }],
        themes: [{ file: 'twentytwentyfour', slug: 'twentytwentyfour', name: 'Twenty Twenty-Four', version: '1.2', active: true, update: null, package: null, origin: 'wporg', parent: null, previous: null }],
        core: null, translations: 0, admins: ['admin'],
        maintenance: { on: false, title: 'Sedang dalam pemeliharaan', message: 'Kembali sebentar lagi.' },
      })

      // Rewind a fresh database to the exact schema created by jagawp/v0.7.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      // Accounts, settings, brand, and starter tables (including mcp_grants, altered by mcp_0004_token_names).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin JagaWP', '', 1, 'admin@example.test'),
                (2, 'staf', 'pbkdf2$staf', 'member', 0, 1, ?, 'Staf', '', 0, 'staf@example.test')`,
        iso, iso,
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"JagaWP Kantor\"', ?, 1), ('alerts.down', 'true', ?, 1)",
        iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-1', 1)")
      sql.exec("INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)", hash, now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('admin@example.test', 1, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('waiting@example.test', 2)")
      sql.exec("INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', X'89504E47', 1)")
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://example.com/client', 'https://jagawp.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )

      // sites
      sql.exec(
        "INSERT INTO sit_clients (id, name, email, notes, created_at) VALUES (1, 'PT Contoh', 'klien@example.test', 'Klien prioritas', ?)",
        iso,
      )
      sql.exec(
        `INSERT INTO sit_sites (id, name, url, ajax_url, status, error, public_key, private_key_enc, login_user, notes, last_sync_at, created_at, client_id)
         VALUES (1, 'Toko Contoh', 'https://toko.example.test', 'https://toko.example.test/wp-admin/admin-ajax.php', 'connected', NULL, 'pub-key-1', 'enc-key-1', 'admin', 'Situs utama', ?, ?, 1)`,
        iso, iso,
      )
      sql.exec('INSERT INTO sit_snapshots (site_id, data, synced_at) VALUES (1, ?, ?)', snapshotJson, iso)
      sql.exec("INSERT INTO sit_tags (id, name) VALUES (1, 'toko')")
      sql.exec('INSERT INTO sit_site_tags (site_id, tag_id) VALUES (1, 1)')
      sql.exec(
        `INSERT INTO sit_jobs (id, site_id, batch_id, kind, payload, status, result, created_by, run_at, claimed_at, finished_at, created_at, hold)
         VALUES (1, 1, 'batch-1', 'sync', '{}', 'done', '{"ok":true}', 1, ?, ?, ?, ?, NULL)`,
        iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO sit_activity (id, at, actor_name, site_id, site_name, action, target, result, detail)
         VALUES (1, ?, 'Admin JagaWP', 1, 'Toko Contoh', 'Sinkronkan', '', 'berhasil', '1 plugin menunggu pembaruan')`,
        iso,
      )
      sql.exec(
        `INSERT INTO sit_ignored (id, site_id, kind, file, version, created_at)
         VALUES (1, 1, 'plugin', 'classic-editor/classic-editor.php', '1.6.7', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO sit_schedules (id, name, site_id, tag, weekday, hour, time_zone, plugins, themes, core, enabled, next_run_at, last_run_at, last_batch, last_note, awaiting, created_at)
         VALUES (1, 'Rutin Minggu', 1, NULL, 0, 3, 'Asia/Jakarta', 1, 1, 0, 1, ?, ?, 'batch-1', 'Selesai', NULL, ?)`,
        later, iso, iso,
      )

      // siteposts
      sql.exec(
        `INSERT INTO pst_articles (id, version, title, doc, excerpt, tags, alt, image_bytes, image_sha256, created_at, updated_at)
         VALUES (1, 2, 'Artikel Lama', '{"type":"doc","content":[]}', 'Ringkasan', '["berita"]', 'Alt', NULL, NULL, ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO pst_publications (id, article_id, site_id, site_name, key, author, categories, send_as, send_at, status, message, post_id, link, token_hash, token_expires_at, checks, job_id, actor, updated_at)
         VALUES (1, 1, 1, 'Toko Contoh', 'art-key-1', '{"id":1,"name":"Admin"}', '[{"id":1,"name":"Berita"}]', 'publish', NULL, 'sent', '', 42, 'https://toko.example.test/artikel-lama/', NULL, NULL, 1, 1, 'Admin JagaWP', ?)`,
        iso,
      )

      // sitebackup
      sql.exec(
        `INSERT INTO bak_sites (site_id, schedule, weekday, hour, time_zone, next_at, used_bytes, last_done_at)
         VALUES (1, 'daily', NULL, 2, 'Asia/Jakarta', ?, 102400, ?)`,
        later, iso,
      )
      sql.exec(
        `INSERT INTO bak_backups (id, site_id, kind, status, step, started_at, finished_at, files, bytes, db_bytes, new_bytes, error)
         VALUES ('bak-uuid-1', 1, 'manual', 'done', 'verify', ?, ?, 120, 102400, 20480, 102400, NULL)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO bak_restores (id, site_id, backup_id, backup_at, before_id, scope, status, step, started_at, finished_at, actor, error)
         VALUES ('res-uuid-1', 1, 'bak-uuid-1', ?, NULL, 'both', 'done', 'done', ?, ?, 'Admin JagaWP', NULL)`,
        iso, iso, iso,
      )

      // monitor
      sql.exec(
        "INSERT INTO mon_incidents (id, site_id, started_at, ended_at, problem) VALUES (1, 1, ?, ?, 'HTTP 503')",
        iso, later,
      )
      sql.exec(
        `INSERT INTO mon_checks (site_id, interval, keyword, next_at, sync_at, last_at, last_ok, last_ms, problem, fails, incident_id, perf_weekly, perf_at)
         VALUES (1, 5, 'Toko', ?, ?, ?, 1, 210, NULL, 0, NULL, 1, ?)`,
        later, later, iso, later,
      )
      sql.exec(
        "INSERT INTO mon_daily (site_id, day, checks, failures, total_ms) VALUES (1, '2026-12-30', 288, 1, 60000)",
      )
      sql.exec(
        `INSERT INTO mon_components (site_id, kind, slug, name, version, update_to, file, active)
         VALUES (1, 'plugin', 'classic-editor', 'Classic Editor', '1.6.5', '1.6.7', 'classic-editor/classic-editor.php', 1)`,
      )
      sql.exec(
        `INSERT INTO mon_vulns (kind, slug, known, data, fetched_at, next_at, error)
         VALUES ('plugin', 'classic-editor', 1, '[]', ?, ?, NULL)`,
        iso, later,
      )
      sql.exec(
        `INSERT INTO mon_findings (site_id, kind, slug, vuln_id, found_at)
         VALUES (1, 'plugin', 'classic-editor', 'vuln-1', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO mon_performance (id, site_id, strategy, at, score, fcp_ms, lcp_ms, tbt_ms, cls, si_ms, error)
         VALUES (1, 1, 'mobile', ?, 92, 1200, 1800, 50, 0.02, 1500, NULL)`,
        iso,
      )
      sql.exec(
        `INSERT INTO mon_fixed (id, site_id, kind, slug, name, vuln_id, title, found_at, fixed_at)
         VALUES (1, 1, 'plugin', 'classic-editor', 'Classic Editor', 'vuln-0', 'Old issue', ?, ?)`,
        iso, later,
      )

      // alerts
      sql.exec(
        `INSERT INTO alr_log (id, created_at, kind, site_id, site_name, text, telegram, telegram_error, claimed_at, email, email_error)
         VALUES (1, ?, 'down', 1, 'Toko Contoh', 'Toko Contoh turun.', 'sent', NULL, NULL, 'off', NULL)`,
        iso,
      )

      // reports
      sql.exec(
        `INSERT INTO rep_reports (id, client_id, client_name, client_email, period_label, period_start, period_end, time_zone, note, data, token, expires_at, revoked_at, emailed_at, created_by, created_at)
         VALUES (1, 1, 'PT Contoh', 'klien@example.test', 'Desember 2026', '2026-11-30T17:00:00.000Z', '2026-12-31T17:00:00.000Z', 'Asia/Jakarta', 'Catatan bulanan', '{"sites":[],"totals":{"updates":0,"uptime":100,"incidents":0,"fixed":0,"backups":1}}', 'rep-token-1', '2027-03-31T00:00:00.000Z', NULL, NULL, 'Admin JagaWP', ?)`,
        iso,
      )

      const beforeRows = Object.fromEntries(SEEDED_TABLES.map(t => [t.name, rows(sql, t.name, t.orderBy)]))

      // Upgrade with the exact production migration runner.
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterRows = Object.fromEntries(SEEDED_TABLES.map(t => [t.name, rows(sql, t.name, t.orderBy)]))
      return { beforeMigrations, afterMigrations, beforeRows, afterRows }
    })

    // Exact migration sets (order after upgrade differs from a fresh DB).
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V071_MIGRATIONS))
    expect(result.beforeMigrations).toHaveLength(V071_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(new Set(result.afterMigrations)).toEqual(new Set([...V071_MIGRATIONS, ...NEW_MIGRATIONS]))
    expect(result.afterMigrations).toHaveLength(migrations.length)

    // Every non-mcp_grants table is byte-for-byte identical.
    for (const { name } of SEEDED_TABLES) {
      expect(result.beforeRows[name].length, `${name} seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.afterRows[name]).toEqual(result.beforeRows[name].map(row => ({ ...row, name: '' })))
      } else {
        expect(result.afterRows[name], `${name} preserved`).toEqual(result.beforeRows[name])
      }
    }
  })
})

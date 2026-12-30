// Upgrade check: rewinds a fresh database to the exact schema of mizwala/v0.4.0, fills accounts, settings, Google
// identities, recovery codes, brand assets, MCP grants, and every Mizwala table that keeps data, applies the migrations
// added for 0.4.1, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V040_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'mizwala_0001_calendar',
  'mizwala_0002_screens',
  'mizwala_0003_ticker',
  'mizwala_0004_media_slides',
  'mizwala_0005_info',
  'mizwala_0006_audio',
  'mizwala_0007_seasonal',
  'mizwala_0008_templates',
] as const

// Every table that keeps data in mizwala (plus mcp_grants, which mcp_0004_token_names alters).
const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'mizwala_month_starts', orderBy: 'year, month' },
  { name: 'mizwala_agenda', orderBy: 'id' },
  { name: 'mizwala_schedule', orderBy: 'date' },
  { name: 'mizwala_screens', orderBy: 'id' },
  { name: 'mizwala_ticker', orderBy: 'id' },
  { name: 'mizwala_media', orderBy: 'id' },
  { name: 'mizwala_slides', orderBy: 'id' },
  { name: 'mizwala_officers_daily', orderBy: 'weekday, prayer' },
  { name: 'mizwala_officers_friday', orderBy: 'date' },
  { name: 'mizwala_books', orderBy: 'id' },
  { name: 'mizwala_book_lines', orderBy: 'id' },
  { name: 'mizwala_kajian', orderBy: 'id' },
  { name: 'mizwala_quotes', orderBy: 'id' },
  { name: 'mizwala_audio_schedules', orderBy: 'id' },
  { name: 'mizwala_audio_items', orderBy: 'schedule_id, position' },
  { name: 'mizwala_adzan', orderBy: 'slot' },
  { name: 'mizwala_ramadhan_nights', orderBy: 'night' },
  { name: 'mizwala_qurban', orderBy: 'id' },
] as const

// Short-lived rowless tables, disabled plugin table (`notes`), and internal SQLite/migration tables.
const EXCLUDED_TABLES = [
  '_migrations',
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
  'mizwala_pairings',
  'notes',
] as const

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const userTables = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from mizwala/v0.4.0 to 0.4.1', () => {
  it('keeps every account, setting, brand asset, MCP grant, and Mizwala row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_766_400_000_000
      const iso = '2026-12-25T00:00:00.000Z'
      const fp = 'a'.repeat(64)
      const hash1 = '1'.repeat(64)
      const hash2 = '2'.repeat(64)
      const hash3 = '3'.repeat(64)
      const mediaImg = 'a0b1c2d3e4f5061728394a5b'
      const mediaVid = 'b0c1d2e3f4a5061728394a5c'
      const mediaAud = 'c0d1e2f3a4b5061728394a5d'
      const mediaAdz = 'd0e1f2a3b4c5061728394a5e'

      // Ensure the fresh DO has all current migrations applied before rewinding.
      applyMigrations(storage)

      // Rewind to the exact schema created by mizwala/v0.4.0.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      sql.exec(
        'DELETE FROM _migrations WHERE name IN (?, ?, ?)',
        ...NEW_MIGRATIONS,
      )

      const beforeMigrations = recorded(sql)
      const beforeTables = userTables(sql)
      const beforeGrantColumns = columnNames(sql, 'mcp_grants')
      const beforeNewTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails'),
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
      }

      // Accounts, Google identity, and used recovery code.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'scrypt$salt$hash', 'admin', 0, 1, ?, 'Takmir Utama', '', 1, 'takmir@masjid.example'),
                (2, 'operator', '!google-oauth-only', 'member', 0, 1, ?, 'Operator Layar', 'https://lh3.googleusercontent.com/photo', 0, 'operator@gmail.com')`,
        iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-operator', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash1, now)

      // Settings (including Mizwala's template/palette written by mizwala_0008_templates).
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"Masjid Al-Ikhlas"', ?, 1),
                ('mizwala.template', '"fokus"', ?, 1),
                ('mizwala.palette', '"monokrom"', ?, 1),
                ('mizwala.showIqomah', 'true', ?, 1)`,
        iso, iso, iso, iso,
      )

      // Brand asset (binary BLOB).
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo', 'image/png', ?, 3)",
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer,
      )

      // MCP grant (altered by mcp_0004_token_names, which adds name DEFAULT '').
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://masjid.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 86_400_000, now + 7 * 86_400_000, now,
      )

      // Calendar tables.
      sql.exec("INSERT INTO mizwala_month_starts (year, month, start) VALUES (1448, 9, '2027-02-08')")
      sql.exec(
        "INSERT INTO mizwala_agenda (id, date, name, created_at) VALUES (1, '2027-02-08', 'Awal Ramadhan 1448 H', ?)",
        iso,
      )
      sql.exec(
        `INSERT INTO mizwala_schedule (date, imsak, subuh, terbit, dzuhur, ashar, maghrib, isya)
         VALUES ('2026-12-31', 248, 258, 336, 714, 916, 1084, 1158)`,
      )

      // Screens (with template & palette columns from mizwala_0008_templates) and ticker.
      sql.exec(
        `INSERT INTO mizwala_screens (id, name, token_hash, created_at, revoked_at, last_seen_at, applied_version, storage_free, app_version, template, palette)
         VALUES (1, 'Layar Utama', ?, ?, NULL, ?, 'etag-v040', 500000000, 'tv-7+abcd1234', 'mozaik', 'zaitun'),
                (2, 'Layar Serambi', ?, ?, NULL, ?, 'etag-v040', 250000000, 'tv-7+abcd1234', NULL, NULL)`,
        hash2, iso, iso, hash3, iso, iso,
      )
      sql.exec(
        "INSERT INTO mizwala_ticker (id, position, label, text, enabled) VALUES (1, 0, 'Info', 'Mohon rapatkan shaf dan matikan nada dering.', 1)",
      )

      // Media (with duration_s from mizwala_0006_audio) and slides (all columns after mizwala_0007_seasonal).
      sql.exec(
        `INSERT INTO mizwala_media (id, kind, name, mime, size, r2_key, upload_id, ready, created_at, duration_s)
         VALUES (?, 'image', 'poster-kajian.webp', 'image/webp', 120000, 'media/img-1', NULL, 1, ?, NULL),
                (?, 'video', 'profil.mp4', 'video/mp4', 4500000, 'media/vid-1', NULL, 1, ?, 30.5),
                (?, 'audio', 'murottal.mp3', 'audio/mpeg', 2000000, 'media/aud-1', NULL, 1, ?, 180.25),
                (?, 'audio', 'adzan-subuh.mp3', 'audio/mpeg', 1500000, 'media/adz-1', NULL, 1, ?, 210.0)`,
        mediaImg, iso, mediaVid, iso, mediaAud, iso, mediaAdz, iso,
      )
      sql.exec(
        `INSERT INTO mizwala_slides (id, position, type, media_id, ref, title, body, url, duration_s, exclusive, fullscreen, enabled, schedule, created_at)
         VALUES (1, 0, 'image', ?, NULL, 'Poster Kajian', '', '', 12, 0, 0, 1, '{"from":null,"until":null,"days":[],"start":null,"end":null}', ?),
                (2, 1, 'finance', NULL, 1, '', '', '', 15, 0, 0, 1, '{"from":null,"until":null,"days":[5],"start":null,"end":null}', ?),
                (3, 2, 'ramadhan', NULL, 1, '', '', '', 15, 0, 1, 1, '{"from":"2027-02-07","until":"2027-03-09","days":[],"start":null,"end":null}', ?)`,
        mediaImg, iso, iso, iso,
      )

      // Mosque info tables.
      sql.exec(
        "INSERT INTO mizwala_officers_daily (weekday, prayer, imam, muadzin) VALUES (5, 'subuh', 'Ustadz Ahmad', 'Bilal Hasan')",
      )
      sql.exec(
        "INSERT INTO mizwala_officers_friday (date, khatib, imam, muadzin) VALUES ('2027-01-01', 'Ustadz Salim', 'Ustadz Ahmad', 'Bilal Hasan')",
      )
      sql.exec("INSERT INTO mizwala_books (id, name, opening, position) VALUES (1, 'Kas Masjid', 5000000, 0)")
      sql.exec(
        "INSERT INTO mizwala_book_lines (id, book_id, date, kind, amount, note) VALUES (1, 1, '2026-12-25', 'in', 750000, 'Infaq Jumat')",
      )
      sql.exec(
        `INSERT INTO mizwala_kajian (id, title, speaker, date, time, place, media_id)
         VALUES (1, 'Kajian Fiqih', 'Ustadz Karim', '2027-01-02', '18:30', 'Ruang Utama', ?)`,
        mediaImg,
      )
      sql.exec(
        "INSERT INTO mizwala_quotes (id, text, source, enabled) VALUES (1, 'Sholat adalah tiang agama.', 'Hadits', 1)",
      )

      // Audio tables.
      sql.exec(
        `INSERT INTO mizwala_audio_schedules (id, name, mode, prayers, at_min, offset_min, days, catch_up, enabled, created_at)
         VALUES (1, 'Murottal sebelum sholat', 'before', '["subuh","maghrib"]', NULL, 10, '[5]', 1, 1, ?)`,
        iso,
      )
      sql.exec(
        'INSERT INTO mizwala_audio_items (schedule_id, position, media_id) VALUES (1, 0, ?)',
        mediaAud,
      )
      sql.exec("INSERT INTO mizwala_adzan (slot, media_id) VALUES ('subuh', ?)", mediaAdz)

      // Seasonal tables.
      sql.exec(
        `INSERT INTO mizwala_ramadhan_nights (night, date, imam, bilal, kultum, takjil)
         VALUES (1, '2027-02-07', 'Ustadz Ahmad', 'Bilal Hasan', 'Ustadz Salim', 'Jamaah RT 01')`,
      )
      sql.exec(
        `INSERT INTO mizwala_qurban (id, kind, label, shares, position)
         VALUES (1, 'group', 'Sapi 1', '[{"name":"Pak Budi","paid":true}]', 0)`,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.4.0 -> 0.4.1, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails') ? readRows(sql, 'auth_verified_emails', 'email, user_id').length : -1,
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }
      const afterGrantColumns = columnNames(sql, 'mcp_grants')

      return {
        beforeMigrations,
        afterMigrations,
        beforeTables,
        beforeGrantColumns,
        afterGrantColumns,
        beforeNewTables,
        before,
        after,
        newTables,
      }
    })

    // Confirm our SEEDED_TABLES + EXCLUDED_TABLES covers every table in the v0.4.0 schema.
    expect(new Set(result.beforeTables)).toEqual(new Set([...SEEDED_TABLES.map(t => t.name), ...EXCLUDED_TABLES]))
    expect(result.beforeNewTables).toEqual({ auth_verified_emails: false, auth_google_waiting: false })
    expect(result.beforeGrantColumns).not.toContain('name')
    expect(result.afterGrantColumns).toContain('name')

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V040_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V040_MIGRATIONS.length)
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
    })
  })
})

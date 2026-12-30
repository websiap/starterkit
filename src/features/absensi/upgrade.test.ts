import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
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
  'auth_0006_verified_emails',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'absensi_0001_master_data',
  'absensi_0002_attendance',
  'absensi_0003_attendance_photos',
  'absensi_0004_leave_and_reports',
  'absensi_0005_corrections',
  'absensi_0006_face',
  'absensi_0007_drop_notes',
  'absensi_0008_holidays_overtime',
  'absensi_0009_recorded_shift_and_photo_trash',
  'absensi_0010_work_days',
  'absensi_0011_admin_repairs',
  'absensi_0012_exceptions',
] as const

// Every table that keeps data at absensi/v0.4.0 across all plugins (plus mcp_grants, which mcp_0004_token_names alters).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients)
// and `notes` (dropped by absensi_0007_drop_notes).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'shifts', orderBy: 'id' },
  { name: 'locations', orderBy: 'id' },
  { name: 'employees', orderBy: 'id' },
  { name: 'employee_locations', orderBy: 'employee_id, location_id' },
  { name: 'attendance', orderBy: 'id' },
  { name: 'leave_requests', orderBy: 'id' },
  { name: 'work_reports', orderBy: 'id' },
  { name: 'attendance_audit', orderBy: 'id' },
  { name: 'face_profiles', orderBy: 'user_id' },
  { name: 'holidays', orderBy: 'date' },
  { name: 'incidental_work', orderBy: 'id' },
  { name: 'photo_trash', orderBy: 'id' },
  { name: 'work_day_history', orderBy: 'user_id, until' },
  { name: 'shift_hours_history', orderBy: 'user_id, until' },
  { name: 'attendance_deletions', orderBy: 'id' },
  { name: 'incidental_work_audit', orderBy: 'id' },
  { name: 'punch_requests', orderBy: 'id' },
  { name: 'problem_reports', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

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

describe('upgrade from absensi/v0.4.0 to 0.4.1', () => {
  it('keeps every account, settings, brand, MCP grant, and absensi row intact when applying the new migrations', async () => {
    const result = await inFreshDb(async storage => {
      await storage.deleteAll()
      const sql = storage.sql
      const byName = new Map(migrations.map(migration => [migration.name, migration]))
      const beforeList = V040_MIGRATIONS.map(name => {
        const migration = byName.get(name)
        if (!migration) throw new Error(`Missing migration ${name}`)
        return migration
      })

      applyMigrations(storage, beforeList)
      const beforeMigrations = recorded(sql)
      const hadGoogleWaiting = hasTable(sql, 'auth_google_waiting')
      const grantColumnsBefore = columnNames(sql, 'mcp_grants')

      const iso = '2026-12-26T01:00:00.000Z'
      const nowMs = Date.parse(iso)
      const descriptor = JSON.stringify(Array.from({ length: 128 }, (_, i) => i / 128))

      // Accounts and auth tables.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'hash-admin', 'admin', 0, 1, ?, 'Admin Utama', '', 1, 'admin@example.com'),
                (2, 'budi', 'hash-budi', 'member', 0, 1, ?, 'Budi Santoso', '', 1, 'budi@example.com')`,
        iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-budi', 2)")
      sql.exec("INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)", 'a'.repeat(64), nowMs)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('budi@example.com', 2, 1)")

      // Settings, brand assets, and MCP grants.
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"Absensi Kantor"', ?, 1),
                ('attendance.lateToleranceMin', '10', ?, 1)`,
        iso, iso,
      )
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', ?, 2)",
        new Uint8Array([137, 80, 78, 71]),
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'manual', 'https://absensi.example.com/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        'b'.repeat(64), 'c'.repeat(64), nowMs, nowMs + 86_400_000, nowMs + 2_592_000_000, nowMs,
      )

      // Absensi master data.
      sql.exec(
        "INSERT INTO shifts (id, name, start_time, end_time, created_at, work_days) VALUES (1, 'Pagi', '08:00', '16:00', ?, '12345')",
        iso,
      )
      sql.exec(
        "INSERT INTO locations (id, name, latitude, longitude, radius_m, created_at) VALUES (1, 'Kantor Pusat', -6.2, 106.8, 100, ?)",
        iso,
      )
      sql.exec(
        `INSERT INTO employees (id, user_id, name, position, phone, address, joined_on, shift_id, base_salary, created_at, updated_at)
         VALUES (1, 2, 'Budi Santoso', 'Staf', '08123456789', 'Jl. Merdeka 1', '2026-01-10', 1, 5000000, ?, ?)`,
        iso, iso,
      )
      sql.exec('INSERT INTO employee_locations (employee_id, location_id) VALUES (1, 1)')

      // Attendance, work reports, audit, and face profiles.
      sql.exec(
        `INSERT INTO attendance (id, user_id, date, location_id, check_in_at, check_in_lat, check_in_lng, check_in_photo, late, check_out_at, check_out_lat, check_out_lng, check_out_photo, corrected_by, corrected_at, check_in_face, check_out_face, late_min, early_min, overtime_min, shift_start, shift_end)
         VALUES (1, 2, '2026-12-20', 1, '2026-12-20T01:20:00.000Z', -6.2, 106.8, 'attendance/in-1.jpg', 1, '2026-12-20T09:15:00.000Z', -6.2, 106.8, 'attendance/out-1.jpg', 1, ?, 0.31, 0.35, 20, 0, 15, '08:00', '16:00')`,
        iso,
      )
      sql.exec(
        `INSERT INTO work_reports (id, attendance_id, kind, photo, note, created_at)
         VALUES (1, 1, 'start', 'report/start-1.jpg', 'Buka kantor', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO attendance_audit (id, attendance_id, admin_id, note, before_in, before_out, after_in, after_out, created_at)
         VALUES (1, 1, 1, 'Koreksi jam pulang', '2026-12-20T01:20:00.000Z', '2026-12-20T09:00:00.000Z', '2026-12-20T01:20:00.000Z', '2026-12-20T09:15:00.000Z', ?)`,
        iso,
      )
      sql.exec(
        'INSERT INTO face_profiles (user_id, descriptor, created_at) VALUES (2, ?, ?)',
        descriptor, iso,
      )

      // Leave, holidays, incidental overtime, and its audit.
      sql.exec(
        `INSERT INTO leave_requests (id, user_id, type, start_date, end_date, reason, attachment, status, decided_by, decided_at, created_at)
         VALUES (1, 2, 'annual', '2026-12-28', '2026-12-29', 'Cuti akhir tahun', 'leave/1.jpg', 'approved', 1, ?, ?)`,
        iso, iso,
      )
      sql.exec("INSERT INTO holidays (date, name) VALUES ('2026-12-25', 'Hari Natal')")
      sql.exec(
        `INSERT INTO incidental_work (id, user_id, date, instruction, detail, start_at, start_lat, start_lng, start_photo, start_face, end_at, end_lat, end_lng, end_photo, end_face, created_at)
         VALUES (1, 2, '2026-12-21', 'Backup server', 'Pemeliharaan malam', '2026-12-21T12:00:00.000Z', -6.2, 106.8, 'overtime/start-1.jpg', 0.28, '2026-12-21T14:00:00.000Z', -6.2, 106.8, 'overtime/end-1.jpg', 0.3, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO incidental_work_audit (id, incidental_id, admin_id, note, before_start, before_end, after_start, after_end, created_at)
         VALUES (1, 1, 1, 'Sesuaikan selesai', '2026-12-21T12:00:00.000Z', '2026-12-21T13:30:00.000Z', '2026-12-21T12:00:00.000Z', '2026-12-21T14:00:00.000Z', ?)`,
        iso,
      )

      // History, deletions, photo trash, and exceptions.
      sql.exec("INSERT INTO work_day_history (user_id, until, work_days, shift_id) VALUES (2, '2026-11-30', '123456', 1)")
      sql.exec("INSERT INTO shift_hours_history (user_id, until, start_time, end_time) VALUES (2, '2026-11-30', '07:30', '15:30')")
      sql.exec(
        `INSERT INTO attendance_deletions (id, user_id, date, check_in_at, check_out_at, admin_id, note, created_at)
         VALUES (1, 2, '2026-12-10', '2026-12-10T01:00:00.000Z', '2026-12-10T09:00:00.000Z', 1, 'Input salah tanggal', ?)`,
        iso,
      )
      sql.exec("INSERT INTO photo_trash (id, key) VALUES (1, 'attendance/old-1.jpg')")
      sql.exec(
        `INSERT INTO punch_requests (id, user_id, kind, date, at, latitude, longitude, accuracy, location_id, distance_m, reason, note, photo, face, shift_start, shift_end, instruction, detail, opens_id, attendance_id, incidental_id, status, decided_by, decided_at, decision_note, created_at)
         VALUES (1, 2, 'check-in', '2026-12-22', '2026-12-22T01:05:00.000Z', -6.25, 106.85, 18.5, 1, 750, 'duty', 'Kunjungan klien', 'requests/1.jpg', 0.29, '08:00', '16:00', '', '', NULL, NULL, NULL, 'pending', NULL, NULL, '', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO problem_reports (id, user_id, problem, date, at, note, message, attempts, first_at, last_at, device, status, decided_by, decided_at, decision_note, created_at)
         VALUES (1, 2, 'location', '2026-12-23', '2026-12-23T01:10:00.000Z', 'GPS tidak akurat', 'Lokasi di luar radius', 2, '2026-12-23T01:08:00.000Z', '2026-12-23T01:10:00.000Z', 'Android Chrome', 'open', NULL, NULL, '', ?)`,
        iso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Upgrade from v0.4.0 to HEAD, and confirm running again is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const foreignKeyProblems = sql.exec('PRAGMA foreign_key_check').toArray()
      const hasGoogleWaiting = hasTable(sql, 'auth_google_waiting')
      const googleWaitingCount = hasGoogleWaiting ? readRows(sql, 'auth_google_waiting', 'email').length : -1
      const grantColumnsAfter = columnNames(sql, 'mcp_grants')

      return {
        beforeMigrations,
        afterMigrations,
        hadGoogleWaiting,
        hasGoogleWaiting,
        googleWaitingCount,
        grantColumnsBefore,
        grantColumnsAfter,
        before,
        after,
        foreignKeyProblems,
      }
    })

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V040_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V040_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    expect(result.hadGoogleWaiting).toBe(false)
    expect(result.hasGoogleWaiting).toBe(true)
    expect(result.googleWaitingCount).toBe(0)
    expect(result.grantColumnsBefore).not.toContain('name')
    expect(result.grantColumnsAfter).toContain('name')
    expect(result.foreignKeyProblems).toEqual([])

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
  })
})

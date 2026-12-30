// Upgrade check: rewinds a fresh database to the exact schema of bukuwarga/v0.1.0, fills accounts, settings, MCP grants,
// and every BukuWarga table that keeps data, applies the migrations added for 0.1.1, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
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
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'bukuwarga_0001_houses',
  'bukuwarga_0002_money',
  'bukuwarga_0003_payments_by_date',
  'bukuwarga_0004_link',
  'bukuwarga_0005_proofs',
  'bukuwarga_0006_news',
  'bukuwarga_0007_letters_ronda',
  'bukuwarga_0008_setup',
  'bukuwarga_0009_letter_paper',
] as const

// Every table that keeps data: accounts, settings, mcp_grants (altered by mcp_0004_token_names), and all 27 BukuWarga
// data tables (the two rowless tables bukuwarga_house_sessions and bukuwarga_attempts are left out).
const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'bukuwarga_staff', orderBy: 'user_id' },
  { name: 'bukuwarga_audit', orderBy: 'id' },
  { name: 'bukuwarga_houses', orderBy: 'id' },
  { name: 'bukuwarga_house_statuses', orderBy: 'house_id, from_month' },
  { name: 'bukuwarga_residents', orderBy: 'id' },
  { name: 'bukuwarga_dues_types', orderBy: 'id' },
  { name: 'bukuwarga_dues_rates', orderBy: 'type_id, from_month' },
  { name: 'bukuwarga_exemptions', orderBy: 'id' },
  { name: 'bukuwarga_opening_arrears', orderBy: 'house_id' },
  { name: 'bukuwarga_files', orderBy: 'id' },
  { name: 'bukuwarga_payments', orderBy: 'id' },
  { name: 'bukuwarga_payment_lines', orderBy: 'id' },
  { name: 'bukuwarga_categories', orderBy: 'id' },
  { name: 'bukuwarga_entries', orderBy: 'id' },
  { name: 'bukuwarga_cash_months', orderBy: 'month, category_id' },
  { name: 'bukuwarga_closings', orderBy: 'month' },
  { name: 'bukuwarga_counters', orderBy: 'scope, period' },
  { name: 'bukuwarga_link', orderBy: 'id' },
  { name: 'bukuwarga_proofs', orderBy: 'id' },
  { name: 'bukuwarga_announcements', orderBy: 'id' },
  { name: 'bukuwarga_events', orderBy: 'id' },
  { name: 'bukuwarga_letters', orderBy: 'id' },
  { name: 'bukuwarga_signature', orderBy: 'id' },
  { name: 'bukuwarga_ronda_groups', orderBy: 'id' },
  { name: 'bukuwarga_ronda_members', orderBy: 'id' },
  { name: 'bukuwarga_ronda_attendance', orderBy: 'date, member_id' },
  { name: 'bukuwarga_setup', orderBy: 'step' },
] as const

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const rows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from bukuwarga/v0.1.0 to 0.1.1', () => {
  it('keeps every account, setting, MCP grant, and BukuWarga row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_766_400_000_000
      const iso = '2026-12-20T00:00:00.000Z'
      const fp = 'a'.repeat(64)

      // Rewind a fresh database to the exact schema created by bukuwarga/v0.1.0.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      // Accounts (admin, ketua, bendahara), settings, and an older MCP grant row.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin RT'),
                (2, 'ketua', 'pbkdf2$ketua', 'member', 0, 1, ?, 'Pak Ketua'),
                (3, 'bendahara', 'pbkdf2$bendahara', 'member', 0, 1, ?, 'Bu Bendahara')`,
        iso, iso, iso,
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('bukuwarga.name', '\"RT 07 Cempaka\"', ?, 1)",
        iso,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://example.com/client', 'https://bukuwarga.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )

      // Staff and audit trail.
      sql.exec("INSERT INTO bukuwarga_staff (user_id, role) VALUES (2, 'ketua'), (3, 'bendahara')")
      sql.exec(
        `INSERT INTO bukuwarga_audit (id, at, user_id, area, action, subject, before, after)
         VALUES (1, ?, 2, 'general', 'create', 'Rumah A1', '', 'Budi Santoso')`,
        iso,
      )

      // Houses, status history, and residents.
      sql.exec(
        `INSERT INTO bukuwarga_houses (id, number, sort_key, rt, head_name, phone, billed_from, code, billed_at, archived_at, created_at, paid)
         VALUES (1, 'A1', 'A0001', '07', 'Budi Santoso', '6281234567890', '2026-01', 'AB12CD', ?, NULL, ?, '{"1:2026-12":[50000,50000]}')`,
        iso, iso,
      )
      sql.exec("INSERT INTO bukuwarga_house_statuses (house_id, from_month, status) VALUES (1, '2026-01', 'dihuni')")
      sql.exec(
        "INSERT INTO bukuwarga_residents (id, house_id, name, relation, phone) VALUES (1, 1, 'Siti Aminah', 'Istri', '6281234567891')",
      )

      // Dues types, rates, exemptions, and opening arrears.
      sql.exec(
        "INSERT INTO bukuwarga_dues_types (id, name, kind, start_month, end_month, due_date, archived_at) VALUES (1, 'Iuran Bulanan', 'monthly', '2026-01', NULL, NULL, NULL)",
      )
      sql.exec(
        "INSERT INTO bukuwarga_dues_rates (type_id, from_month, amount, vacant_amount) VALUES (1, '2026-01', 50000, 20000)",
      )
      sql.exec(
        "INSERT INTO bukuwarga_exemptions (id, house_id, type_id, from_month, to_month, amount, reason) VALUES (1, 1, 1, '2026-06', '2026-08', 25000, 'Keringanan sementara')",
      )
      sql.exec(
        "INSERT INTO bukuwarga_opening_arrears (house_id, amount, note) VALUES (1, 100000, 'Sisa tahun lalu')",
      )

      // File metadata (proof, entry receipt, chairman signature).
      sql.exec(
        `INSERT INTO bukuwarga_files (id, key, purpose, content_type, size, created_at)
         VALUES (1, 'proofs/1.webp', 'proof', 'image/webp', 12000, ?),
                (2, 'entries/2.webp', 'entry', 'image/webp', 18000, ?),
                (3, 'signatures/3.png', 'signature', 'image/png', 4000, ?)`,
        iso, iso, iso,
      )

      // Payments, payment lines, categories (add custom row on top of seeded 1..9), cash entries, monthly totals, closing, counters.
      sql.exec(
        `INSERT INTO bukuwarga_payments (id, number, token, house_id, date, method, total, note, proof_id, transfer_date, recorded_by, created_at, voided_at, voided_by, void_reason)
         VALUES (1, 'KWT-202612-001', 'tok-pay-1', 1, '2026-12-05', 'transfer', 50000, 'Desember', 1, '2026-12-04', 3, ?, NULL, NULL, NULL)`,
        iso,
      )
      sql.exec(
        "INSERT INTO bukuwarga_payment_lines (id, payment_id, type_id, month, amount, owed) VALUES (1, 1, 1, '2026-12', 50000, 50000)",
      )
      sql.exec(
        "INSERT INTO bukuwarga_categories (id, name, direction, fixed, archived_at) VALUES (10, 'Perawatan taman', 'out', 0, NULL)",
      )
      sql.exec(
        `INSERT INTO bukuwarga_entries (id, date, direction, category_id, amount, method, note, file_id, payment_id, recorded_by, created_at, voided_at, voided_by, void_reason)
         VALUES (1, '2026-12-05', 'in', 1, 50000, 'transfer', 'Pembayaran A1', NULL, 1, 3, ?, NULL, NULL, NULL),
                (2, '2026-12-06', 'out', 5, 25000, 'tunai', 'Sapu dan plastik', 2, NULL, 3, ?, NULL, NULL, NULL)`,
        iso, iso,
      )
      sql.exec(
        "INSERT INTO bukuwarga_cash_months (month, category_id, total) VALUES ('2026-12', 1, 50000), ('2026-12', 5, 25000)",
      )
      sql.exec(
        `INSERT INTO bukuwarga_closings (month, balance, houses_paid, houses_charged, closed_by, closed_at)
         VALUES ('2026-11', 250000, 1, 1, 3, ?)`,
        iso,
      )
      sql.exec("INSERT INTO bukuwarga_counters (scope, period, last) VALUES ('payment', '2026-12', 1)")

      // Public link (seeded row id=1), transfer proofs.
      sql.exec("UPDATE bukuwarga_link SET show_cash = 0 WHERE id = 1")
      sql.exec(
        `INSERT INTO bukuwarga_proofs (id, house_id, lines, total, transfer_date, file_id, note, status, reason, payment_id, created_at, decided_by, decided_at)
         VALUES (1, 1, '[{"typeId":1,"month":"2026-12","amount":50000}]', 50000, '2026-12-04', 1, 'Sudah transfer', 'disetujui', '', 1, ?, 3, ?)`,
        iso, iso,
      )

      // Announcements and events.
      sql.exec(
        `INSERT INTO bukuwarga_announcements (id, title, body, published, created_by, created_at)
         VALUES (1, 'Kerja bakti', 'Minggu pagi pukul 07.00', 1, 2, ?)`,
        iso,
      )
      sql.exec(
        "INSERT INTO bukuwarga_events (id, title, date, time, place, person, repeat, until) VALUES (1, 'Rapat RT', '2026-12-27', '19:30', 'Balai warga', 'Pak Ketua', 'monthly', NULL)",
      )

      // Cover letters (including paper JSON from bukuwarga_0009_letter_paper) and chairman signature.
      sql.exec(
        `INSERT INTO bukuwarga_letters (id, number, house_id, resident_name, purpose, details, status, reason, created_by, created_at, decided_by, date, letterhead, signed_name, signature_id, paper)
         VALUES (1, '001/SP/2026', 1, 'Budi Santoso', 'Pengantar KTP', 'Perpanjangan', 'disetujui', '', 2, ?, 2, '2026-12-10', 'RT 07 Cempaka', 'Pak Ketua', 3, '{"house":"A1","community":"RT 07 Cempaka"}')`,
        iso,
      )
      sql.exec('INSERT INTO bukuwarga_signature (id, file_id) VALUES (1, 3)')

      // Ronda groups, members, attendance, and skipped setup steps.
      sql.exec("INSERT INTO bukuwarga_ronda_groups (id, name, weekday, removed_at) VALUES (1, 'Regu A', 5, NULL)")
      sql.exec(
        "INSERT INTO bukuwarga_ronda_members (id, group_id, house_id, person_name, removed_at) VALUES (1, 1, 1, 'Budi Santoso', NULL)",
      )
      sql.exec(
        "INSERT INTO bukuwarga_ronda_attendance (date, member_id, status, note) VALUES ('2026-12-18', 1, 'hadir', 'Tepat waktu')",
      )
      sql.exec("INSERT INTO bukuwarga_setup (step) VALUES ('community')")

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))

      // Apply the new migrations from 0.1.0 -> 0.1.1, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const newTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails') ? rows(sql, 'auth_verified_emails', 'email, user_id').length : -1,
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? rows(sql, 'auth_google_waiting', 'email').length : -1,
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
    })
  })
})

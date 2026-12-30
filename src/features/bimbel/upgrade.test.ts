import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { moneyProblemsIn } from './test-support'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V050_MIGRATIONS = [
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
  'bimbel_0001_core',
  'bimbel_0002_billing_runs',
  'bimbel_0003_student_promotions',
  'bimbel_0004_programs',
  'bimbel_0005_balance',
  'bimbel_0006_student_attendance',
] as const

// Every table that keeps data in bimbel (plus mcp_grants, which mcp_0004_token_names alters).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients,
// bimbel_kiosk_pairings) and tables dropped in bimbel_0005_balance.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'bimbel_branches', orderBy: 'id' },
  { name: 'bimbel_staff', orderBy: 'user_id' },
  { name: 'bimbel_teachers', orderBy: 'id' },
  { name: 'bimbel_teacher_levels', orderBy: 'teacher_id, level' },
  { name: 'bimbel_teacher_branches', orderBy: 'teacher_id, branch_id' },
  { name: 'bimbel_students', orderBy: 'id' },
  { name: 'bimbel_promotions', orderBy: 'branch_id, school_year' },
  { name: 'bimbel_sessions', orderBy: 'id' },
  { name: 'bimbel_attendance', orderBy: 'id' },
  { name: 'bimbel_receipt_counters', orderBy: 'branch_id, year, month' },
  { name: 'bimbel_cash', orderBy: 'id' },
  { name: 'bimbel_kiosks', orderBy: 'id' },
  { name: 'bimbel_audit', orderBy: 'id' },
  { name: 'bimbel_billing_runs', orderBy: 'id' },
  { name: 'bimbel_student_promotions', orderBy: 'student_id, school_year' },
  { name: 'bimbel_programs', orderBy: 'id' },
  { name: 'bimbel_fee_items', orderBy: 'id' },
  { name: 'bimbel_fee_prices', orderBy: 'id' },
  { name: 'bimbel_enrollments', orderBy: 'id' },
  { name: 'bimbel_enrollment_fees', orderBy: 'id' },
  { name: 'bimbel_invoices', orderBy: 'id' },
  { name: 'bimbel_invoice_lines', orderBy: 'id' },
  { name: 'bimbel_invoice_counters', orderBy: 'branch_id, year' },
  { name: 'bimbel_payments', orderBy: 'id' },
  { name: 'bimbel_allocations', orderBy: 'id' },
  { name: 'bimbel_discounts', orderBy: 'id' },
  { name: 'bimbel_enrollment_fee_discounts', orderBy: 'id' },
  { name: 'bimbel_enrollment_pauses', orderBy: 'id' },
  { name: 'bimbel_credit_notes', orderBy: 'id' },
  { name: 'bimbel_balance', orderBy: 'id' },
  { name: 'bimbel_transfer_requests', orderBy: 'id' },
  { name: 'bimbel_transfer_request_invoices', orderBy: 'request_id, invoice_id' },
  { name: 'bimbel_session_lots', orderBy: 'id' },
  { name: 'bimbel_student_attendance', orderBy: 'id' },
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

describe('upgrade from bimbel/v0.5.0 to 0.5.1', () => {
  it('keeps every account, settings, brand, MCP grant, and bimbel row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_766_000_000_000
      const fp = 'a'.repeat(64)
      const hash = (ch: string) => ch.repeat(64)
      const token = (ch: string) => ch.repeat(22)

      // Rewind a fresh database to the exact schema created by bimbel/v0.5.0.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeNewState = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails'),
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }

      // Accounts (Admin Pusat, Staf Admin Cabang, Staf Guru), settings, Google identity, recovery code, brand asset, and MCP grant.
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, '2026-12-01T00:00:00.000Z', 'Admin Pusat')",
      )
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (2, 'staf', 'pbkdf2$staf', 'member', 0, 1, '2026-12-01T01:00:00.000Z', 'Rina Cabang')",
      )
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (3, 'guru1', 'pbkdf2$guru', 'member', 0, 1, '2026-12-01T02:00:00.000Z', 'Bu Ani')",
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Bimbel Cendekia\"', '2026-12-02T00:00:00.000Z', 1)",
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-1', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('e'), now)
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', ?, 1)",
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]).buffer,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://bimbel.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )

      // Branches, staff, teachers, levels, and teacher branches.
      sql.exec(
        "INSERT INTO bimbel_branches (id, code, name, address, active, qr_secret, created_at) VALUES (1, 'SBY', 'Surabaya', 'Jl. Pemuda 10', 1, ?, '2026-12-01T00:00:00.000Z')",
        hash('a'),
      )
      sql.exec(
        "INSERT INTO bimbel_staff (user_id, branch_id, created_at) VALUES (2, 1, '2026-12-01T01:00:00.000Z')",
      )
      sql.exec(
        `INSERT INTO bimbel_teachers (id, user_id, name, phone, employee_no, birth_date, address, active, created_at)
         VALUES (1, 3, 'Bu Ani', '628111111111', 'G-001', '1990-05-10', 'Jl. Guru 1', 1, '2026-12-01T02:00:00.000Z')`,
      )
      sql.exec("INSERT INTO bimbel_teacher_levels (teacher_id, level) VALUES (1, 'SD')")
      sql.exec('INSERT INTO bimbel_teacher_branches (teacher_id, branch_id) VALUES (1, 1)')

      // Students, promotions, schedules, teacher attendance, kiosk, audit, and billing run.
      sql.exec(
        `INSERT INTO bimbel_students (id, branch_id, name, birth_place, birth_date, address, parent_name, parent_phone, grade, teacher_id, status, archived_at, registered_on, created_at)
         VALUES (1, 1, 'Raka Pratama', 'Surabaya', '2015-03-01', 'Jl. Siswa 1', 'Pak Budi', '6281234567890', 4, 1, 'aktif', NULL, '2026-01-10', '2026-01-10T01:00:00.000Z')`,
      )
      sql.exec(
        "INSERT INTO bimbel_promotions (branch_id, school_year, done_at, promoted, graduated, unassigned) VALUES (1, '2025/2026', '2026-07-01T00:00:00.000Z', 1, 0, 0)",
      )
      sql.exec(
        "INSERT INTO bimbel_student_promotions (student_id, school_year, graduated, at) VALUES (1, '2025/2026', 0, '2026-07-01T00:00:00.000Z')",
      )
      sql.exec(
        "INSERT INTO bimbel_sessions (id, branch_id, teacher_id, student_id, weekday, start_min, end_min, created_at) VALUES (1, 1, 1, 1, 1, 900, 960, '2026-12-01T03:00:00.000Z')",
      )
      sql.exec(
        `INSERT INTO bimbel_attendance (id, teacher_id, branch_id, date, check_in_at, check_out_at, status, note, method, recorded_by)
         VALUES (1, 1, 1, '2026-12-01', '2026-12-01T08:00:00.000Z', '2026-12-01T10:00:00.000Z', 'hadir', 'Tepat waktu', 'qr', 3)`,
      )
      sql.exec('INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (1, 2026, 12, 1)')
      sql.exec(
        `INSERT INTO bimbel_kiosks (id, branch_id, name, token_hash, approved_by, created_at, last_seen_at, revoked_at)
         VALUES (1, 1, 'Lobi SBY', ?, 1, '2026-12-01T00:00:00.000Z', '2026-12-04T08:00:00.000Z', NULL)`,
        hash('b'),
      )
      sql.exec(
        `INSERT INTO bimbel_audit (id, at, user_id, username, branch_id, action, detail)
         VALUES (1, '2026-12-01T00:00:00.000Z', 1, 'admin', 1, 'branch.create', '{"code":"SBY"}')`,
      )
      sql.exec(
        "INSERT INTO bimbel_billing_runs (id, year, month, branch_id, source, created, at) VALUES (1, 2026, 12, 1, 'manual', 1, '2026-12-01T00:05:00.000Z')",
      )

      // Programs, fees, prices, enrollment, discounts, and pause.
      // bimbel_0004_programs already seeds program 1 ('Reguler'), fee items 1 ('SPP') and 2 ('Pendaftaran'),
      // and fee price 1; use higher IDs so both those migration rows and our custom rows are verified.
      sql.exec(
        "INSERT INTO bimbel_programs (id, branch_id, name, active, created_at) VALUES (10, 1, 'Paket Intensif', 1, '2026-01-01T00:00:00.000Z')",
      )
      sql.exec(
        `INSERT INTO bimbel_fee_items (id, program_id, name, category, plan_type, params, required, active, sort, created_at) VALUES
         (10, 10, 'SPP', 'SPP', 'recurring', '{"interval":1,"periods":null,"dueDay":10,"prorate":false}', 1, 1, 1, '2026-01-01T00:00:00.000Z'),
         (11, 10, 'Paket 4 Sesi', 'Paket', 'credit', '{"sessions":4,"validDays":60,"absentUses":false}', 0, 1, 2, '2026-01-01T00:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_fee_prices (id, fee_item_id, grade_min, grade_max, amount, valid_from, created_at) VALUES
         (10, 10, 1, 6, 300000, '2026-01-01', '2026-01-01T00:00:00.000Z'),
         (11, 11, 1, 6, 400000, '2026-01-01', '2026-01-01T00:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_enrollments (id, student_id, program_id, branch_id, start_on, end_on, status, created_at)
         VALUES (1, 1, 10, 1, '2026-01-10', NULL, 'aktif', '2026-01-10T01:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_enrollment_fees (id, enrollment_id, fee_item_id, amount, next_amount, next_from, plan_type, params, waived) VALUES
         (1, 1, 10, 300000, NULL, NULL, 'recurring', '{"interval":1,"periods":null,"dueDay":10,"prorate":false}', 0),
         (2, 1, 11, 400000, NULL, NULL, 'credit', '{"sessions":4,"validDays":60,"absentUses":false}', 0)`,
      )
      sql.exec(
        "INSERT INTO bimbel_discounts (id, name, kind, value, active, created_at) VALUES (1, 'Beasiswa 10%', 'percent', 10, 1, '2026-01-01T00:00:00.000Z')",
      )
      sql.exec(
        `INSERT INTO bimbel_enrollment_fee_discounts (id, enrollment_fee_id, discount_id, name, kind, value, valid_from, valid_to, created_at)
         VALUES (1, 1, 1, 'Beasiswa 10%', 'percent', 10, '2026-12', '2027-02', '2026-12-01T00:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_enrollment_pauses (id, enrollment_id, from_on, to_on, created_at)
         VALUES (1, 1, '2026-06-01', '2026-06-30', '2026-05-25T00:00:00.000Z')`,
      )

      // Invoices, lines, credit note, payment (with overpayment to balance), allocations, cash, and transfer request.
      sql.exec(
        `INSERT INTO bimbel_invoices (id, number, branch_id, student_id, issued_on, due_on, total, paid, owed, voided_at, void_reason, created_at, late_of)
         VALUES (1, 'INV/SBY/2026/000001', 1, 1, '2026-12-01', '2026-12-10', 670000, 420000, 200000, NULL, NULL, '2026-12-01T00:05:00.000Z', NULL)`,
      )
      sql.exec(
        `INSERT INTO bimbel_invoice_lines (id, invoice_id, enrollment_fee_id, period_key, category, description, qty, unit_price, discount, amount, holds_period, sessions) VALUES
         (1, 1, 1, '2026-12', 'SPP', 'SPP Desember 2026', 1, 300000, 30000, 270000, 1, NULL),
         (2, 1, 2, 'pkt-1', 'Paket', 'Paket 4 Sesi', 1, 400000, 0, 400000, 1, 4)`,
      )
      sql.exec('INSERT INTO bimbel_invoice_counters (branch_id, year, last) VALUES (1, 2026, 1)')
      sql.exec(
        `INSERT INTO bimbel_credit_notes (id, line_id, amount, to_balance, reason, recorded_by, at, voided_at, void_reason, sessions)
         VALUES (1, 1, 50000, 0, 'Koreksi tagihan', 1, '2026-12-02T01:00:00.000Z', NULL, NULL, 0)`,
      )
      sql.exec(
        `INSERT INTO bimbel_payments (id, branch_id, student_id, number, token, payer_name, paid_on, method, amount, status, recorded_by, sent_at, voided_at, void_reason, created_at, plan, request_id, verified_by, verified_at, reject_reason)
         VALUES (1, 1, 1, 'KW/SBY/2026/12/0001', ?, 'Pak Budi', '2026-12-02', 'transfer', 450000, 'diterima', 1, '2026-12-02T02:00:00.000Z', NULL, NULL, '2026-12-02T02:00:00.000Z', NULL, NULL, NULL, NULL, NULL)`,
        token('c'),
      )
      sql.exec(
        `INSERT INTO bimbel_balance (id, student_id, branch_id, delta, kind, payment_id, credit_note_id, undoes, note, recorded_by, at) VALUES
         (1, 1, 1, 50000, 'lebih', 1, NULL, NULL, 'Kelebihan transfer', 1, '2026-12-02T02:00:00.000Z'),
         (2, 1, 1, -20000, 'pakai', NULL, NULL, NULL, 'Dipakai untuk SPP', 1, '2026-12-02T03:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_allocations (id, line_id, amount, payment_id, voided_at, balance_id) VALUES
         (1, 2, 400000, 1, NULL, NULL),
         (2, 1, 20000, NULL, NULL, 2)`,
      )
      sql.exec(
        `INSERT INTO bimbel_cash (id, branch_id, date, type, category, amount, note, source, source_id, voided_at, recorded_by, created_at)
         VALUES (1, 1, '2026-12-02', 'masuk', 'Pembayaran', 450000, 'KW/SBY/2026/12/0001', 'pembayaran', 1, NULL, 1, '2026-12-02T02:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO bimbel_transfer_requests (id, branch_id, student_id, amount, code, payable, status, sent_on, expires_on, created_at)
         VALUES (1, 1, 1, 200000, 123, 200123, 'terbuka', '2026-12-03', '2026-12-10', '2026-12-03T01:00:00.000Z')`,
      )
      sql.exec(
        'INSERT INTO bimbel_transfer_request_invoices (request_id, invoice_id, amount) VALUES (1, 1, 200000)',
      )

      // Session lot and student attendance (phase C).
      sql.exec(
        `INSERT INTO bimbel_session_lots (id, line_id, enrollment_id, granted_on, expires_on, free)
         VALUES (1, 2, 1, '2026-12-02', '2027-01-31', 3)`,
      )
      sql.exec(
        `INSERT INTO bimbel_student_attendance (id, branch_id, enrollment_id, date, start_min, status, teacher_id, note, lot_id, owed, billed_line_id, recorded_by, created_at)
         VALUES (1, 1, 1, '2026-12-04', 900, 'hadir', 1, 'Materi pecahan', 1, 0, NULL, 3, '2026-12-04T09:00:00.000Z')`,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const beforeMoneyProblems = moneyProblemsIn(sql)

      // Apply the new migrations from 0.5.0 -> 0.5.1, and verify running them again is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const afterMoneyProblems = moneyProblemsIn(sql)
      const newTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails') ? readRows(sql, 'auth_verified_emails', 'email, user_id').length : -1,
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }

      return { beforeMigrations, beforeNewState, afterMigrations, before, after, beforeMoneyProblems, afterMoneyProblems, newTables }
    })

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V050_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V050_MIGRATIONS.length)
    expect(result.beforeNewState).toEqual({
      auth_verified_emails: false,
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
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
    expect(result.beforeMoneyProblems).toEqual([])
    expect(result.afterMoneyProblems).toEqual([])
    expect(result.newTables).toEqual({ auth_verified_emails: 0, auth_google_waiting: 0 })
  })
})

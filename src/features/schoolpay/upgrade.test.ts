// Upgrade check: rewinds a fresh database to the exact schema of school-payment/v0.8.2, fills accounts, settings,
// starter tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every
// schoolpay data table (plus a transfer proof in R2), applies the migrations added for 0.8.3, and proves every old
// row, financial total, audit trigger, and guardian isolation stay intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { hashPassword } from '@/features/auth/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { call, PASSWORD } from '../../../tests/helpers'

const NEW_MIGRATIONS = ['mcp_0004_token_names'] as const

const V082_MIGRATIONS = [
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
  'schoolpay_0001_core',
  'schoolpay_0002_printed',
  'schoolpay_0003_portal',
  'schoolpay_0004_onboarding',
  'schoolpay_0005_scholarship_once',
] as const

// Every table that keeps data across every plugin of this project (including disabled notes and mcp_grants, altered
// by mcp_0004_token_names even though mcp is disabled). Excludes short-lived rowless tables (auth_sessions,
// auth_attempts, auth_google_flows, backup_export_codes, mail_outbox, mcp_access_tokens, mcp_refresh_tokens,
// mcp_consents, mcp_codes, mcp_native_clients).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'notes', orderBy: 'id' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'schoolpay_academic_years', orderBy: 'id' },
  { name: 'schoolpay_classes', orderBy: 'id' },
  { name: 'schoolpay_students', orderBy: 'id' },
  { name: 'schoolpay_enrollments', orderBy: 'student_id, year_id' },
  { name: 'schoolpay_staff', orderBy: 'user_id' },
  { name: 'schoolpay_methods', orderBy: 'id' },
  { name: 'schoolpay_payment_types', orderBy: 'id' },
  { name: 'schoolpay_type_grade_tariffs', orderBy: 'type_id, grade' },
  { name: 'schoolpay_invoices', orderBy: 'id' },
  { name: 'schoolpay_invoice_lines', orderBy: 'id' },
  { name: 'schoolpay_transactions', orderBy: 'id' },
  { name: 'schoolpay_transaction_lines', orderBy: 'id' },
  { name: 'schoolpay_savings', orderBy: 'id' },
  { name: 'schoolpay_counters', orderBy: 'scope, format, period' },
  { name: 'schoolpay_scholarship_categories', orderBy: 'id' },
  { name: 'schoolpay_scholarships', orderBy: 'id' },
  { name: 'schoolpay_audit', orderBy: 'id' },
  { name: 'schoolpay_guardians', orderBy: 'user_id, student_id' },
  { name: 'schoolpay_payment_requests', orderBy: 'id' },
  { name: 'schoolpay_payment_request_lines', orderBy: 'request_id, line_id' },
  { name: 'schoolpay_state', orderBy: 'key' },
]

// Exact v0.8.2 schema of mcp_0001_grants (no `name` column on mcp_grants).
const V082_MCP_GRANTS_SQL = `
  CREATE TABLE mcp_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL CHECK(length(client_id) BETWEEN 1 AND 512),
    resource TEXT NOT NULL CHECK(length(resource) BETWEEN 1 AND 512),
    scopes TEXT NOT NULL CHECK(length(scopes) BETWEEN 1 AND 64),
    config_fp TEXT NOT NULL CHECK(length(config_fp) = 64),
    user_fp TEXT NOT NULL CHECK(length(user_fp) = 64),
    created_at INTEGER NOT NULL,
    idle_expires_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    last_refreshed_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_grants_user ON mcp_grants(user_id, id);
  CREATE INDEX mcp_grants_expiry ON mcp_grants(expires_at);
  CREATE TABLE mcp_access_tokens (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    grant_id INTEGER NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_access_tokens_grant ON mcp_access_tokens(grant_id);
  CREATE INDEX mcp_access_tokens_expiry ON mcp_access_tokens(expires_at);
  CREATE TABLE mcp_refresh_tokens (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    grant_id INTEGER NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    consumed_at INTEGER,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_refresh_tokens_grant ON mcp_refresh_tokens(grant_id);
`

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const schoolpayTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'schoolpay_%' ORDER BY name")
    .toArray().map(row => row.name)

const auditTriggersIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'schoolpay_audit' ORDER BY name")
    .toArray().map(row => row.name)

const rows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray().map(row =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof ArrayBuffer ? Array.from(new Uint8Array(value)) : value])),
  )

const totalsOf = (sql: SqlStorage) => ({
  baseTariff: sql.exec<{ n: number }>('SELECT coalesce(sum(base_tariff), 0) AS n FROM schoolpay_invoice_lines').one().n,
  tariff: sql.exec<{ n: number }>('SELECT coalesce(sum(tariff), 0) AS n FROM schoolpay_invoice_lines').one().n,
  paid: sql.exec<{ n: number }>('SELECT coalesce(sum(paid), 0) AS n FROM schoolpay_invoice_lines').one().n,
  validTxTotal: sql.exec<{ n: number }>('SELECT coalesce(sum(total), 0) AS n FROM schoolpay_transactions WHERE voided_at IS NULL').one().n,
  allTxCount: sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_transactions').one().n,
  txLineTotal: sql.exec<{ n: number }>('SELECT coalesce(sum(tl.amount), 0) AS n FROM schoolpay_transaction_lines tl JOIN schoolpay_transactions t ON t.id = tl.transaction_id WHERE t.voided_at IS NULL').one().n,
  savingsBalance: sql.exec<{ n: number }>("SELECT coalesce(sum(CASE WHEN type = 'deposit' THEN amount ELSE -amount END), 0) AS n FROM schoolpay_savings WHERE voided_at IS NULL").one().n,
  requestTotal: sql.exec<{ n: number }>('SELECT coalesce(sum(total), 0) AS n FROM schoolpay_payment_requests').one().n,
  requestLineTotal: sql.exec<{ n: number }>('SELECT coalesce(sum(amount), 0) AS n FROM schoolpay_payment_request_lines').one().n,
  scholarshipCount: sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_scholarships').one().n,
})

const signIn = async (username: string, password = PASSWORD) => {
  const res = await call('/api/auth/login', { method: 'POST', body: { username, password } })
  expect(res.status, `login ${username}`).toBe(200)
  return res.headers.get('set-cookie')!.split(';')[0]!
}

describe('upgrade from school-payment/v0.8.2', () => {
  it('keeps every row, financial total, proof image, and guardian boundary intact after applying new migrations', async () => {
    const proofBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
    const proofKey1 = `proofs/upgrade-test-${crypto.randomUUID()}.png`
    const proofKey2 = `proofs/upgrade-test-${crypto.randomUUID()}.png`
    const passwordHash = await hashPassword(PASSWORD, env.AUTH_PEPPER)

    await env.PRIVATE_FILES.put(proofKey1, proofBytes, { httpMetadata: { contentType: 'image/png' } })
    await env.PRIVATE_FILES.put(proofKey2, proofBytes, { httpMetadata: { contentType: 'image/png' } })

    try {
      const stub = env.DB.get(env.DB.idFromName('main'))
      const result = await runInDurableObject(stub, (_, state) => {
        const storage = state.storage
        const sql = storage.sql
        const iso = '2026-12-30T08:00:00.000Z'
        const ms = Date.parse(iso)
        const hex64 = (ch: string) => ch.repeat(64)

        // Ensure fresh DB starts at current HEAD, then rewind mcp_grants to the exact v0.8.2 schema.
        applyMigrations(storage)
        sql.exec('DROP TABLE mcp_access_tokens')
        sql.exec('DROP TABLE mcp_refresh_tokens')
        sql.exec('DROP TABLE mcp_grants')
        sql.exec("DELETE FROM _migrations WHERE name = 'mcp_0004_token_names'")
        sql.exec(V082_MCP_GRANTS_SQL)

        const beforeMigrations = recorded(sql)
        const mcpColsBefore = columnNames(sql, 'mcp_grants')
        const schoolpayTables = schoolpayTablesIn(sql)

        // Users: Bendahara (admin), Kasir (member + schoolpay_staff), two guardians (member + phone username), one google-waiting member.
        sql.exec(
          `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
           VALUES (1, 'admin', ?, 'admin', 0, 1, ?, 'Bu Bendahara', '', 1, 'bendahara@sekolah.test'),
                  (2, 'kasir1', ?, 'member', 0, 1, ?, 'Pak Kasir', '', 1, ''),
                  (3, '6281200000001', ?, 'member', 0, 1, ?, 'Wali Ani', '', 1, ''),
                  (4, '6281200000002', ?, 'member', 0, 1, ?, 'Wali Budi', '', 1, ''),
                  (5, 'waiting-member', 'google-only', 'member', 0, 1, ?, 'Calon Google', '', 1, 'waiting@sekolah.test')`,
          passwordHash, iso, passwordHash, iso, passwordHash, iso, passwordHash, iso, iso,
        )

        // Starter data tables.
        sql.exec(
          `INSERT INTO settings (key, value, updated_at, updated_by)
           VALUES ('schoolpay.schoolName', '"SMP Cendekia Upgrade"', ?, 1),
                  ('schoolpay.schoolAddress', '"Jl. Merdeka No. 10"', ?, 1),
                  ('schoolpay.bankAccounts', '"BSI 7123456789 a.n. SMP Cendekia"', ?, 1),
                  ('schoolpay.timezone', '"Asia/Jakarta"', ?, 1),
                  ('schoolpay.receiptFooter', '"Terima kasih telah membayar tepat waktu."', ?, 1)`,
          iso, iso, iso, iso, iso,
        )
        sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-1', 1)")
        sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hex64('a'), ms)
        sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('bendahara@sekolah.test', 1, 1)")
        sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('waiting@sekolah.test', 5)")
        sql.exec('INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)', 'logo-light', 'image/png', proofBytes, 1)
        sql.exec("INSERT INTO notes (id, user_id, title, content, status, created_at, updated_at) VALUES (1, 1, 'Catatan lama', 'Isi catatan', 'published', ?, ?)", iso, iso)
        sql.exec(
          `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
           VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://school.test/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
          hex64('b'), hex64('c'), ms, ms + 604_800_000, ms + 2_592_000_000, ms,
        )

        // All 21 schoolpay tables.
        sql.exec(
          `INSERT INTO schoolpay_academic_years (id, name, start_year, active, created_at)
           VALUES (1, '2025/2026', 2025, 0, ?),
                  (2, '2026/2027', 2026, 1, ?)`,
          iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_classes (id, year_id, name, grade, created_at)
           VALUES (1, 1, '7A', 7, ?),
                  (2, 2, '8A', 8, ?),
                  (3, 2, '8B', 8, ?)`,
          iso, iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_students (id, nis, name, gender, guardian_name, guardian_phone, status, archived_at, created_at)
           VALUES (1, '2025001', 'Ani Lestari', 'P', 'Wali Ani', '6281200000001', 'aktif', NULL, ?),
                  (2, '2025002', 'Budi Santoso', 'L', 'Wali Budi', '6281200000002', 'aktif', NULL, ?),
                  (3, '2022003', 'Citra Wijaya', 'P', 'Wali Citra', '6281200000003', 'lulus', NULL, ?)`,
          iso, iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_enrollments (student_id, year_id, class_id)
           VALUES (1, 1, 1), (1, 2, 2), (2, 2, 3), (3, 1, 1)`,
        )
        sql.exec('INSERT INTO schoolpay_staff (user_id, created_at) VALUES (2, ?)', iso)
        sql.exec("INSERT INTO schoolpay_methods (id, name, kind, active, sort) VALUES (4, 'Transfer BSI', 'transfer', 1, 10)")
        sql.exec(
          `INSERT INTO schoolpay_payment_types (id, year_id, name, kind, amount, sort, active, copied_from, created_at)
           VALUES (1, 2, 'SPP', 'monthly', 200000, 1, 1, NULL, ?),
                  (2, 2, 'Uang Gedung', 'once', 1000000, 2, 1, NULL, ?)`,
          iso, iso,
        )
        sql.exec('INSERT INTO schoolpay_type_grade_tariffs (type_id, grade, amount) VALUES (1, 8, 220000)')
        sql.exec(
          `INSERT INTO schoolpay_invoices (id, student_id, type_id, note, cancelled_at, cancel_reason, created_at)
           VALUES (1, 1, 1, 'SPP Ani', NULL, NULL, ?),
                  (2, 1, 2, 'Uang Gedung Ani', NULL, NULL, ?),
                  (3, 2, 1, 'SPP Budi', NULL, NULL, ?)`,
          iso, iso, iso,
        )
        // Ani SPP July paid cash, August paid via approved transfer request, September unpaid.
        // Ani Uang Gedung once line discounted by scholarship to 700000, partially paid 300000.
        // Budi SPP July unpaid, August overpaid (tariff 220000, paid 250000).
        sql.exec(
          `INSERT INTO schoolpay_invoice_lines (id, invoice_id, month, base_tariff, tariff, paid)
           VALUES (1, 1, 7, 220000, 150000, 150000),
                  (2, 1, 8, 220000, 150000, 150000),
                  (3, 1, 9, 220000, 150000, 0),
                  (4, 2, NULL, 1000000, 700000, 300000),
                  (5, 3, 7, 220000, 220000, 0),
                  (6, 3, 8, 220000, 220000, 250000)`,
        )
        sql.exec(
          `INSERT INTO schoolpay_guardians (user_id, student_id, created_at)
           VALUES (3, 1, ?), (4, 2, ?)`,
          iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_payment_requests (id, student_id, guardian_id, method_id, total, note, proof_key, proof_type, proof_size, status, decided_by, decided_at, reject_reason, created_at)
           VALUES (1, 1, 3, 4, 150000, 'Transfer Agustus', ?, 'image/png', ?, 'disetujui', 2, ?, NULL, ?),
                  (2, 2, 4, 4, 220000, 'Transfer Juli Budi', ?, 'image/png', ?, 'menunggu', NULL, NULL, NULL, ?)`,
          proofKey1, proofBytes.byteLength, iso, iso, proofKey2, proofBytes.byteLength, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_payment_request_lines (request_id, line_id, amount)
           VALUES (1, 2, 150000), (2, 5, 220000)`,
        )
        sql.exec(
          `INSERT INTO schoolpay_transactions (id, number, token, student_id, date, method_id, total, note, recorded_by, voided_at, voided_by, void_reason, created_at, printed, request_id)
           VALUES (1, 'TRX/2026/07/000001', 'tok_upgrade_0000000001', 1, '2026-07-10', 1, 150000, 'SPP Juli Ani', 2, NULL, NULL, NULL, ?, 2, NULL),
                  (2, 'TRX/2026/08/000001', 'tok_upgrade_0000000002', 1, '2026-08-12', 4, 150000, 'Transfer wali #1', 2, NULL, NULL, NULL, ?, 1, 1),
                  (3, 'TRX/2026/08/000002', 'tok_upgrade_0000000003', 1, '2026-08-15', 1, 300000, 'Uang Gedung Ani', 2, NULL, NULL, NULL, ?, 0, NULL),
                  (4, 'TRX/2026/08/000003', 'tok_upgrade_0000000004', 2, '2026-08-16', 1, 250000, 'Salah nominal', 2, ?, 1, 'Dobel catat', ?, 0, NULL),
                  (5, 'TRX/2026/08/000004', 'tok_upgrade_0000000005', 2, '2026-08-16', 1, 250000, 'Lebih bayar Budi', 2, NULL, NULL, NULL, ?, 0, NULL)`,
          iso, iso, iso, iso, iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_transaction_lines (id, transaction_id, line_id, amount)
           VALUES (1, 1, 1, 150000),
                  (2, 2, 2, 150000),
                  (3, 3, 4, 300000),
                  (4, 4, 6, 250000),
                  (5, 5, 6, 250000)`,
        )
        sql.exec(
          `INSERT INTO schoolpay_savings (id, number, student_id, date, type, amount, method_id, transaction_id, note, recorded_by, voided_at, voided_by, void_reason, created_at, printed)
           VALUES (1, 'TAB/2026/07/000001', 1, '2026-07-11', 'deposit', 500000, 1, NULL, 'Setor awal', 2, NULL, NULL, NULL, ?, 1),
                  (2, 'TAB/2026/08/000001', 1, '2026-08-01', 'withdrawal', 100000, 1, NULL, 'Tarik buku', 2, NULL, NULL, NULL, ?, 0),
                  (3, 'TAB/2026/08/000002', 3, '2026-08-02', 'deposit', 75000, 1, NULL, 'Sisa lulus', 1, NULL, NULL, NULL, ?, 0)`,
          iso, iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_counters (scope, format, period, last)
           VALUES ('payment', 'TRX/{YYYY}/{MM}/{NNNNNN}', '2026-08', 4),
                  ('savings', 'TAB/{YYYY}/{MM}/{NNNNNN}', '2026-08', 2)`,
        )
        sql.exec("INSERT INTO schoolpay_scholarship_categories (id, name, active, sort) VALUES (1, 'Prestasi', 1, 1)")
        sql.exec(
          `INSERT INTO schoolpay_scholarships (id, student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note, created_at)
           VALUES (1, 1, 1, 1, 7, 9, 150000, 'Juara OSN', 'Potongan SPP', ?),
                  (2, 1, 2, 1, NULL, NULL, 700000, 'Juara OSN', 'Potongan uang gedung', ?)`,
          iso, iso,
        )
        sql.exec(
          `INSERT INTO schoolpay_audit (id, at, user_id, username, action, detail)
           VALUES (1, ?, 1, 'admin', 'Transaksi dicatat', '{"nomor":"TRX/2026/07/000001"}')`,
          iso,
        )
        sql.exec("INSERT INTO schoolpay_state (key, value) VALUES ('onboarding', 'done'), ('setup_hidden', '1')")

        const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
        const totalsBefore = totalsOf(sql)

        // Upgrade 0.8.2 -> 0.8.3, and verify rerunning is a no-op.
        applyMigrations(storage)
        applyMigrations(storage)

        const afterMigrations = recorded(sql)
        const mcpColsAfter = columnNames(sql, 'mcp_grants')
        const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
        const totalsAfter = totalsOf(sql)
        const triggersAfter = auditTriggersIn(sql)

        return { beforeMigrations, afterMigrations, mcpColsBefore, mcpColsAfter, schoolpayTables, before, after, totalsBefore, totalsAfter, triggersAfter }
      })

      // Migrations match as sets; new migration is only mcp_0004_token_names.
      expect(new Set(result.beforeMigrations)).toEqual(new Set(V082_MIGRATIONS))
      expect(result.beforeMigrations.length).toBe(V082_MIGRATIONS.length)
      expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
      expect(result.afterMigrations.length).toBe(migrations.length)
      expect(new Set(result.afterMigrations.filter(name => !result.beforeMigrations.includes(name)))).toEqual(new Set(NEW_MIGRATIONS))

      // Every schoolpay table in SQLite is covered by SEEDED_TABLES.
      const seededNames = new Set(SEEDED_TABLES.map(table => table.name))
      expect(result.schoolpayTables.filter(name => !seededNames.has(name))).toEqual([])
      expect(result.triggersAfter).toEqual(['schoolpay_audit_no_delete', 'schoolpay_audit_no_update'])

      // mcp_grants gained `name` defaulting to '' while preserving the old row.
      expect(result.mcpColsBefore).not.toContain('name')
      expect(result.mcpColsAfter).toContain('name')

      // Every old row across every table stayed intact.
      for (const { name } of SEEDED_TABLES) {
        if (name === 'mcp_grants') {
          expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
        } else {
          expect(result.after[name], name).toEqual(result.before[name])
        }
      }

      // Financial totals are identical before and after.
      expect(result.totalsAfter).toEqual(result.totalsBefore)
      expect(result.totalsAfter).toEqual({
        baseTariff: 2_100_000,
        tariff: 1_590_000,
        paid: 850_000,
        validTxTotal: 850_000,
        allTxCount: 5,
        txLineTotal: 850_000,
        savingsBalance: 475_000,
        requestTotal: 370_000,
        requestLineTotal: 370_000,
        scholarshipCount: 2,
      })

      // Real API checks: guardian signs in with phone, sees only their own child and proof; Bendahara & Kasir see the same totals.
      const wali1 = await signIn('0812 0000 0001')
      const childrenRes = await call('/api/schoolpay/portal/children', { cookie: wali1 })
      expect(childrenRes.status).toBe(200)
      const children = await childrenRes.json<{ items: { student: { id: number; name: string } }[] }>()
      expect(children.items.map(item => [item.student.id, item.student.name])).toEqual([[1, 'Ani Lestari']])
      expect((await call('/api/schoolpay/portal/students/2', { cookie: wali1 })).status).toBe(404)
      expect((await call('/api/schoolpay/requests/2/proof', { cookie: wali1 })).status).toBe(404)

      const ownProof = await call('/api/schoolpay/requests/1/proof', { cookie: wali1 })
      expect(ownProof.status).toBe(200)
      expect(new Uint8Array(await ownProof.arrayBuffer())).toEqual(proofBytes)

      const kasir = await signIn('kasir1')
      expect((await (await call('/api/schoolpay/me', { cookie: kasir })).json<{ role: string }>()).role).toBe('kasir')
      expect((await call('/api/schoolpay/requests/2/proof', { cookie: kasir })).status).toBe(200)

      const admin = await signIn('admin')
      const savings = await (await call('/api/schoolpay/reports/savings', { cookie: admin })).json<{ balance: number }>()
      expect(savings.balance).toBe(475_000)
      const scholarships = await (await call('/api/schoolpay/scholarships?tahun=2', { cookie: admin })).json<{ total: number }>()
      expect(scholarships.total).toBe(2)
      const dashboard = await (await call('/api/schoolpay/dashboard', { cookie: admin })).json<{ pendingRequests: number; savings: number; overpaid: { students: number; amount: number } }>()
      expect(dashboard.pendingRequests).toBe(1)
      expect(dashboard.savings).toBe(475_000)
      expect(dashboard.overpaid).toEqual({ students: 1, amount: 30_000 })
    } finally {
      await env.PRIVATE_FILES.delete(proofKey1)
      await env.PRIVATE_FILES.delete(proofKey2)
    }
  })
})

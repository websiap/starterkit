// Upgrade check: rewinds a fresh database to the exact schema of event/v0.4.3, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters), and every GelarEvent data table, applies the
// migration added for 0.4.4, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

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
  'event_0001_events_dates_tickets',
  'event_0002_orders',
  'event_0003_payments',
  'event_0004_cancelled_units',
  'event_0005_checkin',
  'event_0006_item_charges',
  'event_0007_capacity_groups',
  'event_0008_promo_codes',
  'event_0009_questions',
  'event_0010_organizer_design',
  'event_0011_order_origin',
  'event_0012_mail_templates',
  'event_0013_close_signup',
  'event_0014_date_changes',
  'event_0015_change_contacts',
] as const

// Every table that keeps data: starter tables (excluding short-lived rowless tables auth_sessions, auth_attempts,
// auth_google_flows, backup_export_codes, mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes,
// mcp_native_clients, and disabled notes), plus mcp_grants (altered by mcp_0004_token_names), and all 27 GelarEvent
// data tables (excluding rowless event_rate and event_checkin_sessions).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'event_locations', orderBy: 'id' },
  { name: 'events', orderBy: 'id' },
  { name: 'event_dates', orderBy: 'id' },
  { name: 'event_ticket_categories', orderBy: 'id' },
  { name: 'event_ticket_types', orderBy: 'id' },
  { name: 'event_ticket_tiers', orderBy: 'id' },
  { name: 'event_date_tickets', orderBy: 'date_id, ticket_type_id' },
  { name: 'event_taxes_fees', orderBy: 'id' },
  { name: 'event_ticket_taxes_fees', orderBy: 'ticket_type_id, tax_fee_id' },
  { name: 'event_orders', orderBy: 'id' },
  { name: 'event_order_items', orderBy: 'id' },
  { name: 'event_attendees', orderBy: 'id' },
  { name: 'event_order_log', orderBy: 'id' },
  { name: 'event_payments', orderBy: 'id' },
  { name: 'event_checkin_lists', orderBy: 'id' },
  { name: 'event_checkins', orderBy: 'id' },
  { name: 'event_order_item_charges', orderBy: 'id' },
  { name: 'event_capacity_groups', orderBy: 'id' },
  { name: 'event_capacity_group_tickets', orderBy: 'group_id, ticket_type_id' },
  { name: 'event_promo_codes', orderBy: 'id' },
  { name: 'event_questions', orderBy: 'id' },
  { name: 'event_answers', orderBy: 'id' },
  { name: 'event_organizer', orderBy: 'id' },
  { name: 'event_mail_templates', orderBy: 'id' },
  { name: 'event_date_changes', orderBy: 'id' },
  { name: 'event_refund_targets', orderBy: 'order_id' },
  { name: 'event_change_contacts', orderBy: 'change_id, order_id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const eventTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND (name = 'events' OR name LIKE 'event_%')
       AND name NOT IN ('event_rate', 'event_checkin_sessions')
     ORDER BY name`,
  ).toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from event/v0.4.3 to 0.4.4', () => {
  it('keeps every account, setting, starter row, MCP grant, and GelarEvent row intact when applying mcp_0004_token_names', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T03:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by event/v0.4.3.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const eventTables = eventTablesIn(sql)

      // Accounts (Pengelola, Petugas, and a Google member waiting to sign in).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Pengelola Utama', '', 1, 'admin@example.test'),
                (2, 'petugas', 'pbkdf2$petugas', 'member', 0, 1, ?, 'Rina Petugas', 'https://lh3.googleusercontent.com/a/rina', 0, 'rina@example.test'),
                (3, 'budi_google', '!', 'member', 0, 1, ?, 'Budi Santoso', '', 0, 'budi@example.test')`,
        iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-2', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('rina@example.test', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('budi@example.test', 3)")

      // Settings, brand asset, and an existing MCP grant (no `name` column yet in 0.4.3).
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"Ruang Tumbuh"', ?, 1),
                ('event.organizerContact', '"kontak@example.test"', ?, 1),
                ('event.duitkuMerchantCode', '"D12345"', ?, 1),
                ('mcp.enabled', 'true', ?, 1)`,
        iso, iso, iso, iso,
      )
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'manual', 'https://acara.example.test/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (2, 2, 'https://claude.ai/oauth/claude-code-client-metadata', 'https://acara.example.test/mcp', 'mcp:read mcp:write', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 7 * 86_400_000, now,
        hash('b'), hash('d'), now, now + 7 * 86_400_000, now + 30 * 86_400_000, now,
      )

      // Organizer design (row id=1 is seeded by event_0010_organizer_design).
      sql.exec(
        `UPDATE event_organizer SET logo_key = 'org-logo-1.webp', cover_key = 'org-cover-1.webp', accent = '#296c4e', show_past = 1, updated_at = ? WHERE id = 1`,
        iso,
      )

      // Location, event, and two dates (one active, one moved/cancelled later).
      sql.exec(
        `INSERT INTO event_locations (id, name, address, maps_url, created_at, updated_at)
         VALUES (1, 'Aula Komunitas', 'Jl. Merdeka 10, Jakarta', 'https://maps.app.goo.gl/contoh', ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO events (id, slug, title, description, category, kind, status, timezone, location_type, venue_name, venue_address, maps_url, cover_key, design, recurrence, settings, published_at, created_at, updated_at)
         VALUES (1, 'workshop-keramik', 'Workshop Keramik', 'Belajar membuat cangkir.', 'Workshop', 'recurring', 'live', 'Asia/Jakarta', 'venue', 'Aula Komunitas', 'Jl. Merdeka 10, Jakarta', 'https://maps.app.goo.gl/contoh', 'cover-1.webp', '{"accent":"#296c4e"}', '{"freq":"weekly"}', '{"duitku":true,"transfer":true}', ?, ?, ?)`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO event_dates (id, event_id, starts_at, ends_at, label, capacity, status, generated, customized, rule_starts_at, created_at, updated_at)
         VALUES (1, 1, '2027-01-16T02:00:00.000Z', '2027-01-16T05:00:00.000Z', 'Sesi Pagi', 40, 'active', 1, 1, '2027-01-09T02:00:00.000Z', ?, ?),
                (2, 1, '2027-01-23T02:00:00.000Z', '2027-01-23T05:00:00.000Z', 'Sesi Berikutnya', 40, 'cancelled', 0, 0, NULL, ?, ?)`,
        iso, iso, iso, iso,
      )

      // Tickets, categories, tiers, date overrides, taxes/fees, capacity group, promo code, questions.
      sql.exec(
        `INSERT INTO event_ticket_categories (id, event_id, name, description, hidden, sort)
         VALUES (1, 1, 'Tiket Masuk', 'Semua sesi', 0, 0)`,
      )
      sql.exec(
        `INSERT INTO event_ticket_types (id, event_id, category_id, name, description, kind, price_type, price, quantity, sort, created_at, updated_at)
         VALUES (1, 1, 1, 'Reguler', 'Termasuk bahan', 'ticket', 'tiered', 150000, 30, 0, ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO event_ticket_tiers (id, ticket_type_id, name, price, quantity, hidden, sort)
         VALUES (1, 1, 'Early Bird', 100000, 10, 0, 0)`,
      )
      sql.exec(
        'INSERT INTO event_date_tickets (date_id, ticket_type_id, hidden, price, quantity) VALUES (1, 1, 0, 120000, 20)',
      )
      sql.exec(
        `INSERT INTO event_taxes_fees (id, name, description, kind, calculation, rate, auto_add, created_at)
         VALUES (1, 'PPN', 'Pajak pertambahan nilai', 'tax', 'percent', 11, 1, ?)`,
        iso,
      )
      sql.exec('INSERT INTO event_ticket_taxes_fees (ticket_type_id, tax_fee_id) VALUES (1, 1)')
      sql.exec(
        `INSERT INTO event_capacity_groups (id, event_id, name, capacity, active, created_at, updated_at)
         VALUES (1, 1, 'Kuota Ruang', 35, 1, ?, ?)`,
        iso, iso,
      )
      sql.exec('INSERT INTO event_capacity_group_tickets (group_id, ticket_type_id) VALUES (1, 1)')
      sql.exec(
        `INSERT INTO event_promo_codes (id, event_id, code, discount_type, discount_scope, amount, ticket_type_ids, max_uses, expires_at, created_at, updated_at)
         VALUES (1, 1, 'HEMAT10', 'percent', 'per_ticket', 10, '[1]', 20, '2027-01-31T16:59:59.000Z', ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO event_questions (id, event_id, applies_to, ticket_type_ids, type, title, options, required, sort, created_at, updated_at)
         VALUES (1, 1, 'attendee', '[1]', 'text', 'Ukuran celemek', '["S","M","L"]', 1, 0, ?, ?)`,
        iso, iso,
      )

      // Date change (moved date 1, cancelled date 2).
      sql.exec(
        `INSERT INTO event_date_changes (id, event_id, date_id, kind, old_starts_at, old_ends_at, new_starts_at, new_ends_at, reason, notify, by_mail, refund_until, last_order_id, mail_cursor, mail_done, actor, created_at)
         VALUES (1, 1, 1, 'moved', '2027-01-09T02:00:00.000Z', '2027-01-09T05:00:00.000Z', '2027-01-16T02:00:00.000Z', '2027-01-16T05:00:00.000Z', 'Ruangan direnovasi', 1, 1, '2027-01-12T16:59:59.000Z', 1, 1, 1, 'admin', ?)`,
        iso,
      )

      // Orders (completed + needs_refund), items, charges, attendees, answers, log, payment, refund target, contact note.
      sql.exec(
        `INSERT INTO event_orders (id, code, token, event_id, date_id, status, name, email, phone, subtotal, discount, tax, fee, total, refunded, promo_code_id, payment_method, payment_ref, paid_at, source, notes, origin, date_change_id, completed_at, created_at, updated_at)
         VALUES (1, 'AC-20261230-001', 'tok-order-1', 1, 1, 'completed', 'Sari Dewi', 'sari@example.test', '628123456789', 100000, 10000, 9900, 0, 99900, 0, 1, 'duitku', 'DTK-REF-1', ?, 'online', 'Datang pagi', 'https://acara.example.test', NULL, ?, ?, ?),
                (2, 'AC-20261230-002', 'tok-order-2', 1, 2, 'needs_refund', 'Doni Pratama', '', '628987654321', 100000, 0, 11000, 0, 111000, 0, NULL, 'transfer', NULL, ?, 'manual', 'Tidak bisa hadir', 'https://acara.example.test', 1, ?, ?, ?)`,
        iso, iso, iso, iso, iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO event_order_items (id, order_id, ticket_type_id, tier_id, kind, name, unit_price, quantity, cancelled, discount, tax, fee)
         VALUES (1, 1, 1, 1, 'ticket', 'Reguler - Early Bird', 100000, 1, 0, 10000, 9900, 0),
                (2, 2, 1, 1, 'ticket', 'Reguler - Early Bird', 100000, 1, 0, 0, 11000, 0)`,
      )
      sql.exec(
        `INSERT INTO event_order_item_charges (id, order_item_id, tax_fee_id, name, kind, amount)
         VALUES (1, 1, 1, 'PPN', 'tax', 9900)`,
      )
      sql.exec(
        `INSERT INTO event_attendees (id, code, order_id, order_item_id, event_id, date_id, ticket_type_id, name, email, phone, status, notes, created_at)
         VALUES (1, 'TKT-0001', 1, 1, 1, 1, 1, 'Sari Dewi', 'sari@example.test', '628123456789', 'active', 'VIP', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO event_answers (id, order_id, attendee_id, question_id, value)
         VALUES (1, 1, 1, 1, '"M"')`,
      )
      sql.exec(
        `INSERT INTO event_order_log (id, order_id, action, actor, detail, created_at)
         VALUES (1, 1, 'paid', 'duitku', 'QRIS lunas', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO event_payments (id, order_id, merchant_order_id, method, amount, status, reference, qr_string, expires_at, paid_at, checked_at, created_at)
         VALUES (1, 1, 'AC-20261230-001-1', 'qris', 99900, 'paid', 'DTK-REF-1', '000201010212EXAMPLE', '2026-12-30T03:30:00.000Z', ?, ?, ?)`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO event_refund_targets (order_id, bank, number, holder, created_at)
         VALUES (2, 'BCA', '1234567890', 'Doni Pratama', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO event_change_contacts (change_id, order_id, actor, created_at)
         VALUES (1, 2, 'admin', ?)`,
        iso,
      )

      // Check-in list, check-in record, and custom email template.
      sql.exec(
        `INSERT INTO event_checkin_lists (id, event_id, name, description, ticket_type_ids, date_id, code, access_code, show_order, show_notes, show_answers, created_at, updated_at)
         VALUES (1, 1, 'Pintu Utama', 'Semua peserta', '[1]', 1, 'CHK-MAIN-01', '123456', 1, 1, 1, ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO event_checkins (id, list_id, attendee_id, action, actor, created_at)
         VALUES (1, 1, 1, 'in', 'petugas', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO event_mail_templates (id, event_id, kind, enabled, subject, heading, body, button, updated_at)
         VALUES (1, 1, 'paid', 1, 'Tiket Workshop Keramik', 'Terima kasih', 'Sampai jumpa di lokasi.', 'Lihat tiket', ?)`,
        iso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migration from 0.4.3 -> 0.4.4, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      return { beforeMigrations, beforeMcpGrantHasName, afterMigrations, afterMcpGrantHasName, eventTables, before, after }
    })

    // Guard against forgetting a GelarEvent data table when a future migration adds one.
    expect(result.eventTables).toEqual(
      SEEDED_TABLES.map(table => table.name).filter(name => name === 'events' || name.startsWith('event_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V043_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V043_MIGRATIONS.length)
    expect(result.beforeMcpGrantHasName).toBe(false)

    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(migration => migration.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))
    expect(result.afterMcpGrantHasName).toBe(true)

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

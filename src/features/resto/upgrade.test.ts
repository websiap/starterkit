// Upgrade check: rewinds a fresh database to the exact schema of resto/v0.3.1, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even when mcp is disabled), and every resto data
// table, applies the migrations added for 0.3.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V031_MIGRATIONS = [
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
  'resto_0001_company',
  'resto_0002_outlet_setup',
  'resto_0003_catalog_menu',
  'resto_0004_bills',
  'resto_0005_fulfillment',
  'resto_0006_settlement',
  'resto_0007_live_events',
  'resto_0008_flow_options',
  'resto_0009_shifts',
  'resto_0010_default_station',
  'resto_0011_screens',
  'resto_0012_customer_display',
  'resto_0013_waiter_screen',
  'resto_0014_charges',
  'resto_0015_refunds',
  'resto_0016_fewer_writes',
  'resto_0017_history_on_line',
  'resto_0018_slide_chunks',
  'resto_0019_screen_bill',
] as const

// Every table that keeps data in resto (plus mcp_grants, altered by mcp_0004_token_names even though mcp is disabled).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients,
// resto_screen_pairings) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'resto_companies', orderBy: 'id' },
  { name: 'resto_outlets', orderBy: 'id' },
  { name: 'resto_members', orderBy: 'company_id, user_id' },
  { name: 'resto_outlet_staff', orderBy: 'outlet_id, user_id' },
  { name: 'resto_audit', orderBy: 'id' },
  { name: 'resto_stations', orderBy: 'id' },
  { name: 'resto_station_staff', orderBy: 'station_id, user_id' },
  { name: 'resto_tables', orderBy: 'id' },
  { name: 'resto_categories', orderBy: 'id' },
  { name: 'resto_products', orderBy: 'id' },
  { name: 'resto_modifiers', orderBy: 'id' },
  { name: 'resto_product_modifiers', orderBy: 'product_id, modifier_id' },
  { name: 'resto_menu_items', orderBy: 'outlet_id, product_id' },
  { name: 'resto_outlet_modifiers', orderBy: 'outlet_id, modifier_id' },
  { name: 'resto_bills', orderBy: 'id' },
  { name: 'resto_bill_items', orderBy: 'id' },
  { name: 'resto_bill_item_modifiers', orderBy: 'item_id, modifier_id' },
  { name: 'resto_bill_counters', orderBy: 'outlet_id, business_date' },
  { name: 'resto_operations', orderBy: 'outlet_id, key' },
  { name: 'resto_item_events', orderBy: 'id' },
  { name: 'resto_settlements', orderBy: 'id' },
  { name: 'resto_payments', orderBy: 'id' },
  { name: 'resto_receipts', orderBy: 'id' },
  { name: 'resto_shift_counters', orderBy: 'outlet_id, business_date' },
  { name: 'resto_shifts', orderBy: 'id' },
  { name: 'resto_cash_movements', orderBy: 'id' },
  { name: 'resto_screens', orderBy: 'id' },
  { name: 'resto_screen_stations', orderBy: 'screen_id, station_id' },
  { name: 'resto_customer_displays', orderBy: 'outlet_id' },
  { name: 'resto_display_slides', orderBy: 'id' },
  { name: 'resto_display_slide_chunks', orderBy: 'slide_id, seq' },
  { name: 'resto_refunds', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const restoTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'resto_%' AND name <> 'resto_screen_pairings' ORDER BY name")
    .toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from resto/v0.3.1 to 0.3.2', () => {
  it('keeps every account, setting, starter row, and resto row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const day = '2026-12-30'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by resto/v0.3.1.
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeNewState = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }
      const restoTables = restoTablesIn(sql)

      // Starter accounts, settings, Google identity, recovery code, verified email, brand asset, and an older MCP grant.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Resto', '', 1, ''),
                (2, 'kasir1', 'pbkdf2$kasir', 'member', 0, 1, ?, 'Siti Kasir', '', 1, 'siti@contoh.id'),
                (3, 'dapur1', 'pbkdf2$dapur', 'member', 0, 1, ?, 'Budi Dapur', '', 1, '')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"Resto Nusantara"', ?, 1),
         ('auth.publicSignup', 'false', ?, 1)`,
        iso, iso,
      )
      sql.exec(
        "INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)",
      )
      sql.exec(
        'INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)',
        hash('a'), now,
      )
      sql.exec(
        "INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('siti@contoh.id', 2, 1)",
      )
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.id/client', 'https://resto.contoh.id/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // Company, outlets, members, staff, audit, stations, tables.
      sql.exec(
        `INSERT INTO resto_companies (id, name, created_by, created_at)
         VALUES (1, 'Resto Nusantara', 1, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_outlets (id, company_id, code, name, address, timezone, active, created_at, receipt_header, receipt_footer, two_step_kitchen, waiter_screen, auto_close, service_bps, tax_bps, rounding, cashier_discount_pct)
         VALUES (1, 1, 'PST', 'Outlet Pusat', 'Jl. Sudirman No. 1', 'Asia/Jakarta', 1, ?, 'Resto Nusantara', 'Terima kasih', 1, 1, 0, 500, 1000, 100, 20)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_members (company_id, user_id, is_admin, active, created_at) VALUES
         (1, 1, 1, 1, ?),
         (1, 2, 0, 1, ?),
         (1, 3, 0, 1, ?)`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO resto_outlet_staff (outlet_id, company_id, user_id, role, created_at) VALUES
         (1, 1, 2, 'cashier', ?),
         (1, 1, 3, 'kitchen', ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO resto_audit (id, company_id, outlet_id, actor_user_id, entity, entity_id, action, reason, at, detail)
         VALUES (1, 1, 1, 1, 'outlet', '1', 'outlet.create', NULL, ?, 'Outlet Pusat')`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_stations (id, outlet_id, name, active, created_at)
         VALUES (1, 1, 'Dapur', 1, ?)`,
        iso,
      )
      sql.exec(
        'INSERT INTO resto_station_staff (station_id, outlet_id, user_id) VALUES (1, 1, 3)',
      )
      sql.exec(
        `INSERT INTO resto_tables (id, outlet_id, label, area, capacity, active, created_at)
         VALUES (1, 1, 'M1', 'Dalam', 4, 1, ?)`,
        iso,
      )

      // Catalog and outlet menu.
      sql.exec(
        `INSERT INTO resto_categories (id, company_id, name, active, created_at)
         VALUES (1, 1, 'Makanan', 1, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_products (id, company_id, category_id, name, description, active, created_at)
         VALUES (1, 1, 1, 'Nasi Goreng', 'Nasi goreng kampung', 1, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_modifiers (id, company_id, name, active, created_at)
         VALUES (1, 1, 'Telur Mata Sapi', 1, ?)`,
        iso,
      )
      sql.exec(
        'INSERT INTO resto_product_modifiers (product_id, modifier_id, company_id, required, is_default) VALUES (1, 1, 1, 0, 0)',
      )
      sql.exec(
        'INSERT INTO resto_menu_items (outlet_id, product_id, company_id, price, published, available, station_id, skip_kitchen) VALUES (1, 1, 1, 30000, 1, 1, 1, 0)',
      )
      sql.exec(
        'INSERT INTO resto_outlet_modifiers (outlet_id, modifier_id, company_id, price, available) VALUES (1, 1, 1, 5000, 1)',
      )

      // Shifts and cash movement.
      sql.exec(
        "INSERT INTO resto_shift_counters (outlet_id, business_date, last_seq) VALUES (1, ?, 1)",
        day,
      )
      sql.exec(
        `INSERT INTO resto_shifts (id, outlet_id, company_id, number, business_date, user_id, opening_float, opened_at, closed_at, closed_by, counted, expected, difference, note, forced)
         VALUES (1, 1, 1, 'PST-20261230-S01', ?, 2, 100000, ?, NULL, NULL, NULL, NULL, NULL, '', 0)`,
        day, iso,
      )
      sql.exec(
        `INSERT INTO resto_cash_movements (id, shift_id, outlet_id, kind, amount, reason, actor_user_id, at)
         VALUES (1, 1, 1, 'IN', 50000, 'Tambahan kembalian', 2, ?)`,
        iso,
      )

      // Bills, items, modifiers, counters, operations, item events.
      sql.exec(
        'INSERT INTO resto_bill_counters (outlet_id, business_date, last_seq) VALUES (1, ?, 2)',
        day,
      )
      sql.exec(
        `INSERT INTO resto_bills (id, outlet_id, company_id, number, business_date, seq, service_type, service_mode, status, table_id, customer_name, notes, created_by, created_at, canceled_by, canceled_at, cancel_reason, closed_by, closed_at, discount_kind, discount_value, discount_reason, discount_limit)
         VALUES (1, 1, 1, 'PST-20261230-001', ?, 1, 'DINE_IN', 'PREPAID', 'PAID', 1, 'Andi', '', 2, ?, NULL, NULL, NULL, 2, ?, 'PERCENT', 10, 'Promo akhir tahun', 20),
                (2, 1, 1, 'PST-20261230-002', ?, 2, 'TAKEAWAY', 'PREPAID', 'OPEN', NULL, 'Rina', 'Tanpa sambal', 2, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
        day, iso, iso, day, iso,
      )
      sql.exec(
        `INSERT INTO resto_bill_items (id, bill_id, outlet_id, company_id, product_id, product_name, unit_price, qty, note, station_id, station_name, skip_kitchen, status, status_reason, status_changed_by, status_changed_at, created_by, created_at, sent_at, history)
         VALUES (1, 1, 1, 1, 1, 'Nasi Goreng', 30000, 1, '', 1, 'Dapur', 0, 'DELIVERED', NULL, 3, ?, 2, ?, ?, '[{"to":"SENT","at":"2026-12-30T10:01:00.000Z"}]')`,
        iso, iso, iso,
      )
      sql.exec(
        "INSERT INTO resto_bill_item_modifiers (item_id, modifier_id, name, price) VALUES (1, 1, 'Telur Mata Sapi', 5000)",
      )
      sql.exec(
        `INSERT INTO resto_operations (outlet_id, key, kind, payload, result, created_at)
         VALUES (1, 'op-key-0001', 'bill.create', '{"tableId":1}', '{"billId":1}', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_item_events (id, item_id, from_status, to_status, actor_user_id, at, reason, settled)
         VALUES (1, 1, 'ADDED', 'SENT', 2, ?, NULL, 0)`,
        iso,
      )

      // Settlement, payment, receipt, and refund.
      sql.exec(
        `INSERT INTO resto_settlements (id, bill_id, outlet_id, company_id, business_date, total, cash_tendered, cash_change, settled_by, settled_at, shift_id, subtotal, discount, service, tax, rounding)
         VALUES (1, 1, 1, 1, ?, 36400, 50000, 13600, 2, ?, 1, 35000, 3500, 1575, 3308, 17)`,
        day, iso,
      )
      sql.exec(
        `INSERT INTO resto_payments (id, settlement_id, bill_id, outlet_id, company_id, method, amount, reference, actor_user_id, at)
         VALUES (1, 1, 1, 1, 1, 'CASH', 36400, NULL, 2, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_receipts (id, bill_id, settlement_id, outlet_id, snapshot, created_at)
         VALUES (1, 1, 1, 1, '{"number":"PST-20261230-001","total":36400}', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_refunds (id, bill_id, settlement_id, outlet_id, company_id, business_date, total, cash, shift_id, reason, refunded_by, refunded_at)
         VALUES (1, 1, 1, 1, 1, ?, 36400, 36400, 1, 'Salah pesan', 1, ?)`,
        day, iso,
      )

      // Kiosk screens, station links, customer display, promo slide and chunk.
      sql.exec(
        `INSERT INTO resto_screens (id, outlet_id, kind, name, token_hash, paired_by, created_at, last_seen_at, revoked_at, active_bill_id)
         VALUES (1, 1, 'kitchen', 'Layar Dapur', ?, 1, ?, ?, NULL, NULL),
                (2, 1, 'customer', 'Layar Kasir 1', ?, 1, ?, ?, NULL, 2)`,
        hash('c'), iso, iso, hash('d'), iso, iso,
      )
      sql.exec(
        'INSERT INTO resto_screen_stations (screen_id, outlet_id, station_id) VALUES (1, 1, 1)',
      )
      sql.exec(
        `INSERT INTO resto_customer_displays (outlet_id, enabled, theme, show_items, thank_you_seconds, slide_seconds, welcome_text, ticker_text, active_bill_id, updated_at)
         VALUES (1, 1, 'light', 1, 6, 8, 'Selamat datang!', 'Promo akhir tahun', 2, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO resto_display_slides (id, outlet_id, mime, sort_order, created_at)
         VALUES (1, 1, 'image/png', 0, ?)`,
        iso,
      )
      sql.exec(
        'INSERT INTO resto_display_slide_chunks (slide_id, seq, data) VALUES (1, 0, ?)',
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.3.1 -> 0.3.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }

      return { beforeMigrations, beforeNewState, afterMigrations, restoTables, before, after, newTables }
    })

    // Guard against forgetting a resto data table when a future migration adds one.
    expect(result.restoTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('resto_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V031_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V031_MIGRATIONS.length)
    expect(result.beforeNewState).toEqual({
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.newTables).toEqual({ auth_google_waiting: 0 })
  })
})

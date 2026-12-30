// Upgrade check: builds a database at release shopkit/v0.1.1, fills the account and main shop tables, applies every
// migration added for 0.2.0, and proves every pre-existing row is still there with expected defaults on new columns.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const ADDED_IN_0_2_0 = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
  'shopkit_0039_tracking_url',
  'shopkit_0040_reviews',
  'shopkit_0041_review_template',
  'shopkit_0042_tracked_at',
] as const

const ADDED_AFTER_0_2_0 = [
  'shopkit_0043_turnover',
  'shopkit_0044_points',
] as const

const readRows = (sql: SqlStorage, table: string, orderBy = 'rowid') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(column => column.name)

const pickColumns = (row: Record<string, SqlStorageValue>, columns: string[]) =>
  Object.fromEntries(columns.map(column => [column, row[column]]))

const MIGRATIONS_0_2_0 = migrations.filter(m => !(ADDED_AFTER_0_2_0 as readonly string[]).includes(m.name))
const MIGRATIONS_0_1_1 = MIGRATIONS_0_2_0.filter(m => !(ADDED_IN_0_2_0 as readonly string[]).includes(m.name))

const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'shopkit_categories', orderBy: 'id' },
  { name: 'shopkit_products', orderBy: 'id' },
  { name: 'shopkit_price_rules', orderBy: 'product_id, position' },
  { name: 'shopkit_stock_rules', orderBy: 'id' },
  { name: 'shopkit_weight_rules', orderBy: 'product_id, position' },
  { name: 'shopkit_couriers', orderBy: 'id' },
  { name: 'shopkit_courier_rates', orderBy: 'courier_id, region' },
  { name: 'shopkit_bank_accounts', orderBy: 'id' },
  { name: 'shopkit_reseller_groups', orderBy: 'id' },
  { name: 'shopkit_customers', orderBy: 'id' },
  { name: 'shopkit_customer_addresses', orderBy: 'id' },
  { name: 'shopkit_orders', orderBy: 'id' },
  { name: 'shopkit_order_items', orderBy: 'order_id, position' },
  { name: 'shopkit_shipments', orderBy: 'id' },
  { name: 'shopkit_shipment_items', orderBy: 'shipment_id, position' },
  { name: 'shopkit_discounts', orderBy: 'id' },
  { name: 'shopkit_bundles', orderBy: 'id' },
  { name: 'shopkit_pages', orderBy: 'id' },
  { name: 'shopkit_po_periods', orderBy: 'id' },
  { name: 'shopkit_po_items', orderBy: 'id' },
  { name: 'shopkit_po_members', orderBy: 'id' },
  { name: 'shopkit_po_entries', orderBy: 'id' },
] as const

describe('upgrade from shopkit/v0.1.1 to 0.2.0', () => {
  it('keeps every account and store row intact and sets safe defaults on new columns', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_instance, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      const now = 1_766_000_000_000
      const fp = 'a'.repeat(64)

      applyMigrations(storage, MIGRATIONS_0_1_1)
      const recordedBefore = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)

      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'owner', 'hash-owner', 'admin', 0, 1, '2026-12-01T00:00:00.000Z')",
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Toko Berkah\"', '2026-12-01T00:00:00.000Z', 1)",
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'manual', 'https://shop.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 86_400_000, now + 86_400_000, now,
      )
      sql.exec("INSERT INTO shopkit_categories (id, name, slug, position) VALUES (1, 'Atasan', 'atasan', 0)")
      sql.exec(
        `INSERT INTO shopkit_products (id, code, name, slug, description, visibility, category_id, price_min, price_max, stock_total, created_at, updated_at)
         VALUES (1, 'P-ABCDE', 'Kaos Polos', 'kaos-polos', 'Katun lembut', 'public', 1, 50000, 50000, 10, ?, ?)`,
        now, now,
      )
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'KAOS-01', 10)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 250)')
      sql.exec(
        "INSERT INTO shopkit_couriers (id, name, mode, note, image, hidden, position, created_at) VALUES (1, 'JNE REG', 'checkout', 'Kirim harian', NULL, 0, 0, ?)",
        now,
      )
      sql.exec("INSERT INTO shopkit_courier_rates (courier_id, region, position, kind, price, estimate) VALUES (1, '', 0, 'per_kg', 15000, '2-3 hari')")
      sql.exec("INSERT INTO shopkit_bank_accounts (id, position, bank, name, number) VALUES (1, 0, 'BCA', 'Toko Berkah', '1234567890')")
      sql.exec("INSERT INTO shopkit_reseller_groups (id, name, notes, created_at) VALUES (1, 'Gold', 'Grup utama', ?)", now)
      sql.exec(
        `INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, password_hash, tags, notes, created_at, updated_at, reseller_group_id)
         VALUES (1, 'C-ABCDE', 'Budi', 'Santoso', 'budi@example.com', '081234567890', 0, 'login', 'hash-budi', '[]', '', ?, ?, 1)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO shopkit_customer_addresses (id, customer_id, position, name, phone, district, address, postal_code)
         VALUES (1, 1, 0, 'Budi Santoso', '081234567890', '35.78.01', 'Jl. Melati 1', '60222')`,
      )
      sql.exec(
        `INSERT INTO shopkit_orders (
           id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
           courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code,
           subtotal, discount, total, payment_status, shipping_status, stock_status, staff_note, paid_at, created_at, updated_at
         ) VALUES (
           1, 'TB-261201000001', 'secret-1', 1, 'store', 'budi@example.com', 'Budi Santoso', '081234567890', '35.78.01', 'Karang Pilang, Kota Surabaya', 'Jl. Melati 1', '60222',
           1, 0, 'JNE REG', '2-3 hari', 15000, 250, 'transfer', 123,
           50000, 0, 65123, 'paid', 'delivered', 'reduced', 'Aman', ?, ?, ?
         )`,
        now, now, now,
      )
      sql.exec(
        `INSERT INTO shopkit_order_items (
           order_id, position, product_id, product_code, name, variant, combo, sku, stock_rule_id, image, price, grams, qty
         ) VALUES (1, 0, 1, 'P-ABCDE', 'Kaos Polos', '', '[]', 'KAOS-01', 1, NULL, 50000, 250, 1)`,
      )
      sql.exec(
        "INSERT INTO shopkit_shipments (id, order_id, courier, resi, actor_id, created_at, updated_at) VALUES (1, 1, 'JNE REG', 'JNE001', 1, ?, ?)",
        now, now,
      )
      sql.exec('INSERT INTO shopkit_shipment_items (shipment_id, position, qty) VALUES (1, 0, 1)')
      sql.exec(
        `INSERT INTO shopkit_discounts (id, public_id, name, type, value, code, stackable, active, created_at, updated_at)
         VALUES (1, 'I-ABCDE', 'Buka Toko', 'amount', 10000, 'BUKA10', 1, 1, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO shopkit_bundles (id, code, name, slug, description, image, visibility, price_type, price_value, created_at, updated_at)
         VALUES (1, 'B-ABCDE', 'Paket Hemat', 'paket-hemat', 'Hemat', NULL, 'public', 'cut', 5000, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO shopkit_pages (id, title, slug, body, visibility, position, created_at, updated_at)
         VALUES (1, 'Tentang Kami', 'tentang-kami', 'Halo', 'public', 0, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO shopkit_po_periods (id, code, name, status, visibility, group_ids, reduce_percent, grace_days, created_at, updated_at)
         VALUES (1, 'PO-ABCDE', 'Cetakan 1', 'draft', 'groups', '[1]', 20, 5, ?, ?)`,
        now, now,
      )
      sql.exec('INSERT INTO shopkit_po_items (id, period_id, product_id, position) VALUES (1, 1, 1, 0)')
      sql.exec(
        "INSERT INTO shopkit_po_members (id, period_id, customer_id, name, group_id, group_name, created_at) VALUES (1, 1, 1, 'Budi', 1, 'Gold', ?)",
        now,
      )
      sql.exec(
        "INSERT INTO shopkit_po_entries (id, member_id, item_id, combo, variant, qty, wanted, updated_at) VALUES (1, 1, 1, '[]', '', 2, 0, ?)",
        now,
      )

      const before = new Map(SEEDED_TABLES.map(({ name, orderBy }) => [name, { columns: columnNames(sql, name), rows: readRows(sql, name, orderBy) }]))
      const templatesBefore = readRows(sql, 'shopkit_whatsapp_templates', 'position')

      // Upgrade to 0.2.0 and ensure re-running is a no-op.
      applyMigrations(storage, MIGRATIONS_0_2_0)
      applyMigrations(storage, MIGRATIONS_0_2_0)

      const recordedAfter = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)
      const diffs = SEEDED_TABLES.flatMap(({ name, orderBy }) => {
        const snapshot = before.get(name)!
        const afterRows = readRows(sql, name, orderBy).map(row => pickColumns(row, snapshot.columns))
        return JSON.stringify(afterRows) === JSON.stringify(snapshot.rows) ? [] : [{ name, before: snapshot.rows, after: afterRows }]
      })
      const templatesAfter = readRows(sql, 'shopkit_whatsapp_templates', 'position')
      const newColumns = {
        grantName: sql.exec<{ name: string }>('SELECT name FROM mcp_grants WHERE id = 1').one().name,
        trackingUrl: sql.exec<{ tracking_url: string }>('SELECT tracking_url FROM shopkit_couriers WHERE id = 1').one().tracking_url,
        reviewStats: sql.exec<{ review_count: number; review_sum: number }>('SELECT review_count, review_sum FROM shopkit_products WHERE id = 1').one(),
        trackedAt: sql.exec<{ tracked_at: number | null }>('SELECT tracked_at FROM shopkit_orders WHERE id = 1').one().tracked_at,
      }
      const newTables = {
        googleWaiting: hasTable(sql, 'auth_google_waiting') && readRows(sql, 'auth_google_waiting').length,
        reviews: hasTable(sql, 'shopkit_reviews') && readRows(sql, 'shopkit_reviews').length,
      }
      return { recordedBefore, recordedAfter, diffs, templatesBefore, templatesAfter, newColumns, newTables }
    })

    expect(new Set(result.recordedAfter)).toEqual(new Set(MIGRATIONS_0_2_0.map(m => m.name)))
    expect(result.recordedAfter.length).toBe(MIGRATIONS_0_2_0.length)
    expect(result.recordedAfter.slice(result.recordedBefore.length)).toEqual([...ADDED_IN_0_2_0])
    expect(result.diffs).toEqual([])
    expect(result.templatesAfter.slice(0, result.templatesBefore.length)).toEqual(result.templatesBefore)
    expect(result.templatesAfter.slice(result.templatesBefore.length)).toEqual([
      expect.objectContaining({
        name: 'Minta Ulasan',
        position: Math.max(...result.templatesBefore.map(t => Number(t.position))) + 1,
      }),
    ])
    expect(result.newColumns).toEqual({
      grantName: '',
      trackingUrl: '',
      reviewStats: { review_count: 0, review_sum: 0 },
      trackedAt: 0,
    })
    expect(result.newTables).toEqual({ googleWaiting: 0, reviews: 0 })
  })
})

describe('upgrade from shopkit/v0.2.0 (TC-64)', () => {
  it('adds shopkit_turnover without backfilling or changing existing orders and reports', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_instance, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      const now = 1_766_000_000_000

      applyMigrations(storage, MIGRATIONS_0_2_0)
      const recordedBefore = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)

      sql.exec(
        "INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-ONE01', 'Rina', '', 'rina@example.com', '081200000001', 0, 'login', ?, ?)",
        now, now,
      )
      const statuses: [number, string, string, string, number | null, number, number | null][] = [
        [1, 'TB-1', 'unpaid', 'unshipped', null, 60_000, null],
        [2, 'TB-2', 'paid', 'delivered', now, 110_000, null],
        [3, 'TB-3', 'paid', 'shipped', now, 80_000, null],
        [4, 'TB-4', 'refunded', 'unshipped', now, 90_000, 90_000],
        [5, 'TB-5', 'cancelled', 'unshipped', null, 50_000, null],
        [6, 'TB-6', 'paid', 'none', now, 40_000, null],
      ]
      for (const [id, num, pay, ship, paidAt, total, refund] of statuses) {
        sql.exec(
          `INSERT INTO shopkit_orders (
             id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
             courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code,
             subtotal, discount, total, payment_status, shipping_status, stock_status, staff_note, paid_at, refund_amount, created_at, updated_at
           ) VALUES (?, ?, ?, 1, 'store', 'rina@example.com', 'Rina', '081200000001', '35.78.01', 'Surabaya', 'Jl. A', '60222',
             1, 0, 'JNE', '', 10000, 200, 'transfer', 0, ?, 0, ?, ?, ?, 'reduced', '', ?, ?, ?, ?)`,
          id, num, `sec-${id}`, total - 10_000, total, pay, ship, paidAt, refund, now, now,
        )
      }

      const ordersBefore = readRows(sql, 'shopkit_orders', 'id')
      const sumBefore = sql.exec<{ paid_total: number; paid_count: number }>(
        "SELECT coalesce(sum(total), 0) AS paid_total, count(*) AS paid_count FROM shopkit_orders WHERE payment_status = 'paid'",
      ).one()

      applyMigrations(storage)
      applyMigrations(storage)

      const recordedAfter = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)
      const ordersAfter = readRows(sql, 'shopkit_orders', 'id')
      const sumAfter = sql.exec<{ paid_total: number; paid_count: number }>(
        "SELECT coalesce(sum(total), 0) AS paid_total, count(*) AS paid_count FROM shopkit_orders WHERE payment_status = 'paid'",
      ).one()
      const turnoverExists = hasTable(sql, 'shopkit_turnover')
      const turnoverCount = turnoverExists ? readRows(sql, 'shopkit_turnover').length : -1
      const pointsTables = {
        periods: hasTable(sql, 'shopkit_point_periods') ? readRows(sql, 'shopkit_point_periods').length : -1,
        entries: hasTable(sql, 'shopkit_point_entries') ? readRows(sql, 'shopkit_point_entries').length : -1,
        jobs: hasTable(sql, 'shopkit_settle_jobs') ? readRows(sql, 'shopkit_settle_jobs').length : -1,
      }
      return { recordedBefore, recordedAfter, ordersBefore, ordersAfter, sumBefore, sumAfter, turnoverExists, turnoverCount, pointsTables }
    })

    expect(result.recordedAfter.slice(result.recordedBefore.length)).toEqual([...ADDED_AFTER_0_2_0])
    expect(result.recordedAfter.length).toBe(migrations.length)
    expect(result.ordersAfter).toEqual(result.ordersBefore)
    expect(result.sumAfter).toEqual(result.sumBefore)
    expect(result.turnoverExists).toBe(true)
    expect(result.turnoverCount).toBe(0)
    expect(result.pointsTables).toEqual({ periods: 0, entries: 0, jobs: 0 })
  })
})

// Stage 1 proof (16e part 2): backup restore (TC-64) and row-cost measurements at 500 customers / 5,000 orders (TC-65).
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { applyMigrations, migrations } from '@/server/migrations'
import { putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { invalidateStorefrontCache } from './cache'
import { exportPointsPage, exportRedemptionsPage } from './exports'
import { post } from './ledger'
import { listOrders, paymentAction, shippingAction } from './order-admin'
import { createOrder, reportPayment } from './orders'
import { SHIPPABLE_PAYMENT_SQL } from './order'
import { pointSettings, pointsDue, runPointsAlarm, savePointSettings } from './points'
import plugin from './plugin'
import { dayIn } from './report'
import { homeFigures } from './reports'
import { actRedemption, cancelRedemption, listRedemptions, pointsExpiringDue, pointsSummary, redeemReward, saveReward, sendPointsExpiringNotices, storeRewards } from './rewards'
import { settleOrder } from './settle'
import { storeProduct } from './storefront'

const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const replaySql = (sql: SqlStorage, dump: string) => {
  const cleaned = dump.replace(/^\s*(BEGIN TRANSACTION|COMMIT|PRAGMA foreign_keys=OFF);\s*$/gm, '')
  sql.exec(cleaned)
}

const readRows = (sql: SqlStorage, table: string, orderBy = 'rowid') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const PAKET_B_TABLES = [
  'shopkit_turnover',
  'shopkit_point_periods',
  'shopkit_point_entries',
  'shopkit_settle_jobs',
  'shopkit_rewards',
  'shopkit_reward_windows',
  'shopkit_redemptions',
  'shopkit_redemption_points',
  'shopkit_point_expiry_notices',
] as const

const ADDED_AFTER_0_2_0 = new Set([
  'shopkit_0043_turnover',
  'shopkit_0044_points',
  'shopkit_0045_rewards',
  'shopkit_0046_count_pacing',
  'shopkit_0047_store_points_indexes',
  'shopkit_0048_orders_unshipped',
  'shopkit_0049_order_counts',
  'shopkit_0050_balance',
  'shopkit_0051_balance_expiry',
  'shopkit_0052_order_balance',
  'shopkit_0053_mixed_refunds',
  'shopkit_0054_point_convert',
  'shopkit_0055_affiliates',
  'shopkit_0056_order_affiliates',
  'shopkit_0057_commissions',
  'shopkit_0058_affiliate_payouts',
])

const measure = <T,>(sql: SqlStorage, fn: () => T): { result: T; read: number; written: number } => {
  let read = 0
  let written = 0
  const counted = new WeakSet<object>()
  const add = (cur: SqlStorageCursor<Record<string, SqlStorageValue>>) => {
    if (counted.has(cur)) return
    counted.add(cur)
    read += cur.rowsRead
    written += cur.rowsWritten
  }
  const pending: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
  const orig = sql.exec.bind(sql)
  ;(sql as unknown as { exec: (...args: unknown[]) => unknown }).exec = (...args: unknown[]) => {
    const cur = orig(...(args as [string, ...SqlStorageValue[]])) as SqlStorageCursor<Record<string, SqlStorageValue>>
    pending.push(cur)
    const oa = cur.toArray.bind(cur)
    const oo = cur.one.bind(cur)
    cur.toArray = () => { const out = oa(); add(cur); return out }
    cur.one = () => { const out = oo(); add(cur); return out }
    return cur
  }
  try {
    const result = fn()
    for (const cur of pending) add(cur)
    return { result, read, written }
  } finally {
    sql.exec = orig
  }
}

describe('16e part 2: backup restore & continuation (TC-64)', () => {
  it('restores a 0.2.0 dump into an empty DO and upgrades cleanly with zero points', async () => {
    const migs020 = migrations.filter((m) => !ADDED_AFTER_0_2_0.has(m.name))
    const t0 = jakarta(2026, 6, 15, 10)
    const dump020 = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      applyMigrations(storage, migs020)
      storage.sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-BKP01', 'Budi', 'budi@example.com', 0, 'login', ?, ?)", t0, t0)
      storage.sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (1, 'TU-1', 'sec1', 1, 'store', 'budi@example.com', 'Budi', '0812', '35.78.01', 'Surabaya', 'Jl. A', '60222',
          0, 'JNE', '', 10000, 200, 'transfer', 0, 50000, 0, 60000, 'paid', 'delivered', 'reduced', ?, ?, ?)`,
        t0, t0, t0,
      )
      return [...dumpChunks(storage.sql, { appName: 'Shopkit', username: 'admin', now: new Date(t0), mode: 'full' })].join('')
    })

    const after = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      replaySql(storage.sql, dump020)
      applyMigrations(storage)
      return {
        orders: readRows(storage.sql, 'shopkit_orders', 'id').length,
        customers: readRows(storage.sql, 'shopkit_customers', 'id').length,
        turnover: readRows(storage.sql, 'shopkit_turnover').length,
        entries: readRows(storage.sql, 'shopkit_point_entries').length,
      }
    })
    expect(after).toEqual({ orders: 1, customers: 1, turnover: 0, entries: 0 })
  })

  it('keeps zero Paket B tables out of backups (rowlessTables) and restores full 0.3.0 state with continuation', async () => {
    for (const table of PAKET_B_TABLES) {
      expect(plugin.rowlessTables).not.toContain(table)
    }

    const t0 = jakarta(2026, 6, 15, 10)
    const tok = 'a'.repeat(64)
    const sesHash = (await sessionHash(tok))!
    const snap = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'mail.enabled', true, 1)
      putSetting(sql, 'mail.host', 'smtp.example.com', 1)
      putSetting(sql, 'mail.fromAddress', 'toko@example.com', 1)
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-01-01', per: 10_000, when: 'arrived', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, t0, 'https://toko.example')

      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-ONE01', 'Budi', 'budi@example.com', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 365)

      // Closed 2025 period + open 2026 period
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2025-01-01', '2025-12-31', '2026-01-31', 10000, ?)", t0)
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (2, '2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: 1, delta: 20, kind: 'staff', reason: '2025', actorId: 1, at: t0 })
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: 1, delta: -20, kind: 'expire', reason: 'Hangus', actorId: null, at: t0 })
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: 2, delta: 100, kind: 'staff', reason: '2026', actorId: 1, at: t0 })

      // 2 paid orders: order 1 already settled & waiting for ready_at; order 2 not yet counted by running `count` job
      for (const id of [1, 2]) {
        sql.exec(
          `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
            pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
            payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, 1, 'store', 'budi@example.com', 'Budi', '0812', '35.78.01', 'Surabaya', 'Jl. A', '60222',
            0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'none', 'reduced', ?, ?, ?)`,
          id, `TB-${id}`, `s${id}`, t0 - (id === 1 ? 86_400_000 : 1000), t0 - 1000, t0 - 1000,
        )
      }
      sql.exec('INSERT INTO shopkit_turnover (order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready) VALUES (1, 1, NULL, \'2026-06-14\', 50000, 1, 2, ?, 0)', t0 + 1000)
      sql.exec("INSERT OR REPLACE INTO shopkit_settle_jobs (kind, from_day, after_id, next_at, day, done_today, done_total, total) VALUES ('count', '2026-01-01', 1, ?, '2026-06-15', 1, 1, 2)", t0)

      // Reward + 5 requests (waiting x3 for approve/reject/cancel, approved->done, rejected, cancelled)
      const rId = (saveReward(sql, { name: 'Voucher', points: 5, description: '', image: null, stock: 20, visible: true, position: 0, requires: 'none' }, null, t0) as { id: number }).id
      const mk = (k: string) => (redeemReward(storage, sesHash, { rewardId: rId, qty: 1, seen: storeRewards(sql, sesHash, t0)!.usable, seenPoints: 5, seenRequires: 'none' }, k, 'https://toko.example', t0) as { code: string }).code
      const wApprove = mk('w1')
      const wReject = mk('w2')
      const wCancel = mk('w3')
      const cDone = mk('d1')
      const cRej = mk('rj1')
      const cCan = mk('cn1')
      actRedemption(storage, 1, cDone, { action: 'approve', seenStatus: 'waiting' }, 'https://toko.example', t0)
      actRedemption(storage, 1, cDone, { action: 'done', note: 'OK', seenStatus: 'approved' }, 'https://toko.example', t0)
      actRedemption(storage, 1, cRej, { action: 'reject', reason: 'Stok kurang', seenStatus: 'waiting' }, 'https://toko.example', t0)
      cancelRedemption(storage, sesHash, cCan, t0)

      // Queued email in mail_outbox
      sql.exec(
        "INSERT INTO mail_outbox (to_address, subject, text_body, html_body, status, attempts, ref, created_at, next_attempt_at) VALUES ('budi@example.com', 'Queued Test', 'Hello', '<p>Hello</p>', 'pending', 0, 'test-ref', ?, ?)",
        t0, t0,
      )

      const dump = [...dumpChunks(sql, { appName: 'Shopkit', username: 'admin', now: new Date(t0), mode: 'full' })].join('')
      const tablesBefore = Object.fromEntries(PAKET_B_TABLES.map((t) => [t, readRows(sql, t)]))
      const outboxBefore = readRows(sql, 'mail_outbox', 'id')
      return { dump, tablesBefore, outboxBefore, rId, codes: { wApprove, wReject, wCancel, cDone, cRej, cCan } }
    })

    // Restore into fresh DO (sessions are rowless; re-add session for cancel check) and verify exact equality + continuation.
    const check = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      replaySql(sql, snap.dump)
      applyMigrations(storage)

      const tablesAfter = Object.fromEntries(PAKET_B_TABLES.map((t) => [t, readRows(sql, t)]))
      const outboxAfter = readRows(sql, 'mail_outbox', 'id')

      // Sessions are rowless (left out of backups by design), so create a fresh session as Budi.
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 365)

      const stockBefore = sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', snap.rId).one().stock
      const a1 = actRedemption(storage, 1, snap.codes.wApprove, { action: 'approve', seenStatus: 'waiting' }, '', t0 + 2000)
      const r1 = actRedemption(storage, 1, snap.codes.wReject, { action: 'reject', reason: 'Tolak pasca restore', seenStatus: 'waiting' }, '', t0 + 2000)
      const r2 = actRedemption(storage, 1, snap.codes.wReject, { action: 'reject', reason: 'Dua kali', seenStatus: 'waiting' }, '', t0 + 2000)
      const c1 = cancelRedemption(storage, sesHash, snap.codes.wCancel, t0 + 2000, 0)
      const c2 = cancelRedemption(storage, sesHash, snap.codes.wCancel, t0 + 2000, 0)
      const stockAfter = sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', snap.rId).one().stock

      // Run alarm: pending order 1 becomes ready (+5) and running count job settles order 2 and deletes job.
      runPointsAlarm(sql, t0 + 5000)
      const jobsLeft = readRows(sql, 'shopkit_settle_jobs').length
      // Advance past waitDays (7 days) so order 2 also becomes ready.
      runPointsAlarm(sql, t0 + 9 * 86_400_000)
      const readyCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_turnover WHERE ready = 1').one().n
      const outboxCount = sql.exec<{ n: number }>("SELECT count(*) AS n FROM mail_outbox WHERE ref = 'test-ref'").one().n

      return { tablesAfter, outboxAfter, a1, r1, r2, c1, c2, stockBefore, stockAfter, jobsLeft, readyCount, outboxCount }
    })

    expect(check.tablesAfter).toEqual(snap.tablesBefore)
    // `mail_outbox` is intentionally in the `mail` plugin's rowlessTables, so restored backups do not re-send queued emails.
    expect(check.outboxAfter).toEqual([])
    expect(check.a1).toMatchObject({ ok: true, status: 'approved' })
    expect(check.r1).toMatchObject({ ok: true, status: 'rejected' })
    expect(check.r2).toMatchObject({ status: 409 })
    expect(check.c1).toMatchObject({ ok: true, status: 'cancelled', voidedPoints: 0 })
    expect(check.c2).toMatchObject({ status: 409 })
    expect(check.stockAfter - check.stockBefore).toBe(2) // reject + cancel returned stock once each
    expect(check.jobsLeft).toBe(0)
    expect(check.readyCount).toBe(2)
    expect(check.outboxCount).toBe(0) // mail_outbox excluded from backup by design (no duplicate re-send)
  })
})

describe('16e part 2: TC-65 row costs & EXPLAIN QUERY PLAN (500 customers, 5,000 orders)', () => {
  it('measures every row cost in the SPEC Cost table and confirms public product page is unchanged', async () => {
    const t0 = jakarta(2026, 12, 20, 10)
    const tok = 'b'.repeat(64)
    const sesHash = (await sessionHash(tok))!

    const report = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'mail.enabled', true, 1)
      putSetting(sql, 'mail.host', 'smtp.example.com', 1)
      putSetting(sql, 'mail.fromAddress', 'toko@example.com', 1)
      putSetting(sql, 'mail.password', 'secret', 1)
      sql.exec("UPDATE users SET profile_email = 'staf@example.com' WHERE id = 1")

      // 1 public product
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-ONE01', 'Kaos Ukur', 'kaos-ukur', 'Desc', 'public', 50000, 50000, 5000, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 5000)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 200)')

      // 500 customers + 5,000 paid orders (10 per customer)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
        INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at)
        SELECT i, 'C-' || printf('%05d', i), 'Pel', '' || i, 'p' || i || '@example.com', '0812', 0, 'login', ?, ? FROM n`, t0, t0)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
        INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
        SELECT i, 'TB-' || printf('%06d', i), 's' || i, ((i - 1) % 500) + 1, 'store', 'p@example.com', 'Pel', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'reduced', ?, ?, ? FROM n`, t0 - 86_400_000, t0 - 86_400_000, t0 - 86_400_000)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 365)

      // Public product page with points OFF
      const prodOff = measure(sql, () => storeProduct(sql, 'kaos-ukur', null))
      const homeOff = measure(sql, () => homeFigures(sql))
      const akunOff = measure(sql, () => pointsSummary(sql, sesHash, t0))

      // Switch points ON with "sejak 1 Januari" (count job = 5,000 orders)
      savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-01-01', per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, t0, 'https://toko.example')
      const countBatch1 = measure(sql, () => runPointsAlarm(sql, t0))
      // Finish remaining count batches (unmeasured except total sum)
      let batches = 1
      let countTotalRead = countBatch1.read
      let countTotalWritten = countBatch1.written
      for (let step = 0; step < 30; step++) {
        const job = sql.exec("SELECT 1 FROM shopkit_settle_jobs WHERE kind = 'count'").toArray()
        if (!job.length) break
        const m = measure(sql, () => runPointsAlarm(sql, t0 + (step + 1) * 65_000))
        batches++
        countTotalRead += m.read
        countTotalWritten += m.written
      }

      // Public product page (cold cache!) & home with points ON
      invalidateStorefrontCache(sql)
      const prodOn = measure(sql, () => storeProduct(sql, 'kaos-ukur', null))
      const homeOn = measure(sql, () => homeFigures(sql))

      // 20 rewards + 500 redemptions
      for (let i = 0; i < 20; i++) saveReward(sql, { name: `Hadiah ${i}`, points: 5, description: '', image: null, stock: 1000, visible: true, position: i, requires: 'none' }, null, t0)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
        INSERT INTO shopkit_redemptions (code, customer_id, reward_id, reward_name, points_each, qty, stock_taken, points_total, voided_points, limit_year, status, requires, created_at, updated_at)
        SELECT 'RD-' || printf('%06d', i), ((i - 1) % 500) + 1, 1, 'Hadiah 0', 5, 1, 1, 5, 0, '2026', 'done', 'none', ?, ? FROM n`, t0, t0)

      // One new order from payment to ready points (order 5001)
      sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (5001, 'TB-005001', 's5001', 1, 'store', 'p1@example.com', 'Pel', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'reduced', ?, ?, ?)`,
        t0, t0, t0,
      )
      const orderPaidToReady = measure(sql, () => settleOrder(sql, 5001, t0))

      // Refund order 5001
      sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 50000 WHERE id = 5001")
      const refund = measure(sql, () => settleOrder(sql, 5001, t0))

      // Daily alarm with 0 orders waiting
      const alarm0 = measure(sql, () => runPointsAlarm(sql, t0 + 1000))

      // Daily alarm with 200 orders waiting
      sql.exec(`UPDATE shopkit_turnover SET ready = 0, ready_at = ? WHERE order_id <= 200`, t0 + 5000)
      const alarm200 = measure(sql, () => runPointsAlarm(sql, t0 + 6000))

      // Reads
      const akunOn = measure(sql, () => pointsSummary(sql, sesHash, t0))
      const akunPoin = measure(sql, () => storeRewards(sql, sesHash, t0))
      const adminPoints = measure(sql, () => pointSettings(sql, t0))
      const redemptionsList = measure(sql, () => listRedemptions(sql, { page: 1 }))
      const expPoints = measure(sql, () => exportPointsPage(sql, 0, 500))
      const expRedemptions = measure(sql, () => exportRedemptionsPage(sql, 0, 500, false))

      // Expiring emails (2027-01-15: inside 30 days before 2027-01-31)
      const tWarn = jakarta(2027, 1, 15, 10)
      const expiringDueBefore = measure(sql, () => pointsExpiringDue(sql, tWarn))
      let expiringRead = 0, expiringWritten = 0, expiringSteps = 0
      for (let i = 0; i < 15; i++) {
        const d = pointsExpiringDue(sql, tWarn)
        if (d === null || d > tWarn) break
        const m = measure(sql, () => sendPointsExpiringNotices(sql, tWarn))
        expiringRead += m.read; expiringWritten += m.written; expiringSteps++
      }
      const expiringDueAfter = measure(sql, () => pointsExpiringDue(sql, tWarn))

      // Closing year 2026 for 500 customers (2027-02-01 00:05 WIB)
      const tClose = jakarta(2027, 2, 1, 0, 5)
      let closeRead = 0, closeWritten = 0, closeSteps = 0
      for (let i = 0; i < 5; i++) {
        const closed = sql.exec<{ c: number | null }>('SELECT closed_at AS c FROM shopkit_point_periods WHERE id = 1').one().c
        if (closed !== null) break
        const m = measure(sql, () => runPointsAlarm(sql, tClose))
        closeRead += m.read; closeWritten += m.written; closeSteps++
      }

      // EXPLAIN QUERY PLAN for key queries
      const plans = {
        dueReady: sql.exec('EXPLAIN QUERY PLAN SELECT order_id FROM shopkit_turnover WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL AND ready_at <= ?', t0).toArray().map((r) => r.detail),
        countPreview: sql.exec('EXPLAIN QUERY PLAN SELECT count(*) FROM shopkit_orders WHERE paid_at IS NOT NULL AND paid_at >= ?', t0).toArray().map((r) => r.detail),
        histPage: sql.exec('EXPLAIN QUERY PLAN SELECT id, period_id, delta, after, kind, order_id, reason, at FROM shopkit_point_entries WHERE customer_id = 1 ORDER BY id DESC LIMIT 21').toArray().map((r) => r.detail),
        reqPage: sql.exec('EXPLAIN QUERY PLAN SELECT id, code FROM shopkit_redemptions WHERE customer_id = 1 ORDER BY id DESC LIMIT 21').toArray().map((r) => r.detail),
        expiring: sql.exec('EXPLAIN QUERY PLAN SELECT DISTINCT customer_id FROM shopkit_point_entries WHERE period_id = 1 AND customer_id > 0 ORDER BY customer_id ASC LIMIT 200').toArray().map((r) => r.detail),
      }

      return {
        prodOff: { read: prodOff.read, written: prodOff.written },
        prodOn: { read: prodOn.read, written: prodOn.written },
        homeOff: { read: homeOff.read, written: homeOff.written },
        homeOn: { read: homeOn.read, written: homeOn.written },
        akunOff: { read: akunOff.read, written: akunOff.written },
        akunOn: { read: akunOn.read, written: akunOn.written },
        akunPoin: { read: akunPoin.read, written: akunPoin.written },
        adminPoints: { read: adminPoints.read, written: adminPoints.written },
        redemptionsList: { read: redemptionsList.read, written: redemptionsList.written },
        expPoints: { read: expPoints.read, written: expPoints.written },
        expRedemptions: { read: expRedemptions.read, written: expRedemptions.written },
        orderPaidToReady: { read: orderPaidToReady.read, written: orderPaidToReady.written },
        refund: { read: refund.read, written: refund.written },
        alarm0: { read: alarm0.read, written: alarm0.written },
        alarm200: { read: alarm200.read, written: alarm200.written },
        count5000: { batches, batch1: { read: countBatch1.read, written: countBatch1.written }, totalRead: countTotalRead, totalWritten: countTotalWritten },
        expiring: { dueBefore: expiringDueBefore.read, steps: expiringSteps, read: expiringRead, written: expiringWritten, dueAfter: expiringDueAfter.read },
        close500: { steps: closeSteps, read: closeRead, written: closeWritten },
        plans,
      }
    })

    console.info('TC65_REPORT', JSON.stringify(report, null, 2))
    expect(report.prodOn).toEqual(report.prodOff)
    expect(report.akunPoin.read).toBeLessThan(200)
    expect(report.expiring.dueAfter).toBeLessThan(50)
  }, 60_000)

  it('prints exact text of all 5 Paket B emails and verifies points_expiring uses inclusive wording', async () => {
    const t0 = jakarta(2027, 1, 15, 10)
    const tok = 'c'.repeat(64)
    const sesHash = (await sessionHash(tok))!
    const emails = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, profile_email) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z', 'staf@example.com')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.name', 'Toko Uji', 1)
      putSetting(sql, 'mail.enabled', true, 1)
      putSetting(sql, 'mail.host', 'smtp.example.com', 1)
      putSetting(sql, 'mail.fromAddress', 'toko@example.com', 1)
      putSetting(sql, 'mail.password', 'secret', 1)
      savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2027-01-01', per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, t0, 'https://toko.example')
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-EML01', 'Budi', 'Santoso', 'budi@example.com', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 30)
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: 1, delta: 50, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
      const rId = (saveReward(sql, { name: 'Voucher Rp25.000', points: 5, description: '', image: null, stock: 10, visible: true, position: 0, requires: 'none' }, null, t0) as { id: number }).id
      sendPointsExpiringNotices(sql, t0)
      const c1 = (redeemReward(storage, sesHash, { rewardId: rId, qty: 1, seen: 50, seenPoints: 5, seenRequires: 'none' }, 'e1', 'https://toko.example', t0) as { code: string }).code
      actRedemption(storage, 1, c1, { action: 'approve', seenStatus: 'waiting' }, 'https://toko.example', t0)
      actRedemption(storage, 1, c1, { action: 'done', note: 'Kode: VCH-123', seenStatus: 'approved' }, 'https://toko.example', t0)
      const c2 = (redeemReward(storage, sesHash, { rewardId: rId, qty: 1, seen: 45, seenPoints: 5, seenRequires: 'none' }, 'e2', 'https://toko.example', t0) as { code: string }).code
      actRedemption(storage, 1, c2, { action: 'reject', reason: 'Stok fisik habis', seenStatus: 'waiting' }, 'https://toko.example', t0)
      return sql.exec<{ to_address: string; subject: string; text_body: string }>('SELECT to_address, subject, text_body FROM mail_outbox ORDER BY id').toArray()
    })
    console.info('PAKET_B_EMAILS', JSON.stringify(emails, null, 2))
    const expiring = emails.find((e) => e.subject.includes('akan hangus'))!
    expect(expiring.text_body).toContain('berlaku sampai 31 Jan 2027.')
    expect(expiring.text_body).toContain('Tukarkan paling lambat 31 Jan 2027.')
    expect(expiring.text_body).not.toContain('berlaku paling lambat')
    expect(expiring.text_body).not.toContain('sebelum tanggal itu')
    expect(emails.length).toBeGreaterThanOrEqual(5)
  })

  it('measures real base store order lifecycle (checkout -> proof -> confirm -> ship -> delivered) points off vs on, and Home query plans', async () => {
    const t0 = jakarta(2026, 12, 20, 10)
    const runLifecycle = (pointsOn: boolean) => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.bankTransfer', true, 1)
      putSetting(sql, 'shopkit.uniqueCode', 'add', 1)
      putSetting(sql, 'shopkit.uniqueCodeMax', 999, 1)
      sql.exec("INSERT INTO shopkit_bank_accounts (id, bank, name, number, position) VALUES (1, 'BCA', 'Toko Uji', '1234567890', 0)")
      sql.exec("INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES ('35.78.01', 3, 'Karang Pilang', '35.78', 'Karang Pilang, Kota Surabaya, Jawa Timur', 'karang pilang kota surabaya jawa timur')")
      sql.exec("INSERT INTO shopkit_postal_codes (district, code) VALUES ('35.78.01', '60221')")
      sql.exec("INSERT INTO shopkit_couriers (id, name, mode, note, hidden, position, created_at) VALUES (1, 'Kurir Kota', 'checkout', '', 0, 0, ?)", t0)
      sql.exec("INSERT INTO shopkit_courier_rates (courier_id, region, kind, price, estimate, position) VALUES (1, '', 'flat', 10000, '1-2 hari', 0)")
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-LIFE1', 'Kaos Ukur', 'kaos-ukur', 'Desc', 'public', 50000, 50000, 50, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 50)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 500)')
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-LIFE1', 'Budi', 'Uji', 'budi@example.com', '081234567890', 0, 'login', ?, ?)", t0, t0)
      const sesHash = 'd'.repeat(64)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 30)
      if (pointsOn) {
        savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-01-01', per: 10_000, when: 'arrived', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, t0, 'https://toko.example')
      }

      const checkout = measure(sql, () => createOrder(storage, {
        email: 'budi@example.com', name: 'Budi Uji', phone: '081234567890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000,
      }, 'ip:203.0.113.10', sesHash, null, t0))
      if (!('created' in checkout.result)) throw new Error(`checkout failed: ${JSON.stringify(checkout.result)}`)
      const { number, secret } = checkout.result.created
      const orderRow = sql.exec<{ id: number; total: number }>('SELECT id, total FROM shopkit_orders WHERE number = ?', number).one()
      const amount = orderRow.total

      const todayStr = dayIn(Date.now(), 'Asia/Jakarta')
      const proof = measure(sql, () => reportPayment(storage, number, secret, {
        transferDate: todayStr, accountId: 1, fromBank: 'BCA', fromName: 'Budi Uji', amount,
      }, 'media/proof-1.png', 'ip:203.0.113.10', null))
      if (!('ok' in proof.result)) throw new Error(`proof failed: ${JSON.stringify(proof.result)}`)
      const confirm = measure(sql, () => paymentAction(storage, 1, number, { action: 'paid' }, null))
      if (!confirm.result || !('ok' in confirm.result)) throw new Error(`confirm failed: ${JSON.stringify(confirm.result)}`)
      const ship = measure(sql, () => shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'JNE123456', items: null }, null))
      if (!ship.result || !('ok' in ship.result)) throw new Error(`ship failed: ${JSON.stringify(ship.result)}`)
      const deliver = measure(sql, () => shippingAction(storage, 1, number, { action: 'delivered' }, null))
      if (!deliver.result || !('ok' in deliver.result)) throw new Error(`deliver failed: ${JSON.stringify(deliver.result)}`)
      const ready = pointsOn ? measure(sql, () => runPointsAlarm(sql, Date.now() + 9 * 86_400_000)) : { read: 0, written: 0 }
      if (pointsOn) {
        const pts = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_entries').one().n
        if (pts < 1) throw new Error('expected ready alarm to write a point entry')
      }

      const total = {
        read: checkout.read + proof.read + confirm.read + ship.read + deliver.read + ready.read,
        written: checkout.written + proof.written + confirm.written + ship.written + deliver.written + ready.written,
      }
      const homePlans = {
        today: sql.exec("EXPLAIN QUERY PLAN SELECT count(*) FROM shopkit_orders WHERE created_at >= ? AND payment_status NOT IN ('cancelled','rejected','expired')", t0).toArray().map((r) => r.detail),
        confirmable: sql.exec("EXPLAIN QUERY PLAN SELECT count(*) FROM shopkit_orders WHERE payment_status = 'confirmable'").toArray().map((r) => r.detail),
        unshipped: sql.exec(`EXPLAIN QUERY PLAN SELECT count(*) FROM shopkit_orders WHERE payment_status IN ${SHIPPABLE_PAYMENT_SQL} AND shipping_status = 'unshipped'`).toArray().map((r) => r.detail),
        refund: sql.exec("EXPLAIN QUERY PLAN SELECT count(*) FROM shopkit_orders WHERE payment_status = 'refund_requested'").toArray().map((r) => r.detail),
      }
      return {
        steps: {
          checkout: { read: checkout.read, written: checkout.written },
          proof: { read: proof.read, written: proof.written },
          confirm: { read: confirm.read, written: confirm.written },
          ship: { read: ship.read, written: ship.written },
          deliver: { read: deliver.read, written: deliver.written },
          ready: { read: ready.read, written: ready.written },
        },
        total,
        homePlans,
      }
    })

    const off = await runLifecycle(false)
    const on = await runLifecycle(true)
    console.info('LIFECYCLE_REPORT', JSON.stringify({ off, on }, null, 2))
    expect(off.total.written).toBeGreaterThan(0)
    expect(on.total.written).toBeGreaterThan(off.total.written)
  })

  it('homeFigures & order list audit: 5,000 orders with 5 unshipped stays cheap after shopkit_0048_orders_unshipped', async () => {
    const t0 = jakarta(2026, 12, 20, 10)
    const audit = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-H001', 'Budi', 'Uji', 'b@example.com', '0812', 0, 'login', ?, ?)", t0, t0)
      // 4,990 delivered paid orders (older), 5 confirmable, 5 unshipped paid orders (today)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
        INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
        SELECT i, 'HM-' || printf('%06d', i), 's' || i, 1, 'store', 'b@example.com', 'Budi', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000,
          CASE WHEN i > 4995 THEN 'confirmable' ELSE 'paid' END,
          CASE WHEN i > 4990 AND i <= 4995 THEN 'unshipped' ELSE 'delivered' END,
          'reduced', ?, ?, ? FROM n`,
        t0 - 10 * 86_400_000, t0 - 10 * 86_400_000, t0 - 10 * 86_400_000)
      // Put the 10 latest orders on t0 (today in the test's now)
      sql.exec("UPDATE shopkit_orders SET created_at = ?, updated_at = ? WHERE id > 4990", t0, t0)

      const home = measure(sql, () => homeFigures(sql, t0))
      const ordAll = measure(sql, () => listOrders(sql, '?page=1&size=20'))
      const ordActive = measure(sql, () => listOrders(sql, '?tab=active&page=1&size=20'))
      const ordUnshipped = measure(sql, () => listOrders(sql, '?tab=unshipped&page=1&size=20'))
      const homePlans = {
        today: sql.exec(`EXPLAIN QUERY PLAN SELECT coalesce(sum(coalesce(total, subtotal - discount + coalesce(shipping_cost, 0)) - (SELECT coalesce(sum(refund_amount), 0) FROM shopkit_order_items i WHERE i.order_id = o.id)), 0) AS total, count(*) AS orders FROM shopkit_orders o WHERE created_at >= ? AND payment_status NOT IN ('failed','rejected','cancelled','expired')`, t0).toArray().map((r) => r.detail),
        confirmable: sql.exec("EXPLAIN QUERY PLAN SELECT count(*) AS n FROM shopkit_orders WHERE payment_status = 'confirmable'").toArray().map((r) => r.detail),
        unshipped: sql.exec(`EXPLAIN QUERY PLAN SELECT count(*) AS n FROM shopkit_orders WHERE payment_status IN ${SHIPPABLE_PAYMENT_SQL} AND shipping_status = 'unshipped'`).toArray().map((r) => r.detail),
        refund: sql.exec("EXPLAIN QUERY PLAN SELECT count(*) AS n FROM shopkit_orders WHERE payment_status = 'refund_requested'").toArray().map((r) => r.detail),
      }
      // Parity against brute-force scan across the same data
      const expectedUnshipped = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM shopkit_orders INDEXED BY shopkit_orders_created WHERE payment_status IN ${SHIPPABLE_PAYMENT_SQL} AND shipping_status = 'unshipped'`).one().n
      return {
        home: { result: home.result, read: home.read, written: home.written },
        ordAll: { total: ordAll.result.total, read: ordAll.read },
        ordActive: { total: ordActive.result.total, read: ordActive.read },
        ordUnshipped: { total: ordUnshipped.result.total, read: ordUnshipped.read },
        homePlans,
        expectedUnshipped,
      }
    })
    console.info('HOME_AUDIT', JSON.stringify(audit, null, 2))
    expect(audit.home.result.needs.unshipped).toBe(audit.expectedUnshipped)
    expect(audit.home.result.needs.confirmable).toBe(5)
    expect(audit.home.read).toBeLessThan(100)
    expect(audit.homePlans.unshipped.join(' ')).toMatch(/shopkit_orders_(unshipped|ship_id)/)
  })

  it('homeFigures matches full-table scan across randomized payment and shipping statuses', async () => {
    const t0 = jakarta(2026, 12, 20, 10)
    const payStatuses = ['unpaid', 'confirmable', 'processing', 'cod', 'failed', 'paid', 'rejected', 'cancelled', 'expired', 'refund_requested', 'refunded', 'refund_rejected', 'awaiting_shipping_cost'] as const
    const shipStatuses = ['unshipped', 'packed', 'partial', 'shipped', 'delivered', 'none', 'return_sent', 'return_received'] as const
    let seed = 20261231
    const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed }

    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      let id = 0
      for (let round = 0; round < 30; round++) {
        for (let k = 0; k < 10; k++) {
          id++
          const pay = payStatuses[next() % payStatuses.length]!
          const ship = shipStatuses[next() % shipStatuses.length]!
          const created = t0 - (next() % 14) * 86_400_000
          sql.exec(
            `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
              pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
              payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
             VALUES (?, ?, ?, NULL, 'store', 'r@example.com', 'R', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
              0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, ?, ?, 'reduced', ?, ?, ?)`,
            id, `RM-${id}`, `s${id}`, pay, ship, pay === 'paid' ? created : null, created, created,
          )
        }
        const got = homeFigures(sql, t0)
        const expected = sql.exec<{ confirmable: number; unshipped: number; refund: number }>(
          `SELECT
             coalesce(sum(CASE WHEN payment_status = 'confirmable' THEN 1 ELSE 0 END), 0) AS confirmable,
             coalesce(sum(CASE WHEN payment_status IN ${SHIPPABLE_PAYMENT_SQL} AND shipping_status = 'unshipped' THEN 1 ELSE 0 END), 0) AS unshipped,
             coalesce(sum(CASE WHEN payment_status = 'refund_requested' THEN 1 ELSE 0 END), 0) AS refund
           FROM shopkit_orders INDEXED BY shopkit_orders_created`,
        ).one()
        expect(got.needs).toEqual(expected)
      }
    })
  })
})

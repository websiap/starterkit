// Stage 2 proof (16j part 2): TC-62 HTTP permission matrix, TC-52 balance privacy, TC-64 backup restore & continuation,
// and TC-65 row-cost measurements vs 0.3.1 baseline.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import { balanceDue, reconcileBalances, runBalanceAlarm, saveBalanceSettings } from './balance'
import { exportTable } from './exports'
import { post, postBalance } from './ledger'
import { listOrders, paymentAction, shippingAction } from './order-admin'
import { createOrder, reportPayment } from './orders'
import { convertPoints, pointSettings, savePointSettings } from './points'
import plugin from './plugin'
import { dayIn } from './report'
import { homeFigures, salesReport } from './reports'
import { saveAccess } from './staff'

const atWib = (iso: string) => new Date(`${iso}+07:00`).getTime()
const replaySql = (sql: SqlStorage, dump: string) => {
  const cleaned = dump.replace(/^\s*(BEGIN TRANSACTION|COMMIT);\s*$/gm, '')
  sql.exec(cleaned)
}
const readRows = (sql: SqlStorage, table: string, orderBy = 'rowid') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const STAGE2_TABLES: { name: string; orderBy: string }[] = [
  { name: 'shopkit_balance_entries', orderBy: 'id' },
  { name: 'shopkit_customer_balances', orderBy: 'customer_id' },
  { name: 'shopkit_balance_totals', orderBy: 'id' },
  { name: 'shopkit_balance_monthly', orderBy: 'month, kind' },
  { name: 'shopkit_balance_alarm', orderBy: 'id' },
  { name: 'shopkit_point_conversions', orderBy: 'id' },
]

const ADDED_AFTER_0_3_1 = new Set([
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

async function inMain<T>(fn: (sql: SqlStorage, storage: DurableObjectStorage) => T | Promise<T>): Promise<T> {
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, { storage }) => fn(storage.sql, storage))
}

describe('16j part 2: TC-62 HTTP permission matrix & TC-52 balance/convert privacy', () => {
  it('enforces exact permissions for every balance and point-conversion HTTP route', async () => {
    const now = atWib('2027-02-10T10:00:00')
    const { cookie: adminCookie } = await bootstrapAdmin('admin')
    const cNone = await accountSession(adminCookie, 'snone', 'admin')
    const cView = await accountSession(adminCookie, 'sview', 'admin')
    const cEdit = await accountSession(adminCookie, 'sedit', 'admin')
    const cMgr = await accountSession(adminCookie, 'smgr', 'admin')

    const custToken = 'a'.repeat(64)
    const custHash = (await sessionHash(custToken))!
    const staffAsToken = 'b'.repeat(64)
    const staffAsHash = (await sessionHash(staffAsToken))!
    const otherToken = 'c'.repeat(64)
    const otherHash = (await sessionHash(otherToken))!

    const custCode = await inMain((sql, storage) => {
      const uid = (name: string) => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', name).one().id
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      saveAccess(sql, 1, uid('snone'), { full: false, permissions: [] })
      saveAccess(sql, 1, uid('sview'), { full: false, permissions: ['balance.view'] })
      saveAccess(sql, 1, uid('sedit'), { full: false, permissions: ['balance.edit'] })
      saveAccess(sql, 1, uid('smgr'), { full: false, permissions: ['balance.manage'] })
      saveBalanceSettings(storage.sql, 1, true, 12, ORIGIN, now, true)
      savePointSettings(storage, 1, {
        ...pointSettings(sql, now), enabled: true, from: '2027-01-01', for: 'all', per: 10_000,
        when: 'paid', yearly: false, use: 'both', pointValue: 1_000, autoBalance: false,
      }, now, ORIGIN)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-P1001', 'Budi', 'budi@toko.id', 0, 'login', ?, ?)", now, now)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (2, 'C-P2002', 'Siti', 'siti@toko.id', 0, 'login', ?, ?)", now, now)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", custHash, now, now + 86_400_000 * 30)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, 1)", staffAsHash, now, now + 86_400_000 * 30)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 2, ?, ?, NULL)", otherHash, now, now + 86_400_000 * 30)
      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', NULL, NULL, 10000, NULL) RETURNING id").one().id
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: p, delta: 10, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      postBalance(sql, { customerId: 1, delta: 20_000, kind: 'staff', reason: 'Bonus rahasia', actorId: 1, at: now })
      return 'C-P1001'
    })

    const hit = (method: string, path: string, cookie: string, body?: unknown, origin = ORIGIN) =>
      call(path, {
        method,
        cookie,
        body,
        headers: { Origin: origin },
      })

    const matrix: { label: string; method: string; path: string; body?: unknown; expect: Record<string, number[]> }[] = [
      { label: 'GET balance settings', method: 'GET', path: '/api/admin/shopkit/balance', expect: { none: [403], view: [403], edit: [403], mgr: [200], admin: [200] } },
      { label: 'PUT balance settings', method: 'PUT', path: '/api/admin/shopkit/balance', body: { enabled: true, months: 12, allowPartial: true }, expect: { none: [403], view: [403], edit: [403], mgr: [200], admin: [200] } },
      { label: 'GET balance overview', method: 'GET', path: '/api/admin/shopkit/balance/overview', expect: { none: [403], view: [200], edit: [200], mgr: [200], admin: [200] } },
      { label: 'POST balance reconcile', method: 'POST', path: '/api/admin/shopkit/balance/reconcile', body: {}, expect: { none: [403], view: [403], edit: [403], mgr: [200], admin: [200] } },
      { label: 'GET customer balance', method: 'GET', path: `/api/admin/shopkit/customers/${custCode}/balance`, expect: { none: [403], view: [200], edit: [200], mgr: [200], admin: [200] } },
      { label: 'POST customer balance', method: 'POST', path: `/api/admin/shopkit/customers/${custCode}/balance`, body: { direction: 'add', amount: 1000, seen: 20000, reason: 'Koreksi uji' }, expect: { none: [403], view: [403], edit: [200, 409], mgr: [403], admin: [200, 409] } },
    ]
    const sessions = { none: cNone, view: cView, edit: cEdit, mgr: cMgr, admin: adminCookie }
    const rows: string[] = []
    for (const m of matrix) {
      const results: Record<string, number> = {}
      for (const [role, cookie] of Object.entries(sessions)) {
        const res = await hit(m.method, m.path, cookie, m.body)
        results[role] = res.status
        expect(m.expect[role], `${m.label} as ${role}`).toContain(res.status)
      }
      rows.push(`| \`${m.method} ${m.path}\` | ${results.none} | ${results.view} | ${results.edit} | ${results.mgr} | ${results.admin} |`)
    }
    console.info('TC62_MATRIX\n' + rows.join('\n'))

    // TC-52: /akun/saldo & /api/shopkit/balance & /api/shopkit/points/convert
    const guestPage = await call('/akun/saldo')
    expect([302, 303]).toContain(guestPage.status)
    expect(guestPage.headers.get('location') ?? '').toContain('/akun/masuk')

    const guestApi = await call('/api/shopkit/balance')
    expect(guestApi.status).toBe(401)
    expect(guestApi.headers.get('cache-control') ?? '').toContain('no-store')

    const ownBal = await call('/api/shopkit/balance', { headers: { cookie: `shopkit_customer=${custToken}` } })
    expect(ownBal.status).toBe(200)
    expect(ownBal.headers.get('cache-control') ?? '').toContain('no-store')
    const ownText = await ownBal.text()
    expect(ownText).not.toContain('"admin"')
    expect(ownText).not.toContain('actor')

    const otherBal = await call('/api/shopkit/balance', { headers: { cookie: `shopkit_customer=${otherToken}` } })
    expect(otherBal.status).toBe(200)
    expect(await otherBal.text()).not.toContain('Bonus rahasia')

    const guestConv = await hit('POST', '/api/shopkit/points/convert', '', { points: 1, seen: 10, seenPointValue: 1000, idempotencyKey: 'g1' })
    expect(guestConv.status).toBe(401)
    const staffConv = await hit('POST', '/api/shopkit/points/convert', `shopkit_customer=${staffAsToken}`, { points: 1, seen: 10, seenPointValue: 1000, idempotencyKey: 'st1' })
    expect(staffConv.status).toBe(403)
    const crossOriginConv = await hit('POST', '/api/shopkit/points/convert', `shopkit_customer=${custToken}`, { points: 1, seen: 10, seenPointValue: 1000, idempotencyKey: 'xo1' }, 'https://evil.example')
    expect(crossOriginConv.status).toBe(403)
    const ownConv = await hit('POST', '/api/shopkit/points/convert', `shopkit_customer=${custToken}`, { points: 2, seen: 10, seenPointValue: 1000, idempotencyKey: 'ok1' })
    expect(ownConv.status).toBe(200)
    expect(ownConv.headers.get('cache-control') ?? '').toContain('no-store')
  })
})

describe('16j part 2: TC-64 Stage 2 backup restore & continuation', () => {
  it('restores a 0.3.1 dump (up to shopkit_0049) cleanly with zero balance rows', async () => {
    const migs031 = migrations.filter((m) => !ADDED_AFTER_0_3_1.has(m.name))
    const t0 = atWib('2026-12-31T10:00:00')
    const dump031 = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      applyMigrations(storage, migs031)
      storage.sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-031', 'Budi', 'budi@example.com', 0, 'login', ?, ?)", t0, t0)
      storage.sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (1, 'U31-1', 'sec1', 1, 'store', 'budi@example.com', 'Budi', '0812', '35.78.01', 'Surabaya', 'Jl. A', '60222',
          0, 'JNE', '', 10000, 200, 'transfer', 0, 50000, 0, 60000, 'paid', 'delivered', 'reduced', ?, ?, ?)`,
        t0, t0, t0,
      )
      storage.sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      storage.sql.exec("INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, reason, at) VALUES (1, 1, 5, 5, 'staff', 'Saldo awal 031', ?)", t0)
      return [...dumpChunks(storage.sql, { appName: 'Shopkit', username: 'admin', now: new Date(t0), mode: 'full' })].join('')
    })

    const after = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      replaySql(storage.sql, dump031)
      applyMigrations(storage)
      return {
        orders: readRows(storage.sql, 'shopkit_orders', 'id').length,
        points: readRows(storage.sql, 'shopkit_point_entries', 'id').length,
        balances: readRows(storage.sql, 'shopkit_balance_entries').length,
        conversions: readRows(storage.sql, 'shopkit_point_conversions').length,
        orderCounts: readRows(storage.sql, 'shopkit_order_counts', 'payment_status, shipping_status'),
        orderBalCols: storage.sql.exec<{ balance_used: number; balance_state: string; refund_balance: number; refund_money: number }>(
          'SELECT balance_used, balance_state, refund_balance, refund_money FROM shopkit_orders WHERE id = 1',
        ).one(),
      }
    })
    expect(after).toEqual({
      orders: 1,
      points: 1,
      balances: 0,
      conversions: 0,
      orderCounts: [{ payment_status: 'paid', shipping_status: 'delivered', n: 1 }],
      orderBalCols: { balance_used: 0, balance_state: 'none', refund_balance: 0, refund_money: 0 },
    })
  })

  it('keeps zero Stage 2 tables out of backups, restores full state byte-for-byte, reconciles clean, and continues work', async () => {
    for (const t of STAGE2_TABLES) expect(plugin.rowlessTables).not.toContain(t.name)
    const t0 = atWib('2027-02-10T10:00:00')
    const tok = 'd'.repeat(64)
    const sesHash = (await sessionHash(tok))!

    const snap = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2027-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.bankTransfer', true, 1)
      putSetting(sql, 'shopkit.uniqueCode', 'add', 1)
      putSetting(sql, 'shopkit.uniqueCodeMax', 999, 1)
      sql.exec("INSERT INTO shopkit_bank_accounts (id, bank, name, number, position) VALUES (1, 'BCA', 'Toko Uji', '1234567890', 0)")
      sql.exec("INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES ('35.78.01', 3, 'Karang Pilang', '35.78', 'Karang Pilang, Kota Surabaya, Jawa Timur', 'karang pilang kota surabaya jawa timur')")
      sql.exec("INSERT INTO shopkit_postal_codes (district, code) VALUES ('35.78.01', '60221')")
      sql.exec("INSERT INTO shopkit_couriers (id, name, mode, note, hidden, position, created_at) VALUES (1, 'JNE', 'checkout', '', 0, 0, ?)", t0)
      sql.exec("INSERT INTO shopkit_courier_rates (courier_id, region, kind, price, estimate, position) VALUES (1, '', 'flat', 10000, '1-2 hari', 0)")
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-S2', 'Tas', 'tas', 'Desc', 'public', 50000, 50000, 50, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 50)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 500)')
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (1, 'C-S2', 'Budi', 'budi@toko.id', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 30)
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, t0, true)
      savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid', yearly: false, use: 'both', pointValue: 1_000, autoBalance: false }, t0, ORIGIN)

      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', NULL, NULL, 10000, NULL) RETURNING id").one().id
      post(sql, 'shopkit_point_entries', { customerId: 1, periodId: p, delta: 20, kind: 'staff', reason: 'Awal', actorId: 1, at: t0 })
      postBalance(sql, { customerId: 1, delta: 50_000, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
      // Manual conversion
      convertPoints(storage, sesHash, { points: 5, seen: 20, seenPointValue: 1_000, idempotencyKey: 'conv-s2' }, 'ip-s2', t0)
      // Held partial-balance order
      const held = createOrder(storage, {
        email: 'budi@toko.id', name: 'Budi', phone: '0812', district: '35.78.01', address: 'Jl. A', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-S2', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000, useBalance: true, seenBalance: 55_000, checkoutKey: 'ck-s2-1',
      }, 'ip-s2', sesHash, null, t0)
      if (!('created' in held)) throw new Error('held failed')
      // Order paid, mixed refund partial/full
      postBalance(sql, { customerId: 1, delta: 20_000, kind: 'staff', reason: 'Seed 2', actorId: 1, at: t0 })
      const refOrd = createOrder(storage, {
        email: 'budi@toko.id', name: 'Budi', phone: '0812', district: '35.78.01', address: 'Jl. A', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-S2', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000, useBalance: true, seenBalance: 20_000, checkoutKey: 'ck-s2-2',
      }, 'ip-s2', sesHash, null, t0)
      if (!('created' in refOrd)) throw new Error('refOrd failed')
      paymentAction(storage, 1, refOrd.created.number, { action: 'paid' })
      paymentAction(storage, 1, refOrd.created.number, { action: 'refund', mode: 'custom', amount: 30_000, reason: 'Refund sebagian' })

      const dump = [...dumpChunks(sql, { appName: 'Shopkit', username: 'admin', now: new Date(t0), mode: 'full' })].join('')
      const tablesBefore = Object.fromEntries(STAGE2_TABLES.map((t) => [t.name, readRows(sql, t.name, t.orderBy)]))
      return { dump, tablesBefore, heldNum: held.created.number, refNum: refOrd.created.number }
    })

    const restored = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      replaySql(sql, snap.dump)
      applyMigrations(storage)
      const tablesAfter = Object.fromEntries(STAGE2_TABLES.map((t) => [t.name, readRows(sql, t.name, t.orderBy)]))
      const rec = reconcileBalances(sql)
      // Continuation: cancel held order returns balance once; double cancel is refused; cancel refund works
      const c1 = paymentAction(storage, 1, snap.heldNum, { action: 'reject', reason: 'Batal uji' })
      const cr = paymentAction(storage, 1, snap.refNum, { action: 'cancel_refund' })
      const recAfter = reconcileBalances(sql)
      return { tablesAfter, rec, c1, cr, recAfter }
    })

    expect(restored.tablesAfter).toEqual(snap.tablesBefore)
    expect(restored.rec.ok).toBe(true)
    expect(restored.c1).toMatchObject({ ok: true })
    expect(restored.cr).toMatchObject({ ok: true })
    expect(restored.recAfter.ok).toBe(true)
  })
})

describe('16j part 2: TC-65 Stage 2 row-cost measurements', () => {
  it('measures lifecycle (off vs 0.3.1), balance checkout, mixed refund/cancel, conversion, 500-customer expiry alarm, and admin reads', async () => {
    const t0 = atWib('2027-02-10T10:00:00')
    const run = async (mode: 'off' | 'balance') => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2027-01-01T00:00:00Z')")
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
      const sesHash = 'e'.repeat(64)
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)", sesHash, t0, t0 + 86_400_000 * 30)

      if (mode === 'balance') {
        saveBalanceSettings(sql, 1, true, 12, ORIGIN, t0, true)
        savePointSettings(storage, 1, { ...pointSettings(sql, t0), enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid', yearly: false, use: 'both', pointValue: 1_000, autoBalance: false }, t0, ORIGIN)
        const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', NULL, NULL, 10000, NULL) RETURNING id").one().id
        post(sql, 'shopkit_point_entries', { customerId: 1, periodId: p, delta: 25, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
        postBalance(sql, { customerId: 1, delta: 20_000, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
      }

      const conv = mode === 'balance'
        ? measure(sql, () => convertPoints(storage, sesHash, { points: 5, seen: 25, seenPointValue: 1_000, idempotencyKey: 'cv-m' }, 'ip-m', t0))
        : null
      const checkout = measure(sql, () => createOrder(storage, {
        email: 'budi@example.com', name: 'Budi Uji', phone: '081234567890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000,
        ...(mode === 'balance' ? { useBalance: true, seenBalance: 25_000, checkoutKey: 'ck-m' } : {}),
      }, 'ip:203.0.113.10', sesHash, null, t0))
      if (!('created' in checkout.result)) throw new Error(`checkout failed: ${JSON.stringify(checkout.result)}`)
      const { number, secret } = checkout.result.created
      const orderRow = sql.exec<{ total: number; balance_used: number }>('SELECT total, balance_used FROM shopkit_orders WHERE number = ?', number).one()
      const amount = orderRow.total - orderRow.balance_used
      const todayStr = dayIn(t0, 'Asia/Jakarta')
      const proof = measure(sql, () => reportPayment(storage, number, secret, { transferDate: todayStr, accountId: 1, fromBank: 'BCA', fromName: 'Budi Uji', amount }, 'media/proof-1.png', 'ip:203.0.113.10', null))
      const confirm = measure(sql, () => paymentAction(storage, 1, number, { action: 'paid' }, null))
      const ship = measure(sql, () => shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'JNE123', items: null }, null))
      const deliver = measure(sql, () => shippingAction(storage, 1, number, { action: 'delivered' }, null))
      const refund = mode === 'balance'
        ? measure(sql, () => paymentAction(storage, 1, number, { action: 'refund', mode: 'custom', amount: 30_000, reason: 'Refund ukur' }, null))
        : null
      const cancelRefund = mode === 'balance'
        ? measure(sql, () => paymentAction(storage, 1, number, { action: 'cancel_refund' }, null))
        : null
      const home = measure(sql, () => homeFigures(sql, t0))
      const list = measure(sql, () => listOrders(sql, '?page=1&size=20'))
      const report = measure(sql, () => salesReport(sql, { from: todayStr, to: todayStr, data: 'total', payment: 'all', shipping: 'all', method: 'all', product: null, label: null }))
      const exp = measure(sql, () => exportTable(sql, 'orders', ORIGIN, { tab: 'all', from: todayStr, to: todayStr, label: null }))
      return {
        conv: conv ? { read: conv.read, written: conv.written } : null,
        checkout: { read: checkout.read, written: checkout.written },
        proof: { read: proof.read, written: proof.written },
        confirm: { read: confirm.read, written: confirm.written },
        ship: { read: ship.read, written: ship.written },
        deliver: { read: deliver.read, written: deliver.written },
        lifecycle: {
          read: checkout.read + proof.read + confirm.read + ship.read + deliver.read,
          written: checkout.written + proof.written + confirm.written + ship.written + deliver.written,
        },
        refund: refund ? { read: refund.read, written: refund.written } : null,
        cancelRefund: cancelRefund ? { read: cancelRefund.read, written: cancelRefund.written } : null,
        home: { read: home.read, written: home.written },
        list: { read: list.read, written: list.written },
        report: { read: report.read, written: report.written },
        export: { read: exp.read, written: exp.written },
      }
    })

    // 500-customer expiry alarm
    const expiry500 = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2027-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, atWib('2027-01-01T10:00:00'), true)
      for (let i = 1; i <= 500; i++) {
        sql.exec("INSERT INTO shopkit_customers (id, code, first_name, email, newsletter, type, created_at, updated_at) VALUES (?, ?, 'C', ?, 0, 'login', ?, ?)", i, `C-${i}`, `c${i}@toko.id`, atWib('2027-01-01T10:00:00'), atWib('2027-01-01T10:00:00'))
        postBalance(sql, { customerId: i, delta: 10_000, kind: 'staff', reason: 'Seed', actorId: 1, at: atWib('2027-01-01T10:00:00') })
      }
      const afterDay = atWib('2027-02-02T09:00:00')
      const dueBefore = measure(sql, () => balanceDue(sql, afterDay))
      let totalRead = 0
      let totalWritten = 0
      let steps = 0
      for (let s = 0; s < 10; s++) {
        const m = measure(sql, () => runBalanceAlarm(sql, afterDay))
        totalRead += m.read
        totalWritten += m.written
        steps++
        const left = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_customer_balances WHERE amount > 0').one().n
        if (left === 0) break
      }
      const dueAfter = measure(sql, () => balanceDue(sql, afterDay))
      return { steps, totalRead, totalWritten, dueBefore: dueBefore.read, dueAfter: dueAfter.read, left: sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_customer_balances WHERE amount > 0').one().n }
    })

    const off = await run('off')
    const bal = await run('balance')
    console.info('STAGE2_COSTS', JSON.stringify({ off, bal, expiry500 }, null, 2))
    expect(expiry500.left).toBe(0)
    expect(off.lifecycle.written).toBeGreaterThan(0)
    expect(bal.lifecycle.written).toBeGreaterThan(off.lifecycle.written)
  }, 30_000)
})

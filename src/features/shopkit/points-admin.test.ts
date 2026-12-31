import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { BUYER, productInput } from './order.sample'
import { inMain, poShop } from './po.sample'
import { post } from './ledger'
import { PERMISSIONS, withViews, type Permission } from './permissions'
import { pointSettings, pointsDue, runPointsAlarm, savePointSettings } from './points'
import { unusedMedia } from './products'
import { refundPreview } from './order-admin'
import { redeemReward, saveReward, type RewardInput } from './rewards'
import { settleOrder } from './settle'
import { scheduleAlarm } from './expiry'
import { deleteResellerGroup } from './customers'

const API = '/api/admin/shopkit'
const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const yearStartOf = (at = Date.now()) => {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date(at))
  return `${d}-01-01`
}

async function createStaffWith(ownerCookie: string, username: string, permissions: Permission[]) {
  const cookie = await accountSession(ownerCookie, username, 'admin')
  const staffList = await (await call(`${API}/staff`, { cookie: ownerCookie })).json<{ id: number; username: string }[]>()
  const id = staffList.find((m) => m.username === username)!.id
  const put = await call(`${API}/staff/${id}`, {
    method: 'PUT', cookie: ownerCookie,
    body: { full: false, permissions },
  })
  expect(put.status, await put.clone().text()).toBe(200)
  return { id, cookie }
}

async function makeCustomerSession(customerId: number, now = Date.now()) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)',
      hash, customerId, now, now + 86_400_000 * 30)
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

describe('16d part 1: permissions, TC-30, TC-62, privacy, pacing, refund preview, deletion, exports', () => {
  it('TC-30: while points are off (default), admin APIs stay hidden except settings & waiting requests', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    expect((await call(`${API}/points`, { cookie: admin })).status).toBe(200)
    expect((await call(`${API}/points/count-preview`, { cookie: admin })).status).toBe(200)
    expect((await call(`${API}/rewards`, { cookie: admin })).status).toBe(404)
    expect((await call(`${API}/rewards/schedule`, { cookie: admin })).status).toBe(404)
    expect((await call(`${API}/redemptions`, { cookie: admin })).status).toBe(404)
    expect((await call(`${API}/export/points`, { cookie: admin })).status).toBe(404)
    expect((await call(`${API}/export/redemptions`, { cookie: admin })).status).toBe(404)
    const home = await (await call(`${API}/home`, { cookie: admin })).json<Record<string, unknown>>()
    expect('redemptionsWaiting' in home).toBe(false)
  })

  it('TC-62: registers point.* permissions with withViews and enforces them on every new route', async () => {
    expect(PERMISSIONS).toContain('point.view')
    expect(PERMISSIONS).toContain('point.redeem')
    expect(PERMISSIONS).toContain('point.edit')
    expect(PERMISSIONS).toContain('point.manage')
    expect(withViews(['point.redeem'])).toEqual(['point.view', 'point.redeem'])
    expect(withViews(['point.edit'])).toEqual(['customer.view', 'point.view', 'point.edit'])
    expect(withViews(['point.manage'])).toEqual(['point.view', 'point.manage'])

    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const budiSession = await makeCustomerSession(budiId, now)
    await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
    })

    const none = await createStaffWith(s.admin, 'staf_none', [])
    const view = await createStaffWith(s.admin, 'staf_view', ['point.view'])
    const redeem = await createStaffWith(s.admin, 'staf_redeem', ['point.redeem'])
    const edit = await createStaffWith(s.admin, 'staf_edit', ['point.edit'])
    const manage = await createStaffWith(s.admin, 'staf_manage', ['point.manage'])
    const refund = await createStaffWith(s.admin, 'staf_refund', ['order.refund'])
    const exporter = await createStaffWith(s.admin, 'staf_export', ['data.export', 'point.view'])
    const delCust = await createStaffWith(s.admin, 'staf_del', ['customer.delete'])

    const table: { method: string; path: string; allow: string[]; body?: unknown }[] = [
      { method: 'GET', path: '/points', allow: ['manage'] },
      { method: 'PUT', path: '/points', allow: ['manage'], body: { enabled: true, from: yearStartOf(now), for: 'all', per: 50_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 } },
      { method: 'GET', path: '/points/count-preview', allow: ['manage'] },
      { method: 'GET', path: '/rewards', allow: ['manage'] },
      { method: 'POST', path: '/rewards', allow: ['manage'], body: { name: 'R', points: 5, description: '', image: null, stock: null, visible: true, position: 0, requires: 'none' } },
      { method: 'POST', path: '/rewards/order', allow: ['manage'], body: { ids: [1] } },
      { method: 'PUT', path: '/rewards/999', allow: ['manage'], body: { name: 'R', points: 5, description: '', image: null, stock: null, seenStock: null, visible: true, position: 0, requires: 'none' } },
      { method: 'DELETE', path: '/rewards/999', allow: ['manage'] },
      { method: 'GET', path: '/rewards/schedule', allow: ['manage'] },
      { method: 'PUT', path: '/rewards/schedule', allow: ['manage'], body: { mode: 'always', yearMax: 0 } },
      { method: 'POST', path: '/reward-windows', allow: ['manage'], body: { periodId: null, name: 'W', firstDay: yearStartOf(now), lastDay: yearStartOf(now), maxPerCustomer: 1 } },
      { method: 'PUT', path: '/reward-windows/999', allow: ['manage'], body: { periodId: null, name: 'W', firstDay: yearStartOf(now), lastDay: yearStartOf(now), maxPerCustomer: 1 } },
      { method: 'DELETE', path: '/reward-windows/999', allow: ['manage'] },
      { method: 'GET', path: '/redemptions', allow: ['view', 'redeem', 'edit', 'manage', 'exporter'] },
      { method: 'GET', path: '/redemptions/RD-XXXXXX', allow: ['view', 'redeem', 'edit', 'manage', 'exporter'] },
      { method: 'POST', path: '/redemptions/RD-XXXXXX', allow: ['redeem'], body: { action: 'approve', seenStatus: 'waiting' } },
      { method: 'GET', path: `/customers/${s.budi.code}/points`, allow: ['view', 'redeem', 'edit', 'manage', 'exporter'] },
      { method: 'POST', path: `/customers/${s.budi.code}/points`, allow: ['edit'], body: { periodId: null, delta: 1, seen: 0, reason: 'Bonus test' } },
      { method: 'GET', path: `/customers/${s.budi.code}/delete-info`, allow: ['delCust'] },
      { method: 'POST', path: '/orders/ORD-NONE/refund-preview', allow: ['refund'], body: { mode: 'total' } },
      { method: 'GET', path: '/export/points', allow: ['exporter'] },
      { method: 'GET', path: '/export/redemptions', allow: ['exporter'] },
    ]

    const actors = { none, view, redeem, edit, manage, refund, exporter, delCust } as const
    // Guard against adding a new Paket B admin route and forgetting to put it in this table test.
    const routeFiles = Object.entries(import.meta.glob('./routes/api/admin/shopkit/{points,rewards,reward-windows,redemptions}/**/*.ts', { eager: true }) as Record<string, Record<string, unknown>>)
    const discovered = routeFiles.flatMap(([file, mod]) => {
      const p = file.replace('./routes/api/admin/shopkit', '').replace(/\.ts$/, '').replace(/\/index$/, '').replace(/\[id\]/g, '999').replace(/\[code\]/g, 'RD-XXXXXX')
      return ['GET', 'POST', 'PUT', 'DELETE'].filter((m) => mod[m]).map((m) => `${m} ${p}`)
    })
    const listed = new Set(table.map((r) => `${r.method} ${r.path}`))
    for (const key of discovered) expect(listed.has(key), `missing route in TC-62 table: ${key}`).toBe(true)

    for (const row of table) {
      // No session -> 401
      expect((await call(`${API}${row.path}`, { method: row.method, body: row.body })).status, `anon ${row.method} ${row.path}`).toBe(401)
      // Customer session -> 401
      expect((await call(`${API}${row.path}`, { method: row.method, cookie: budiSession.cookie, body: row.body })).status, `cust ${row.method} ${row.path}`).toBe(401)
      for (const [name, staff] of Object.entries(actors)) {
        const res = await call(`${API}${row.path}`, { method: row.method, cookie: staff.cookie, body: row.body })
        if (row.allow.includes(name)) {
          expect(res.status, `ALLOW ${name} ${row.method} ${row.path}`).not.toBe(403)
          expect(res.status, `ALLOW ${name} ${row.method} ${row.path}`).not.toBe(401)
        } else {
          expect(res.status, `DENY ${name} ${row.method} ${row.path}`).toBe(403)
        }
      }
    }
  })

  it('PRIVACY: bank number, owner name, and address never leak outside point.redeem detail & export', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const budiSession = await makeCustomerSession(budiId, now)
    const secretBank = '987654321098'
    const secretOwner = 'Rahasia Pemilik Rekening'
    const secretAddr = 'Jalan Rahasia Pribadi Nomor 77'

    const { codeBank, codeAddr } = await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
      const p = sql.exec<{ id: number }>('SELECT id FROM shopkit_point_periods ORDER BY id DESC LIMIT 1').toArray()[0]
        ?? sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
          yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`).one()
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p.id, delta: 100, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      const addrId = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, 0, 'Budi Rahasia', '081234567890', '35.78.01', ?, '60222') RETURNING id",
        budiId, secretAddr,
      ).one().id
      const base: RewardInput = { name: 'Uang', points: 10, description: '', image: null, stock: 10, visible: true, position: 0, requires: 'bank' }
      const rBank = (saveReward(sql, base, null, now) as { id: number }).id
      const rAddr = (saveReward(sql, { ...base, name: 'Kaos', requires: 'address' }, null, now) as { id: number }).id
      const rb = redeemReward(storage, budiSession.hash, { rewardId: rBank, qty: 1, seen: 100, bankName: 'BCA', bankNumber: secretBank, bankOwner: secretOwner }, 'kb', 'https://toko.example', now) as { code: string }
      const ra = redeemReward(storage, budiSession.hash, { rewardId: rAddr, qty: 1, seen: 90, addressId: addrId }, 'ka', 'https://toko.example', now) as { code: string }
      return { codeBank: rb.code, codeAddr: ra.code }
    })

    const view = await createStaffWith(s.admin, 'pv_view', ['point.view'])
    const edit = await createStaffWith(s.admin, 'pv_edit', ['point.edit'])
    const manage = await createStaffWith(s.admin, 'pv_manage', ['point.manage'])
    const redeem = await createStaffWith(s.admin, 'pv_redeem', ['point.redeem'])
    const expView = await createStaffWith(s.admin, 'pv_exp_view', ['data.export', 'point.view'])
    const expRedeem = await createStaffWith(s.admin, 'pv_exp_redeem', ['data.export', 'point.redeem'])

    // LIST NEVER sends full bank number, owner name, or address — not even to point.redeem or full owner!
    for (const cookie of [view.cookie, edit.cookie, manage.cookie, redeem.cookie, s.admin]) {
      const listRaw = await (await call(`${API}/redemptions`, { cookie })).text()
      expect(listRaw).not.toContain(secretBank)
      expect(listRaw).not.toContain(secretOwner)
      expect(listRaw).not.toContain(secretAddr)
      expect(listRaw).toContain('••••1098')
    }
    // Search must not probe bank/owner/address either.
    const probeSearch = await (await call(`${API}/redemptions?q=${encodeURIComponent(secretBank)}`, { cookie: view.cookie })).json<{ items: unknown[] }>()
    expect(probeSearch.items).toEqual([])

    // DETAIL: masked for view/edit/manage; full ONLY for redeem/owner.
    for (const cookie of [view.cookie, edit.cookie, manage.cookie]) {
      for (const code of [codeBank, codeAddr]) {
        const raw = await (await call(`${API}/redemptions/${code}`, { cookie })).text()
        expect(raw).not.toContain(secretBank)
        expect(raw).not.toContain(secretOwner)
        expect(raw).not.toContain(secretAddr)
      }
    }
    const detailBank = await (await call(`${API}/redemptions/${codeBank}`, { cookie: redeem.cookie })).text()
    expect(detailBank).toContain(secretBank)
    expect(detailBank).toContain(secretOwner)
    const detailAddr = await (await call(`${API}/redemptions/${codeAddr}`, { cookie: redeem.cookie })).text()
    expect(detailAddr).toContain(secretAddr)

    // EXPORT: masked without point.redeem, full with point.redeem.
    const expNoRedeem = await (await call(`${API}/export/redemptions?format=csv`, { cookie: expView.cookie })).text()
    expect(expNoRedeem).not.toContain(secretBank)
    expect(expNoRedeem).not.toContain(secretOwner)
    expect(expNoRedeem).not.toContain(secretAddr)
    expect(expNoRedeem).toContain('••••1098')

    const expWithRedeem = await (await call(`${API}/export/redemptions?format=csv`, { cookie: expRedeem.cookie })).text()
    expect(expWithRedeem).toContain(secretBank)
    expect(expWithRedeem).toContain(secretOwner)
    expect(expWithRedeem).toContain(secretAddr)
  })

  it('requires seenStock on PUT /rewards/:id, seenStatus on POST /redemptions/:code, and rate limits Ubah Poin', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
    })

    const created = await call(`${API}/rewards`, {
      method: 'POST', cookie: s.admin,
      body: { name: 'Voucher', points: 5, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'none' },
    })
    expect(created.status).toBe(201)
    const { id } = await created.json<{ id: number }>()
    // Missing seenStock -> 422
    expect((await call(`${API}/rewards/${id}`, {
      method: 'PUT', cookie: s.admin,
      body: { name: 'Voucher 2', points: 5, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'none' },
    })).status).toBe(422)

    // Ubah Poin rate limit: 10 per customer per 15 min -> 11th returns 429.
    for (let i = 0; i < 10; i++) {
      const res = await call(`${API}/customers/${s.budi.code}/points`, {
        method: 'POST', cookie: s.admin,
        body: { periodId: null, delta: 1, seen: i, reason: `Bonus nomor ${i + 1}` },
      })
      expect(res.status, `adjust #${i + 1}`).toBe(200)
    }
    expect((await call(`${API}/customers/${s.budi.code}/points`, {
      method: 'POST', cookie: s.admin,
      body: { periodId: null, delta: 1, seen: 10, reason: 'Bonus kesebelas' },
    })).status).toBe(429)

    // Redemption action requires seenStatus, and concurrent second action gets 409.
    const budiSession = await makeCustomerSession(budiId, now)
    const rd = await inMain((_sql, storage) =>
      redeemReward(storage, budiSession.hash, { rewardId: id, qty: 1, seen: 10 }, 'k1', 'https://toko.example', now),
    ) as { code: string }
    expect((await call(`${API}/redemptions/${rd.code}`, {
      method: 'POST', cookie: s.admin,
      body: { action: 'approve' },
    })).status).toBe(400)
    const [a, b] = await Promise.all([
      call(`${API}/redemptions/${rd.code}`, { method: 'POST', cookie: s.admin, body: { action: 'approve', seenStatus: 'waiting' } }),
      call(`${API}/redemptions/${rd.code}`, { method: 'POST', cookie: s.admin, body: { action: 'approve', seenStatus: 'waiting' } }),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 409])
  }, 30_000)

  it('paces count job: 200/step, 1 minute apart, 8000/day cap continuing next day, never delaying order expiry', async () => {
    const s = await poShop()
    // Use a future date relative to real Date.now() so workerd's alarm API preserves exact timestamps.
    const day1 = jakarta(2027, 6, 15, 10, 0)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    await inMain((sql) => {
      putSetting(sql, 'shopkit.points', false, 1)
      putSetting(sql, 'shopkit.expiryWarning', 'never', 1)
      putSetting(sql, 'shopkit.unpaidReminder', 'never', 1)
      // Seed 8,250 paid orders for day 1 (tests 200/step, 8,000/day cap, and resuming 250 on day 2!).
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 8250)
        INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
        SELECT 'PC-' || i, 'sp' || i, ?, 'budi@example.com', 'Budi', '0812', '', '', '', '',
          1, 'Ambil', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'none', 'reduced', ?, ?, ? FROM n`,
        budiId, day1 - 86_400_000, day1 - 86_400_000, day1 - 86_400_000)
      // Also seed an unpaid order expiring in 10 seconds (must NOT be delayed by count pacing!).
      sql.exec(`INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, expires_at, created_at, updated_at)
        VALUES ('EXP-1', 'se1', NULL, 'g@example.com', 'G', '0812', '', '', '', '',
          1, 'Ambil', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'unpaid', 'unshipped', 'not_reduced', ?, ?, ?)`,
        day1 + 10_000, day1 - 10_000, day1 - 10_000)
    })

    // Enable with countFrom = 2027-01-01.
    await inMain((sql, storage) => {
      const cur = pointSettings(sql, day1)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: '2027-01-01', per: 10_000, when: 'paid' }, day1, 'https://toko.example')
    })

    // Step 1 at day1: processes 200 orders, next due is day1 + 60_000.
    const step1 = await inMain(async (sql, storage) => {
      runPointsAlarm(sql, day1)
      const job = sql.exec<{ done_today: number; done_total: number; total: number; next_at: number }>("SELECT done_today, done_total, total, next_at FROM shopkit_settle_jobs WHERE kind = 'count'").one()
      const pDue = pointsDue(sql, day1)
      await scheduleAlarm(storage)
      const alarmAt = await storage.getAlarm()
      return { job, pDue, alarmAt }
    })
    expect(step1.job).toEqual({ done_today: 200, done_total: 200, total: 8250, next_at: day1 + 60_000 })
    expect(step1.pDue).toBe(day1 + 60_000)
    // Order expiry (day1 + 10_000) MUST beat count pacing (day1 + 60_000)!
    expect(step1.alarmAt).toBe(day1 + 10_000)

    // Ready points due in 20 seconds also beat count pacing (60 seconds).
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_turnover SET ready = 0, earns = 1, ready_at = ? WHERE order_id = (SELECT id FROM shopkit_orders WHERE number = ?)', day1 + 20_000, 'PC-1')
    })
    expect(await inMain((sql) => pointsDue(sql, day1))).toBe(day1 + 20_000)
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_turnover SET ready = 1 WHERE order_id = (SELECT id FROM shopkit_orders WHERE number = ?)', 'PC-1')
    })

    // A new order paid during the job is settled once (never double-counted when count reaches it).
    await inMain((sql) => {
      const newId = sql.exec<{ id: number }>(
        `INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code,
           pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
           payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES ('NEW-1', 'sn1', ?, 'budi@example.com', 'Budi', '0812', '', '', '', '',
           1, 'Ambil', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'none', 'reduced', ?, ?, ?) RETURNING id`,
        budiId, day1 + 30_000, day1 + 30_000, day1 + 30_000,
      ).one().id
      settleOrder(sql, newId, day1 + 30_000)
    })

    // Simulate reaching 8,000 today: next_at jumps to tomorrow 00:00 WIB.
    await inMain((sql) => {
      sql.exec("UPDATE shopkit_settle_jobs SET done_today = 7800, done_total = 7800, after_id = (SELECT id FROM shopkit_orders WHERE number = 'PC-7800'), next_at = ? WHERE kind = 'count'", day1 + 60_000)
      runPointsAlarm(sql, day1 + 60_000)
    })
    const capped = await inMain((sql) => ({
      job: sql.exec<{ done_today: number; done_total: number; next_at: number }>("SELECT done_today, done_total, next_at FROM shopkit_settle_jobs WHERE kind = 'count'").one(),
      pDue: pointsDue(sql, day1 + 60_000),
    }))
    expect(capped.job).toEqual({ done_today: 8000, done_total: 8000, next_at: jakarta(2027, 6, 16, 0, 0) })
    expect(capped.pDue).toBe(jakarta(2027, 6, 16, 0, 0))

    // Waking early (before tomorrow) does NOT process any more orders (zero no-progress work).
    await inMain((sql) => { runPointsAlarm(sql, day1 + 120_000) })
    expect(await inMain((sql) => sql.exec<{ done_today: number }>("SELECT done_today FROM shopkit_settle_jobs WHERE kind = 'count'").one().done_today)).toBe(8000)

    // Next day 00:00 WIB: finishes remaining 200 + 51 (50 + NEW-1) across 2 steps; job deleted.
    await inMain((sql) => {
      runPointsAlarm(sql, jakarta(2027, 6, 16, 0, 0))
      runPointsAlarm(sql, jakarta(2027, 6, 16, 0, 1))
    })
    expect(await inMain((sql) => sql.exec("SELECT 1 FROM shopkit_settle_jobs WHERE kind = 'count'").toArray())).toEqual([])
    // We jumped after_id from PC-200 straight to PC-7800 to test the 8,000/day cap:
    // 200 (step 1) + 200 (PC-7801..8000) + 251 (next day PC-8001..8250 + NEW-1) = 651.
    expect(await inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_turnover WHERE earns = 1').one().n)).toBe(651)
    // Exact order points sum = 651 (each order Rp10.000 at Rp10.000/point), proving NEW-1 was counted once!
    expect(await inMain((sql) => sql.exec<{ n: number }>("SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries WHERE customer_id = ? AND kind = 'order'", budiId).one().n)).toBe(651)
  }, 30_000)

  it('refund preview matches actual refund points and works for order.refund without point.view', async () => {
    const s = await poShop()
    const now = Date.now()
    const prod = await s.send('products', 'POST', productInput(10, {
      name: 'Jaket', priceRules: [{ opts: [], minQty: 1, price: 100_000, compareAt: null, cost: null }],
    })).then((r) => r.json<{ code: string }>())
    const courier = (await (await s.send('couriers')).json<{ id: number }[]>())[0]!
    await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
    })
    const placed = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.114.99', cookie: s.budi.cookie,
      body: { ...BUYER, lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000 },
    }).then((r) => r.json<{ number: string }>())
    await s.send(`orders/${placed.number}/payment`, 'POST', { action: 'paid' })
    // Customer spends all 10 points first!
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const budiSession = await makeCustomerSession(budiId, now)
    await inMain((sql, storage) => {
      const rId = (saveReward(sql, { name: 'Voucher', points: 10, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'none' }, null, now) as { id: number }).id
      redeemReward(storage, budiSession.hash, { rewardId: rId, qty: 1, seen: 10 }, 'k', 'https://toko.example', now)
    })

    const refundStaff = await createStaffWith(s.admin, 'ref_only', ['order.refund'])
    const preview = await (await call(`${API}/orders/${placed.number}/refund-preview`, {
      method: 'POST', cookie: refundStaff.cookie, body: { mode: 'minus_shipping' },
    })).json<Record<string, unknown>>()
    expect(preview).toMatchObject({ pointsLost: 10, pointsMinus: 10, periodClosed: false, ready: true })
    expect(preview).not.toHaveProperty('currentBalance')
    expect(preview).not.toHaveProperty('nextBalance')

    const previewWithView = await (await call(`${API}/orders/${placed.number}/refund-preview`, {
      method: 'POST', cookie: s.admin, body: { mode: 'minus_shipping' },
    })).json<{ nextBalance: number }>()
    expect(previewWithView.nextBalance).toBe(-10)

    // Perform actual refund -> matches preview!
    await call(`${API}/orders/${placed.number}/payment`, {
      method: 'POST', cookie: refundStaff.cookie, body: { action: 'refund', mode: 'minus_shipping', reason: 'Cacat' },
    })
    const bal = await inMain((sql) => sql.exec<{ after: number }>('SELECT after FROM shopkit_point_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 1', budiId).one().after)
    expect(bal).toBe(previewWithView.nextBalance)
  })

  it('TC-63: customer delete-info shows points lost and blocks waiting/approved redemptions, then scrubs all PII', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const budiSession = await makeCustomerSession(budiId, now)
    const { rdCode } = await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
        yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`).one()
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p.id, delta: 35, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      const rId = (saveReward(sql, { name: 'Uang', points: 10, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'bank' }, null, now) as { id: number }).id
      const rd = redeemReward(storage, budiSession.hash, { rewardId: rId, qty: 1, seen: 35, bankName: 'BCA', bankNumber: '555666777', bankOwner: 'Budi Delete' }, 'kd', 'https://toko.example', now) as { code: string }
      return { rdCode: rd.code }
    })

    const blockedInfo = await (await call(`${API}/customers/${s.budi.code}/delete-info`, { cookie: s.admin })).json<{ canDelete: boolean; reason: string | null; pointsLost: number }>()
    expect(blockedInfo.canDelete).toBe(false)
    expect(blockedInfo.reason).toContain(rdCode)
    expect(blockedInfo.pointsLost).toBe(25)

    // Complete request -> now deletable, warns 25 points lost.
    await call(`${API}/redemptions/${rdCode}`, { method: 'POST', cookie: s.admin, body: { action: 'approve', seenStatus: 'waiting' } })
    await call(`${API}/redemptions/${rdCode}`, { method: 'POST', cookie: s.admin, body: { action: 'done', note: 'OK', seenStatus: 'approved' } })
    const okInfo = await (await call(`${API}/customers/${s.budi.code}/delete-info`, { cookie: s.admin })).json<{ canDelete: boolean; pointsLost: number }>()
    expect(okInfo).toMatchObject({ canDelete: true, pointsLost: 25 })

    expect((await call(`${API}/customers/${s.budi.code}`, { method: 'DELETE', cookie: s.admin })).status).toBe(200)
    const leftover = await inMain((sql) => ({
      rd: sql.exec('SELECT customer_id, bank_name, bank_number, bank_owner, address_json FROM shopkit_redemptions WHERE code = ?', rdCode).one(),
      entries: sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_entries WHERE customer_id IS NULL').one().n,
    }))
    expect(leftover.rd).toEqual({ customer_id: null, bank_name: null, bank_number: null, bank_owner: null, address_json: null })
    expect(leftover.entries).toBeGreaterThanOrEqual(2)
  })

  it('exports points and redemptions formula-safe and paged over 5,000 rows', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    await inMain((sql, storage) => {
      const cur = pointSettings(sql, now)
      savePointSettings(storage, 1, { ...cur, enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
        yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`).one()
      // Insert 5,001 point entries, first one with a formula-like reason.
      sql.exec(`INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, reason, at) VALUES (?, ?, 1, 1, 'staff', '=cmd|calc', ?)`, budiId, p.id, now)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < 5001)
        INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, reason, at)
        SELECT ?, ?, 1, i, 'staff', 'Row ' || i, ? FROM n`, budiId, p.id, now)
    })
    const res = await call(`${API}/export/points?format=csv`, { cookie: s.admin })
    expect(res.status).toBe(200)
    const csv = await res.text()
    expect(csv).toContain("'=cmd|calc")
    const lines = csv.trim().split('\r\n')
    expect(lines.length).toBe(5002) // header + 5,001 rows (1 + 2..5001)
  }, 20_000)
})

describe('16d part 1 review fixes (M1-M3, O1, V1, N1, F1, J1)', () => {
  const R = { name: 'Voucher', points: 10, description: '', image: null as string | null, stock: null as number | null, visible: true, requires: 'none' as const }
  async function enable() {
    const s = await poShop()
    const now = Date.now()
    await inMain((sql, st) => {
      const r = savePointSettings(st, 1, { ...pointSettings(sql, now), enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://t.example')
      expect(r).not.toHaveProperty('errors')
      for (let i = 0; i < 5; i++) runPointsAlarm(sql, now + i * 61_000)
    })
    const id = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    return { s, now, id }
  }
  const makeOrder = (sql: SqlStorage, no: string, cust: number, subtotal: number, ship: number, code: number, at: number, status = 'paid', shipping = 'none') =>
    sql.exec<{ id: number }>(`INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code,
      pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
      VALUES (?, ?, ?, 'budi@example.com', 'Budi', '0812', '', '', '', '', 0, 'JNE', '', ?, 100, 'transfer', ?, ?, 0, ?, ?, ?, 'reduced', ?, ?, ?) RETURNING id`,
    no, `s${no}`, cust, ship, code, subtotal, subtotal + ship + code, status, shipping, at, at, at).one().id

  it('M1: reward image is tracked by unusedMedia and returned as unusedImages when replaced/deleted', async () => {
    const { s } = await enable()
    const key = 'm-0123456789abcdef0123456789abcdef.webp'
    const res = await s.send('rewards', 'POST', { ...R, image: key })
    expect(res.status).toBe(201)
    const { id } = await res.json<{ id: number }>()
    expect(await inMain((sql) => unusedMedia(sql, [key]))).toEqual([])
    // Replacing image clears old one safely.
    expect((await s.send(`rewards/${id}`, 'PUT', { ...R, image: null, seenStock: null })).status).toBe(200)
    expect(await inMain((sql) => unusedMedia(sql, [key]))).toEqual([key])
  })

  it('M2: staff with only point.manage may upload a reward image', async () => {
    const { s } = await enable()
    const st = await createStaffWith(s.admin, 'mgr_img', ['point.manage'])
    const form = new FormData()
    form.append('file', new File([new Uint8Array([1, 2, 3])], 'a.webp', { type: 'image/webp' }))
    const r = await exports.default.fetch(new Request(`http://example.com${API}/media`, {
      method: 'POST', headers: { Origin: 'http://example.com', Cookie: st.cookie }, body: form,
    }))
    expect(r.status).not.toBe(403)
  })

  it('M3: reward image must match MEDIA_KEY (single validator)', async () => {
    const { s } = await enable()
    expect((await s.send('rewards', 'POST', { ...R, image: 'https://evil.example/x.png' })).status).toBe(422)
    expect(await inMain((sql) => saveReward(sql, { ...R, image: 'https://evil.example/x.png' }, null))).toHaveProperty('errors')
  })

  it('O1: PUT rewards/:id never changes position; new reward goes last; order requires exact full id list (409 otherwise)', async () => {
    const { s } = await enable()
    const ids: number[] = []
    for (const name of ['A', 'B', 'C']) ids.push((await (await s.send('rewards', 'POST', { ...R, name })).json<{ id: number }>()).id)
    expect((await s.send('rewards/order', 'POST', { ids: [ids[2], ids[0], ids[1]] })).status).toBe(200)
    // Stale/partial list -> 409
    expect((await s.send('rewards/order', 'POST', { ids: [ids[0], ids[1]] })).status).toBe(409)
    await s.send(`rewards/${ids[1]}`, 'PUT', { ...R, name: 'B2', seenStock: null })
    await s.send('rewards', 'POST', { ...R, name: 'D' })
    const list = await (await s.send('rewards')).json<{ name: string }[]>()
    expect(list.map((r) => r.name)).toEqual(['C', 'A', 'B2', 'D'])
  })

  it('Q1: long and special searches answer 200', async () => {
    const { s } = await enable()
    for (const q of ['a'.repeat(60), 'Budi Santoso dari Kabupaten Kutai Kartanegara Utara', '%_', "'\"--", 'x'.repeat(3000)]) {
      expect((await s.send(`redemptions?q=${encodeURIComponent(q)}`)).status, q.slice(0, 20)).toBe(200)
    }
  })

  it('V1: refund-preview hides currentBalance and nextBalance without point.view', async () => {
    const { s, now, id } = await enable()
    await inMain((sql) => { const o = makeOrder(sql, 'V-1', id, 50_000, 0, 0, now); settleOrder(sql, o, now) })
    const st = await createStaffWith(s.admin, 'ref_priv', ['order.refund'])
    const r = await call(`${API}/orders/V-1/refund-preview`, { method: 'POST', cookie: st.cookie, body: { mode: 'total' } })
    expect(r.status).toBe(200)
    const b = await r.json<Record<string, unknown>>()
    expect(b.pointsLost).toBe(5)
    expect(b).not.toHaveProperty('currentBalance')
    expect(b).not.toHaveProperty('nextBalance')
  })

  it('N1: pointsMinus counts only what this refund pushes further below zero across all usable periods', async () => {
    const { now, id } = await enable()
    // Case 1: already -3, refund loses 5 -> pointsMinus = 5 (NOT 8).
    const r1 = await inMain((sql) => {
      const o = makeOrder(sql, 'N-1', id, 50_000, 0, 0, now); settleOrder(sql, o, now)
      const p1 = sql.exec<{ id: number }>('SELECT id FROM shopkit_point_periods ORDER BY id LIMIT 1').one().id
      post(sql, 'shopkit_point_entries', { customerId: id, periodId: p1, delta: -8, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      return refundPreview(sql, 'N-1', { mode: 'total' }, now) as { pointsLost: number; pointsMinus: number }
    })
    expect(r1.pointsLost).toBe(5)
    expect(r1.pointsMinus).toBe(5)

    // Case 2 (January): 2026 at 0, 2027 at 100, refund of 20 from 2026 -> usable stays +80, pointsMinus = 0!
    const jan10 = jakarta(2027, 1, 10, 10)
    const r2 = await inMain((sql) => {
      sql.exec('DELETE FROM shopkit_point_entries')
      sql.exec('DELETE FROM shopkit_turnover')
      sql.exec('DELETE FROM shopkit_point_periods')
      putSetting(sql, 'shopkit.pointsFrom', '2026-01-01', 1)
      const p26 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL) RETURNING id").one().id
      const p27 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL) RETURNING id").one().id
      const o26 = makeOrder(sql, 'N-26', id, 200_000, 0, 0, jakarta(2026, 12, 20, 10))
      settleOrder(sql, o26, jakarta(2026, 12, 20, 10))
      post(sql, 'shopkit_point_entries', { customerId: id, periodId: p26, delta: -20, kind: 'staff', reason: 'Spent', actorId: 1, at: jakarta(2026, 12, 21, 10) })
      post(sql, 'shopkit_point_entries', { customerId: id, periodId: p27, delta: 100, kind: 'staff', reason: 'Next yr', actorId: 1, at: jan10 })
      return refundPreview(sql, 'N-26', { mode: 'total' }, jan10) as { pointsLost: number; pointsMinus: number }
    })
    expect(r2.pointsLost).toBe(20)
    expect(r2.pointsMinus).toBe(0)
  })

  it('F1: while points are off, Penukaran Hadiah, detail, export, and Home close once nothing is waiting/approved', async () => {
    const { s, now, id } = await enable()
    const ses = await makeCustomerSession(id, now)
    const code = await inMain((sql, st) => {
      const p = makeOrder(sql, 'F-1', id, 200_000, 0, 0, now); settleOrder(sql, p, now)
      const rid = (saveReward(sql, { ...R }, null, now) as { id: number }).id
      return (redeemReward(st, ses.hash, { rewardId: rid, qty: 1, seen: 20 }, 'k', '', now) as { code: string }).code
    })
    await inMain((sql) => putSetting(sql, 'shopkit.points', false, 1))
    expect((await s.send('redemptions')).status).toBe(200)
    expect((await s.send(`redemptions/${code}`)).status).toBe(200)
    expect((await s.send('export/redemptions?format=csv')).status).toBe(200)
    expect((await (await s.send('home')).json<Record<string, unknown>>()).redemptionsWaiting).toBe(1)

    expect((await s.send(`redemptions/${code}`, 'POST', { action: 'reject', reason: 'Tidak jadi', seenStatus: 'waiting' })).status).toBe(200)
    expect((await s.send('redemptions')).status).toBe(404)
    expect((await s.send(`redemptions/${code}`)).status).toBe(404)
    expect((await s.send('export/redemptions?format=csv')).status).toBe(404)
    expect('redemptionsWaiting' in await (await s.send('home')).json<Record<string, unknown>>()).toBe(false)
  })

  it('J1: switching off mid-count gives no more points, records countStopped, never spins, and resuming counts nobody twice', async () => {
    const s = await poShop()
    const now = Date.now()
    const id = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const r = await inMain((sql, st) => {
      for (let i = 0; i < 450; i++) makeOrder(sql, `J-${i}`, id, 10_000, 0, 0, now - 1000)
      const save = (enabled: boolean, from: string, t: number) => savePointSettings(st, 1, { ...pointSettings(sql, t), enabled, from, per: 10_000, when: 'paid' }, t, '')
      const sum = () => sql.exec<{ n: number }>('SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries').one().n
      save(true, yearStartOf(now), now)
      runPointsAlarm(sql, now)
      const a = sum()
      save(false, yearStartOf(now), now + 1000)
      for (let i = 1; i < 6; i++) runPointsAlarm(sql, now + i * 61_000)
      const b = sum()
      const stopped = pointSettings(sql, now + 1000).countStopped
      const due = pointsDue(sql, now + 7 * 61_000)
      // Resume with 1 January -> finishes remaining 250 with NO double counting!
      save(true, yearStartOf(now), now + 8 * 61_000)
      for (let i = 8; i < 15; i++) runPointsAlarm(sql, now + i * 61_000)
      const c = sum()
      const afterStopped = pointSettings(sql, now + 15 * 61_000).countStopped
      return { a, b, c, stopped, afterStopped, spins: due !== null && due <= now + 7 * 61_000 }
    })
    expect(r.a).toBe(200)
    expect(r.b).toBe(200)
    expect(r.c).toBe(450)
    expect(r.stopped).toMatchObject({ fromDay: yearStartOf(now), doneTotal: 200, total: 450 })
    expect(r.afterStopped).toBeNull()
    expect(r.spins).toBe(false)
  }, 30_000)

  it('P1: customerPoints always includes the running period (even without a DB row yet), marking running=true', async () => {
    const s = await poShop()
    const june = jakarta(2026, 6, 15, 10)
    const jan = jakarta(2027, 1, 10, 10)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, june), enabled: true, from: '2026-06-15', per: 10_000, when: 'paid', yearly: true, until: '01-31' }, june, '')
      const p = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL) RETURNING id",
      ).one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p, delta: 35, kind: 'staff', reason: 'Seed', actorId: 1, at: june })
    })
    const { customerPoints } = await import('./points')
    const janView = await inMain((sql) => {
      const beforeCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_periods').one().n
      const v = customerPoints(sql, s.budi.code, 1, jan)!
      const afterCount = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_periods').one().n
      return { v, beforeCount, afterCount }
    })
    expect(janView.afterCount).toBe(janView.beforeCount) // pure read: never creates a period row!
    const run = janView.v.periods.find((p) => p.running)
    expect(run).toMatchObject({ firstDay: '2027-01-01', lastDay: '2027-12-31', usableUntil: '2028-01-31', periodId: null, balance: 0, running: true })
    const old = janView.v.periods.find((p) => p.firstDay === '2026-01-01')
    expect(old).toMatchObject({ balance: 35, running: false })

    // Also test a customer with nothing at all, and non-expiring ("tidak hangus") mode.
    const { adjustPoints } = await import('./points')
    await inMain((sql, st) => {
      const adj = adjustPoints(st, 1, { customerCode: s.budi.code, periodId: null, delta: 10, seen: 0, reason: 'Bonus 2027' }, jan)
      expect(adj).toMatchObject({ ok: true, balance: 10 })
      const after = customerPoints(sql, s.budi.code, 1, jan)!
      expect(after.periods.find((p) => p.firstDay === '2026-01-01')?.balance).toBe(35)
      expect(after.periods.find((p) => p.firstDay === '2027-01-01')).toMatchObject({ balance: 10, running: true })

      // Non-expiring mode with an ended period before today & a brand-new customer with no rows.
      sql.exec('DELETE FROM shopkit_point_entries')
      sql.exec('DELETE FROM shopkit_point_periods')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      savePointSettings(st, 1, { ...pointSettings(sql, jan), enabled: true, from: '2027-01-01', per: 15_000, when: 'paid', yearly: false }, jan, '')
      const ne = customerPoints(sql, s.budi.code, 1, jan)!
      expect(ne.periods).toHaveLength(1)
      expect(ne.periods[0]).toMatchObject({ periodId: null, firstDay: '2027-01-01', lastDay: null, usableUntil: null, rupiahPerPoint: 15_000, running: true, balance: 0 })
    })
  })

  it('audit: deleteResellerGroup strips the deleted group id from shopkit.pointsFor', async () => {
    const s = await enable()
    await inMain((sql, st) => {
      const gid = sql.exec<{ id: number }>('SELECT id FROM shopkit_reseller_groups ORDER BY id LIMIT 1').one().id
      const other = sql.exec<{ id: number }>("INSERT INTO shopkit_reseller_groups (name, notes, created_at) VALUES ('Other', '', 1) RETURNING id").one().id
      savePointSettings(st, 1, { ...pointSettings(sql, Date.now()), enabled: true, from: yearStartOf(), for: [gid, other], per: 10_000, when: 'paid' }, Date.now(), '')
      deleteResellerGroup(sql, gid)
      expect(pointSettings(sql).for).toEqual([other])
    })
    void s
  })
})

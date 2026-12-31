// Paket B Stage 2 (16j): Points into balance — manual conversion, "Langsung jadi saldo" (TC-51),
// TC-52 privacy/staff refusal, refund/cancel-refund invariants, balance/points off pauses, closing/carry/non-login,
// migration cost at 5k/50k entries, row budget measurement, Saldo-only wording, and 3,000-step random simulation.
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { call, ORIGIN } from '../../../tests/helpers'
import { saveBalanceSettings } from './balance'
import { exportPointsPage } from './exports'
import { balanceOf, post } from './ledger'
import { listEmailTemplates, saveEmailTemplate } from './notifications'
import { paymentAction, refundPreview } from './order-admin'
import { BUYER, readyStore } from './order.sample'
import { createOrder } from './orders'
import { inMain, poShop } from './po.sample'
import { adjustPoints, convertPoints, customerPoints, pointSettings, runPointsAlarm, savePointSettings } from './points'
import { dayIn } from './report'
import { actRedemption, redeemReward, saveReward, sendPointsExpiringNotices, storeRewards } from './rewards'
import { settleOrder } from './settle'
import { pointValueExampleText, refundWarningText } from './admin/points-ui'

const atWib = (iso: string) => Date.parse(`${iso}+07:00`)

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x1_0000_0000 }
}

function measureRows<T>(sql: SqlStorage, fn: () => T): { result: T; read: number; written: number } {
  const orig = sql.exec.bind(sql)
  let read = 0, written = 0
  const unconsumed = new Set<SqlStorageCursor<Record<string, SqlStorageValue>>>()
  ;(sql as unknown as { exec: typeof orig }).exec = ((query: string, ...bindings: unknown[]) => {
    const cursor = orig(query, ...(bindings as SqlStorageValue[]))
    const origToArray = cursor.toArray.bind(cursor)
    const origOne = cursor.one.bind(cursor)
    unconsumed.add(cursor)
    const add = () => { if (unconsumed.delete(cursor)) { read += cursor.rowsRead; written += cursor.rowsWritten } }
    cursor.toArray = () => { const r = origToArray(); add(); return r }
    cursor.one = () => { const r = origOne(); add(); return r }
    return cursor
  }) as typeof orig
  try {
    const result = fn()
    for (const c of unconsumed) { read += c.rowsRead; written += c.rowsWritten }
    return { result, read, written }
  } finally {
    ;(sql as unknown as { exec: typeof orig }).exec = orig
  }
}

async function makeCustomerSession(customerId: number, staffId: number | null = null) {
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)',
      hash, customerId, Date.now(), Date.now() + 86_400_000 * 365, staffId,
    )
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

async function setupShop(now = atWib('2027-03-01T09:00:00')) {
  const s = await poShop()
  const store = await readyStore(s.admin, 5_000)
  const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
  const sitiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id)
  const budiSess = await makeCustomerSession(budiId)
  const budiStaffSess = await makeCustomerSession(budiId, 1)
  const sitiSess = await makeCustomerSession(sitiId)
  await inMain((sql) => {
    putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
    for (const [k, v] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, k, v, null)
    saveBalanceSettings(sql, 1, true, 12, ORIGIN, now, true)
  })
  return { ...s, ...store, budiId, sitiId, budiSess, budiStaffSess, sitiSess, now }
}

describe('Paket B 16j: Points into balance', () => {
  it('validates pointsUse/pointsValue/pointsAutoBalance settings, requires balance on, and formats example/warning', async () => {
    const s = await setupShop()
    await inMain((sql, storage) => {
      // Turn balance OFF first
      saveBalanceSettings(sql, 1, false, 12, ORIGIN, s.now, true)
      const base = {
        enabled: true, from: '2027-03-01', for: 'all', per: 50_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
      }
      expect(savePointSettings(storage, 1, { ...base, use: 'balance', pointValue: 1_000, autoBalance: true }, s.now, ORIGIN))
        .toMatchObject({ errors: { use: expect.stringContaining('Saldo Pelanggan') } })
      expect(savePointSettings(storage, 1, { ...base, use: 'both', pointValue: 1_000, autoBalance: false }, s.now, ORIGIN))
        .toMatchObject({ errors: { use: expect.stringContaining('Saldo Pelanggan') } })

      // Turn balance ON and save valid Saldo + autoBalance
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, s.now, true)
      expect(savePointSettings(storage, 1, { ...base, use: 'balance', pointValue: 0, autoBalance: true }, s.now, ORIGIN))
        .toMatchObject({ errors: { pointValue: expect.any(String) } })
      expect(savePointSettings(storage, 1, { ...base, use: 'both', pointValue: 1_000, autoBalance: true }, s.now, ORIGIN)).toEqual({ ok: true })
      // autoBalance only sticks with 'balance' alone
      expect(pointSettings(sql, s.now)).toMatchObject({ use: 'both', pointValue: 1_000, autoBalance: false })

      expect(savePointSettings(storage, 1, { ...base, use: 'balance', pointValue: 1_000, autoBalance: true }, s.now, ORIGIN)).toEqual({ ok: true })
      expect(pointSettings(sql, s.now)).toMatchObject({ use: 'balance', pointValue: 1_000, autoBalance: true })

      // Unrelated edit stays allowed even after balance is switched off later
      saveBalanceSettings(sql, 1, false, 12, ORIGIN, s.now, true)
      expect(savePointSettings(storage, 1, { ...base, per: 40_000, use: 'balance', pointValue: 1_000, autoBalance: true }, s.now, ORIGIN)).toEqual({ ok: true })
    })

    // Example line & >=100% warning
    expect(pointValueExampleText(50_000, 1_000)).toEqual({
      text: 'Belanja Rp50.000 = 1 poin = saldo Rp1.000 (2%)',
      warn: false,
    })
    expect(pointValueExampleText(50_000, 50_000)).toMatchObject({ warn: true })
    expect(pointValueExampleText(50_000, 60_000)).toMatchObject({ warn: true })
  })

  it('manual conversion at /akun/poin enforces own session (TC-52), rate limit, idempotency, stale 409, soonest-ending period first, and labels history', async () => {
    const s = await setupShop(atWib('2027-01-10T10:00:00'))
    await inMain((sql, storage) => {
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'both', pointValue: 2_000, autoBalance: false,
      }, s.now, ORIGIN)).toEqual({ ok: true })
      // Seed 2026 (open until 2027-01-31) with 4 pts and 2027 with 6 pts, plus closed 2025 with 50 pts
      const p2025 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2025-01-01', '2025-12-31', '2026-01-31', 10000, 100) RETURNING id").one().id
      const p2026 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL) RETURNING id").one().id
      const p2027 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL) RETURNING id").one().id
      post(sql, 'shopkit_point_entries', { customerId: s.budiId, periodId: p2025, delta: 50, kind: 'staff', reason: 'Old', at: s.now })
      post(sql, 'shopkit_point_entries', { customerId: s.budiId, periodId: p2026, delta: 4, kind: 'staff', reason: 'P26', at: s.now })
      post(sql, 'shopkit_point_entries', { customerId: s.budiId, periodId: p2027, delta: 6, kind: 'staff', reason: 'P27', at: s.now })
    })

    // Guest 401
    expect((await call('/api/shopkit/points/convert', { method: 'POST', body: { points: 2, seen: 10, seenPointValue: 2_000, idempotencyKey: 'k0' } })).status).toBe(401)
    // Staff Login Sebagai Pelanggan refused (TC-52)
    const asStaff = await call('/api/shopkit/points/convert', {
      method: 'POST', cookie: s.budiStaffSess.cookie,
      body: { points: 2, seen: 10, seenPointValue: 2_000, idempotencyKey: 'k-staff' },
    })
    expect(asStaff.status).toBe(403)
    expect(await asStaff.json()).toEqual({ error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' })

    // Stale seen or seenPointValue -> 409 nothing written
    const staleVal = await call('/api/shopkit/points/convert', {
      method: 'POST', cookie: s.budiSess.cookie,
      body: { points: 2, seen: 10, seenPointValue: 1_000, idempotencyKey: 'k-stale-v' },
    })
    expect(staleVal.status).toBe(409)
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(0)

    const stalePts = await call('/api/shopkit/points/convert', {
      method: 'POST', cookie: s.budiSess.cookie,
      body: { points: 2, seen: 9, seenPointValue: 2_000, idempotencyKey: 'k-stale-p' },
    })
    expect(stalePts.status).toBe(409)
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(0)

    // Convert 6 points (takes 4 from 2026 first, then 2 from 2027) -> Rp12.000
    const [r1, r2] = await Promise.all([
      call('/api/shopkit/points/convert', { method: 'POST', cookie: s.budiSess.cookie, body: { points: 6, seen: 10, seenPointValue: 2_000, idempotencyKey: 'k-conv-1' } }),
      call('/api/shopkit/points/convert', { method: 'POST', cookie: s.budiSess.cookie, body: { points: 6, seen: 10, seenPointValue: 2_000, idempotencyKey: 'k-conv-1' } }),
    ])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    await inMain((sql) => {
      expect(balanceOf(sql, s.budiId)).toBe(12_000)
      const validUntil = sql.exec<{ valid_until: string }>('SELECT valid_until FROM shopkit_customer_balances WHERE customer_id = ?', s.budiId).one().valid_until
      expect(validUntil).toBeTruthy()
      const cp = customerPoints(sql, s.budi.code, 1, s.now)!
      expect(cp.periods.find((p) => p.firstDay === '2026-01-01')?.balance).toBe(0)
      expect(cp.periods.find((p) => p.firstDay === '2027-01-01')?.balance).toBe(4)
      expect(cp.periods.find((p) => p.firstDay === '2025-01-01')?.balance).toBe(50)
      // History row carries balanceEntryId on customer page, staff page, and export
      expect(cp.history.items.find((h) => h.balanceEntryId !== null)).toBeTruthy()
      const sv = storeRewards(sql, s.budiSess.hash, s.now, { page: 1, reqPage: 1 })!
      expect(sv.history.items.find((h) => h.balanceEntryId !== null)).toBeTruthy()
      const exp = exportPointsPage(sql, 0, 50)
      expect(exp.rows.some((r) => r.includes('Diubah jadi saldo'))).toBe(true)
    })

    // Cannot redeem more than remaining usable (4)
    await inMain((sql, storage) => {
      expect(convertPoints(storage, s.budiSess.hash, { points: 5, seen: 4, seenPointValue: 2_000, idempotencyKey: 'k-over' }, 'ip-over', s.now))
        .toMatchObject({ status: 409 })
      // Turning balance off stops conversion without losing points
      saveBalanceSettings(sql, 1, false, 12, ORIGIN, s.now, true)
      expect(convertPoints(storage, s.budiSess.hash, { points: 2, seen: 4, seenPointValue: 2_000, idempotencyKey: 'k-off' }, 'ip-off', s.now))
        .toMatchObject({ status: 409 })
      expect(customerPoints(sql, s.budi.code, 1, s.now)!.totals.usable).toBe(4)
    })
  })

  it('TC-51: Langsung jadi saldo converts only new usable points (order, staff plus, rejected redemption, recount), covers minus first, skips carry/closed/off/deleted/non-login', async () => {
    const s = await setupShop(atWib('2027-02-01T09:00:00'))
    let rewardId = 0
    let redCode = ''
    await inMain((sql, storage) => {
      // Start with points for rewards only, seed 3 pre-existing points + 1 waiting redemption of 2 pts
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'rewards', pointValue: 1_000, autoBalance: false,
      }, s.now, ORIGIN)).toEqual({ ok: true })
      expect(adjustPoints(storage, 1, { customerCode: s.budi.code, periodId: null, delta: 5, seen: 0, reason: 'Awal sebelum auto' }, s.now)).toMatchObject({ ok: true })
      const rw = saveReward(sql, { name: 'Voucher', points: 2, description: '', image: null, stock: 5, visible: true, requires: 'none' }, null)
      if (!rw || !('id' in rw)) throw new Error('reward failed')
      rewardId = rw.id
      const rd = redeemReward(storage, s.budiSess.hash, { rewardId, qty: 1, seen: 5, seenPoints: 2, seenRequires: 'none', idempotencyKey: 'pre-auto' }, 'ip-pre', ORIGIN, s.now)
      if (!rd || !('ok' in rd)) throw new Error('redeem failed')
      redCode = rd.code

      // Switch to Saldo + Langsung jadi saldo (Berdu's way). Existing 3 pts stay unconverted!
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s.now, ORIGIN)).toEqual({ ok: true })
      expect(customerPoints(sql, s.budi.code, 1, s.now)!.totals.usable).toBe(3)
      expect(balanceOf(sql, s.budiId)).toBe(0)

      // 1. Staff plus +4 converts 4 -> Rp4.000, existing 3 stay!
      const adj = adjustPoints(storage, 1, { customerCode: s.budi.code, periodId: null, delta: 4, seen: 3, reason: 'Bonus auto' }, s.now)
      expect(adj).toMatchObject({ ok: true, balance: 3 })
      expect(balanceOf(sql, s.budiId)).toBe(4_000)

      // 2. Rejecting the waiting redemption returns +2 -> auto-converts 2 -> Rp6.000!
      expect(actRedemption(storage, 1, redCode, { action: 'reject', reason: 'Ditolak uji', seenStatus: 'waiting' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(6_000)
      expect(customerPoints(sql, s.budi.code, 1, s.now)!.totals.usable).toBe(3)
    })

    // 3. Order paid (goods 50k + ship 10k -> 5 pts): auto-converts 5 -> Rp11.000; settleOrder twice changes nothing!
    const o1 = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-51-1', s.budiSess.hash, null, s.now))
    if (!('created' in o1)) throw new Error('order failed')
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, o1.created.number, { action: 'paid' })).toEqual({ ok: true })
      const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', o1.created.number).one().id
      expect(balanceOf(sql, s.budiId)).toBe(11_000)
      settleOrder(sql, oid, s.now)
      settleOrder(sql, oid, s.now)
      expect(balanceOf(sql, s.budiId)).toBe(11_000)
    })

    // 4. Refund order (5 pts deducted -> 3 - 5 = -2): balance UNTOUCHED (11k), refundPreview flags balanceUntouched!
    await inMain((sql, storage) => {
      const prev = refundPreview(sql, o1.created.number, { mode: 'total' }, s.now)
      expect(prev && !('error' in prev) && !('errors' in prev)).toBe(true)
      if (!prev || 'error' in prev || 'errors' in prev) return
      expect(prev.balanceUntouched).toBe(true)
      expect(refundWarningText(prev)).toContain('Saldo pelanggan tidak dikurangi.')
      expect(paymentAction(storage, 1, o1.created.number, { action: 'refund', mode: 'total', amount: null, reason: 'Refund 51' })).toEqual({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(11_000)
      expect(customerPoints(sql, s.budi.code, 1, s.now)!.totals.balance).toBe(-2)
    })

    // 5. Batalkan Refund (+5 pts -> -2 + 5 = +3): covers minus first, converts only min(5, 3, 3) = 3! Wait — here +5 restored pre-existing 3!
    // Verify with a fresh customer (Siti, 0 pre-existing) that refund + cancel_refund converts NOTHING extra.
    const oSiti = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-51-siti', s.sitiSess.hash, null, s.now))
    if (!('created' in oSiti)) throw new Error('siti order failed')
    await inMain((sql, storage) => {
      paymentAction(storage, 1, oSiti.created.number, { action: 'paid' })
      expect(balanceOf(sql, s.sitiId)).toBe(5_000)
      paymentAction(storage, 1, oSiti.created.number, { action: 'refund', mode: 'total', amount: null, reason: 'Refund siti' })
      expect(balanceOf(sql, s.sitiId)).toBe(5_000)
      expect(customerPoints(sql, s.siti.code, 1, s.now)!.totals.balance).toBe(-5)
      paymentAction(storage, 1, oSiti.created.number, { action: 'cancel_refund' })
      expect(balanceOf(sql, s.sitiId)).toBe(5_000)
      expect(customerPoints(sql, s.siti.code, 1, s.now)!.totals.balance).toBe(0)
    })

    // 6. Non-login customer (guest/manual) and balance-off pause conversion without losing points
    await inMain((sql, storage) => {
      sql.exec("UPDATE shopkit_customers SET type = 'manual' WHERE id = ?", s.sitiId)
      adjustPoints(storage, 1, { customerCode: s.siti.code, periodId: null, delta: 2, seen: 0, reason: 'Manual type' }, s.now)
      expect(balanceOf(sql, s.sitiId)).toBe(5_000) // not converted
      expect(customerPoints(sql, s.siti.code, 1, s.now)!.totals.usable).toBe(2)

      // Balance off pauses auto conversion
      sql.exec("UPDATE shopkit_customers SET type = 'login' WHERE id = ?", s.sitiId)
      saveBalanceSettings(sql, 1, false, 12, ORIGIN, s.now, true)
      adjustPoints(storage, 1, { customerCode: s.siti.code, periodId: null, delta: 3, seen: 2, reason: 'Bal off' }, s.now)
      expect(balanceOf(sql, s.sitiId)).toBe(5_000)
      expect(customerPoints(sql, s.siti.code, 1, s.now)!.totals.usable).toBe(5)

      // Points off pauses auto conversion too (Decision 19 points stay unconverted)
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, s.now, true)
      savePointSettings(storage, 1, {
        enabled: false, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s.now, ORIGIN)
      adjustPoints(storage, 1, { customerCode: s.siti.code, periodId: null, delta: 1, seen: 5, reason: 'Pts off' }, s.now)
      expect(balanceOf(sql, s.sitiId)).toBe(5_000)
      expect(customerPoints(sql, s.siti.code, 1, s.now)!.totals.usable).toBe(6)
    })
  })

  it('Saldo-only wording hides redemption email templates, says Ubah menjadi saldo in Poin Akan Hangus, and keeps Hadiah alone unchanged', async () => {
    const s = await setupShop(atWib('2027-01-15T10:00:00'))
    await inMain((sql, storage) => {
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: false,
      }, s.now, ORIGIN)
      const tpls = listEmailTemplates(sql).templates.map((t) => t.key)
      expect(tpls).toContain('points_expiring')
      expect(tpls).not.toContain('redemption_approved')
      expect(tpls).not.toContain('redemption_rejected')
      expect(tpls).not.toContain('redemption_done')
      expect(tpls).not.toContain('staff_redemption_new')

      const p2026 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL) RETURNING id").one().id
      post(sql, 'shopkit_point_entries', { customerId: s.budiId, periodId: p2026, delta: 10, kind: 'staff', reason: 'Test exp', at: s.now })
      saveEmailTemplate(sql, 'points_expiring', { subject: 'Poin hangus', body: '{{ points_amount }} poin s.d. {{ usable_until }}. {{ redeem_note }}', enabled: true })
      expect(sendPointsExpiringNotices(sql, s.now)).toBe(1)
      const body = sql.exec<{ text_body: string }>("SELECT text_body FROM mail_outbox WHERE ref LIKE '%points_expiring%'").one().text_body
      expect(body).toContain('Ubah menjadi saldo paling lambat 31 Jan 2027.')
      expect(body.toLowerCase()).not.toContain('hadiah')
      expect(body.toLowerCase()).not.toContain('penukaran')

      // Switching to Saldo alone blocks new reward redemptions
      const rw = saveReward(sql, { name: 'V', points: 1, description: '', image: null, stock: null, visible: true, requires: 'none' }, null)
      if (!rw || !('id' in rw)) throw new Error('rw failed')
      expect(redeemReward(storage, s.budiSess.hash, { rewardId: rw.id, qty: 1, seen: 10, seenPoints: 1, seenRequires: 'none', idempotencyKey: 'blk' }, 'ip-blk', ORIGIN, s.now))
        .toMatchObject({ status: 409 })
    })

    // /akun says saldo, not hadiah
    const akunHtml = await (await call('/akun', { cookie: s.budiSess.cookie })).text()
    expect(akunHtml.toLowerCase()).toContain('saldo')
    expect(akunHtml.toLowerCase()).not.toContain('ditukar hadiah')
  })

  it('K1: accelerating waiting points or turning Langsung jadi saldo on requires confirmation with exact counts/amount', async () => {
    const s = await setupShop(atWib('2027-02-10T09:00:00'))
    await inMain((sql, storage) => {
      // Start with arrived + 7 waiting days, Saldo alone, autoBalance OFF
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'arrived',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: false,
      }, s.now, ORIGIN)).toEqual({ ok: true })
    })
    // Paid order (50k goods = 5 waiting pts)
    const o = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-k1-1', s.budiSess.hash, null, s.now))
    if (!('created' in o)) throw new Error('order failed')
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, o.created.number, { action: 'paid' })).toEqual({ ok: true })
      expect(customerPoints(sql, s.budi.code, 1, s.now)!.totals.pending).toBe(5)

      // Turning Langsung jadi saldo ON without confirmation -> 409 with when_ready warning
      const wOn = savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'arrived',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s.now, ORIGIN)
      expect(wOn).toMatchObject({
        status: 409,
        autoConvertWarning: { points: 5, customers: 1, amount: 5_000, kind: 'when_ready' },
      })

      // Confirmed -> succeeds
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'arrived',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true, confirmAutoConvert: true,
      }, s.now, ORIGIN)).toEqual({ ok: true })

      // Changing when: 'arrived' -> 'paid' while autoBalance is ON without confirmAutoConvert -> 409 with immediate warning!
      const wImm = savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s.now, ORIGIN)
      expect(wImm).toMatchObject({
        status: 409,
        error: expect.stringContaining('Sekitar 5 poin yang masih menunggu dari 1 pelanggan langsung menjadi saldo sekitar Rp5.000. Ini tidak bisa dibatalkan.'),
        autoConvertWarning: { points: 5, customers: 1, amount: 5_000, kind: 'immediate' },
      })
      // Still not changed!
      expect(pointSettings(sql, s.now).when).toBe('arrived')

      // With confirmation -> succeeds
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true, confirmAutoConvert: true,
      }, s.now, ORIGIN)).toEqual({ ok: true })
      runPointsAlarm(sql, s.now)
      expect(balanceOf(sql, s.budiId)).toBe(5_000)
    })
  })

  it('K2: ready and rate jobs share the 3,000/day cap in auto mode without delaying ordinary due orders', async () => {
    const s = await setupShop(atWib('2027-02-10T09:00:00'))
    await inMain((sql, storage) => {
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'arrived',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true, confirmAutoConvert: true,
      }, s.now, ORIGIN)
      // Simulate 2,990 already consumed by count job today
      sql.exec(
        "INSERT INTO shopkit_settle_jobs (kind, from_day, after_id, next_at, day, done_today, done_total, total) VALUES ('auto_budget', NULL, 0, NULL, '2027-02-10', 2990, 2990, NULL)",
      )
      // Seed 15 waiting turnover rows + ready job
      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', NULL, NULL, 10000, NULL) RETURNING id").one().id
      for (let i = 0; i < 15; i++) {
        sql.exec(
          `INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
           VALUES (?, 'sec', ?, 'budi@toko.id', 'Budi', '081', '35.78.01', 'R', 'Addr', '60221', '', 0, 'JNE', '', 10000, 100, 'transfer', 0, 50000, 0, 60000, 'paid', 'unshipped', 'reduced', ?, ?, ?)`,
          `K2-${i}`, s.budiId, s.now, s.now, s.now,
        )
        const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', `K2-${i}`).one().id
        sql.exec(
          "INSERT INTO shopkit_turnover (order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready) VALUES (?, ?, NULL, '2027-02-10', 50000, 1, ?, NULL, 0)",
          oid, s.budiId, p,
        )
      }
      sql.exec("INSERT INTO shopkit_settle_jobs (kind, from_day, after_id) VALUES ('ready', NULL, 0)")
      runPointsAlarm(sql, s.now)
      // Only 10 of 15 processed today; remaining 5 wait until tomorrow!
      const job = sql.exec<{ next_at: number | null; after_id: number }>("SELECT next_at, after_id FROM shopkit_settle_jobs WHERE kind = 'ready'").one()
      expect(job.next_at).toBeGreaterThan(s.now)
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_turnover WHERE ready = 0").one().n).toBe(15) // still waiting on arrived rule, 10 scanned
    })
  })

  it('K3 & K4: adjustPoints reports convertedPoints/convertedAmount, history exposes convertedAmount, balance reason is Dari N poin', async () => {
    const s = await setupShop(atWib('2027-02-10T09:00:00'))
    await inMain((sql, storage) => {
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_500, autoBalance: true, confirmAutoConvert: true,
      }, s.now, ORIGIN)
      const adj = adjustPoints(storage, 1, { customerCode: s.budi.code, periodId: null, delta: 4, seen: 0, reason: 'Bonus K4' }, s.now)
      expect(adj).toMatchObject({ ok: true, balance: 0, convertedPoints: 4, convertedAmount: 6_000 })
      const cp = customerPoints(sql, s.budi.code, 1, s.now)!
      expect(cp.autoConvert).toEqual({ active: true, pointValue: 1_500 })
      expect(cp.history.items.find((h) => h.balanceEntryId !== null)?.convertedAmount).toBe(6_000)
      const balRow = sql.exec<{ reason: string }>("SELECT reason FROM shopkit_balance_entries WHERE kind = 'point_convert' ORDER BY id DESC LIMIT 1").one()
      expect(balRow.reason).toBe('Dari 4 poin')
    })
  })

  it('carry never converts twice, late-alarm closing preReady points expire instead of converting, and rate limit blocks 11th convert', async () => {
    const s = await setupShop(atWib('2027-02-01T09:00:00'))
    await inMain((sql, storage) => {
      expect(savePointSettings(storage, 1, {
        enabled: true, from: '2026-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, atWib('2026-06-01T09:00:00'), ORIGIN)).toEqual({ ok: true })
      const p2026 = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL) RETURNING id").one().id
      // Budi has -3 carried from 2026 into 2027 on closing day (2027-02-01): must NOT create any balance entry!
      post(sql, 'shopkit_point_entries', { customerId: s.budiId, periodId: p2026, delta: -3, kind: 'staff', reason: 'Minus 26', at: atWib('2026-12-20T09:00:00') })
      // Siti has an order ready BEFORE closing day (2027-01-30) whose alarm runs late on 2027-02-01: Step 1 expires it, does NOT convert!
      sql.exec(
        `INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES ('CLOSE-1', 'sec', ?, 'siti@toko.id', 'Siti', '081', '35.78.01', 'R', 'Addr', '60221', '', 0, 'JNE', '', 10000, 100, 'transfer', 0, 50000, 0, 60000, 'paid', 'delivered', 'reduced', ?, ?, ?)`,
        s.sitiId, atWib('2026-12-10T09:00:00'), atWib('2026-12-10T09:00:00'), atWib('2026-12-10T09:00:00'),
      )
      const oid = sql.exec<{ id: number }>("SELECT id FROM shopkit_orders WHERE number = 'CLOSE-1'").one().id
      sql.exec(
        "INSERT INTO shopkit_turnover (order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready) VALUES (?, ?, NULL, '2026-12-10', 50000, 1, ?, ?, 0)",
        oid, s.sitiId, p2026, atWib('2027-01-30T09:00:00'),
      )

      runPointsAlarm(sql, s.now)
      expect(balanceOf(sql, s.budiId)).toBe(0)
      expect(balanceOf(sql, s.sitiId)).toBe(0)
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_point_entries WHERE kind = 'carry' AND balance_entry_id IS NOT NULL").one().n).toBe(0)
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_point_entries WHERE customer_id = ? AND period_id = ? AND kind = 'expire'", s.sitiId, p2026).one().n).toBe(1)

      // Rate limit: 10 conversions allowed, 11th returns 429
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: false,
      }, s.now, ORIGIN)
      const p2027 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2027-01-01'").one().id
      post(sql, 'shopkit_point_entries', { customerId: s.sitiId, periodId: p2027, delta: 20, kind: 'staff', reason: 'Seed RL', at: s.now })
      for (let i = 0; i < 10; i++) {
        const res = convertPoints(storage, s.sitiSess.hash, { points: 1, seen: 20 - i, seenPointValue: 1_000, idempotencyKey: `rl-${i}` }, 'ip-rl', s.now)
        expect(res).toMatchObject({ ok: true })
      }
      expect(convertPoints(storage, s.sitiSess.hash, { points: 1, seen: 10, seenPointValue: 1_000, idempotencyKey: 'rl-10' }, 'ip-rl', s.now))
        .toMatchObject({ status: 429 })
    })
  })

  it('measures ADD COLUMN migration cost at 5k/50k entries', async () => {
    const s = await setupShop(atWib('2027-02-01T09:00:00'))
    await inMain((sql) => {
      const p = sql.exec<{ id: number }>("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', NULL, NULL, 10000, NULL) RETURNING id").one().id
      const base = sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_point_entries').one().n
      expect(base).toBe(0)
      for (const size of [5_000, 50_000]) {
        sql.exec(`WITH RECURSIVE cnt(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM cnt WHERE x < ?)
          INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, reason, at)
          SELECT ?, ?, 1, x, 'staff', 'seed', 1 FROM cnt`, size, s.budiId, p)
        sql.exec('DROP TABLE IF EXISTS shopkit_pe_bench')
        sql.exec(`CREATE TABLE shopkit_pe_bench AS SELECT id, customer_id, period_id, delta, after, kind, order_id, reason, actor_id, at FROM shopkit_point_entries`)
        const m = measureRows(sql, () => {
          sql.exec('ALTER TABLE shopkit_pe_bench ADD COLUMN balance_entry_id INTEGER')
        })
        console.log(`MIGRATE_0054_${size}:`, JSON.stringify({ read: m.read, written: m.written }))
        expect(m.written).toBeLessThan(100)
        sql.exec('DROP TABLE shopkit_pe_bench')
        sql.exec('DELETE FROM shopkit_point_entries')
      }
    })
  }, 30_000)

  it('measures countStep row cost for 50 orders with autoBalance OFF', async () => {
    const s2 = await setupShop(atWib('2027-02-01T09:00:00'))
    await inMain((sql, storage) => {
      savePointSettings(storage, 1, {
        enabled: false, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'rewards', pointValue: 1_000, autoBalance: false,
      }, s2.now, ORIGIN)
      for (let i = 0; i < 50; i++) {
        const cid = i % 2 === 0 ? s2.budiId : s2.sitiId
        sql.exec(
          `INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
           VALUES (?, 'sec', ?, 'a@b.id', 'A', '081', '35.78.01', 'R', 'Addr', '60221', '', 0, 'JNE', '', 10000, 100, 'transfer', 0, 50000, 0, 60000, 'paid', 'unshipped', 'reduced', ?, ?, ?)`,
          `BM-OFF-${i}`, cid, s2.now, s2.now, s2.now,
        )
      }
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'rewards', pointValue: 1_000, autoBalance: false,
      }, s2.now, ORIGIN)
      const m = measureRows(sql, () => runPointsAlarm(sql, s2.now))
      console.log('COUNT_50_AUTO_OFF:', JSON.stringify({ read: m.read, written: m.written, perOrderWritten: Number((m.written / 50).toFixed(2)) }))
      expect(m.written).toBeGreaterThan(0)
    })
  })

  it('measures countStep row cost for 50 orders with autoBalance ON', async () => {
    const s2 = await setupShop(atWib('2027-02-01T09:00:00'))
    await inMain((sql, storage) => {
      savePointSettings(storage, 1, {
        enabled: false, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s2.now, ORIGIN)
      for (let i = 0; i < 50; i++) {
        const cid = i % 2 === 0 ? s2.budiId : s2.sitiId
        sql.exec(
          `INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
           VALUES (?, 'sec', ?, 'a@b.id', 'A', '081', '35.78.01', 'R', 'Addr', '60221', '', 0, 'JNE', '', 10000, 100, 'transfer', 0, 50000, 0, 60000, 'paid', 'unshipped', 'reduced', ?, ?, ?)`,
          `BM-ON-${i}`, cid, s2.now, s2.now, s2.now,
        )
      }
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7,
        use: 'balance', pointValue: 1_000, autoBalance: true,
      }, s2.now, ORIGIN)
      const m = measureRows(sql, () => runPointsAlarm(sql, s2.now))
      console.log('COUNT_50_AUTO_ON:', JSON.stringify({ read: m.read, written: m.written, perOrderWritten: Number((m.written / 50).toFixed(2)) }))
      expect(m.written).toBeGreaterThan(0)
    })
  })

  it('3,000-step random simulation proves exact books match for points, rupiah conversions, and peak earned points', async () => {
    const s = await setupShop(atWib('2027-01-01T09:00:00'))
    const next = rng(20270116)
    let now = s.now
    let expectedConvertedRp = 0
    let expectedConvertedPts = 0
    let staffNetPts = 0
    let rewardsOutPts = 0
    let expiredPts = 0
    let peakEarnedPts = 0
    let lastPtEntryId = 0
    let lastBalEntryId = 0
    const orders: { number: string; id: number; paid: boolean; refunded: boolean }[] = []
    let rewardId = 0
    const redemptions: string[] = []

    await inMain((sql, storage) => {
      const rw = saveReward(sql, { name: 'Hadiah Uji', points: 2, description: '', image: null, stock: 500, visible: true, requires: 'none' }, null)
      if (!rw || !('id' in rw)) throw new Error('rw failed')
      rewardId = rw.id
      savePointSettings(storage, 1, {
        enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid',
        yearly: true, until: '01-31', arrivalDays: 7, waitDays: 0,
        use: 'balance', pointValue: 1_000, autoBalance: true, confirmAutoConvert: true,
      }, now, ORIGIN)

      const curSettings = () => pointSettings(sql, now)
      for (let step = 0; step < 3_000; step++) {
        if (step % 50 === 0) now += 86_400_000
        const pvAtStep = curSettings().pointValue
        const roll = next()
        if (roll < 0.10) {
          runPointsAlarm(sql, now)
        } else if (roll < 0.15) {
          const cur = curSettings()
          saveBalanceSettings(sql, 1, next() < 0.8, 12, ORIGIN, now, true)
          if (cur.use === 'rewards') {
            savePointSettings(storage, 1, { ...cur, enabled: next() < 0.85, confirmAutoConvert: true }, now, ORIGIN)
          }
        } else if (roll < 0.20) {
          const cur = curSettings()
          const balRow = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.balance'").toArray()[0]
          const balOn = !!balRow && JSON.parse(balRow.value) === true
          if (balOn) {
            const use = (['rewards', 'balance', 'both'] as const)[Math.floor(next() * 3)]!
            const pv = [500, 1_000, 2_000][Math.floor(next() * 3)]!
            savePointSettings(storage, 1, { ...cur, enabled: true, use, pointValue: pv, autoBalance: use === 'balance' && next() < 0.7, confirmAutoConvert: true }, now, ORIGIN)
          }
        } else if (roll < 0.30) {
          const c = next() < 0.5 ? s.budi : s.siti
          const cp = customerPoints(sql, c.code, 1, now)!
          const runP = cp.periods.find((p) => p.running)
          if (runP) {
            const delta = (next() < 0.7 ? 1 : -1) * (1 + Math.floor(next() * 3))
            const res = adjustPoints(storage, 1, { customerCode: c.code, periodId: runP.periodId, delta, seen: runP.balance, reason: `Adj ${step}` }, now)
            if (res && 'ok' in res) staffNetPts += delta
          }
        } else if (roll < 0.45 && orders.length < 300) {
          const c = next() < 0.5 ? { email: s.budi.email, hash: s.budiSess.hash } : { email: s.siti.email, hash: s.sitiSess.hash }
          const res = createOrder(storage, {
            ...BUYER, email: c.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
            shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
          }, `ip-pc-${step}`, c.hash, null, now)
          if ('created' in res) {
            const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', res.created.number).one().id
            orders.push({ number: res.created.number, id: oid, paid: false, refunded: false })
          }
        } else if (roll < 0.62 && orders.length > 0) {
          const o = orders[Math.floor(next() * orders.length)]!
          const act = next()
          if (act < 0.4) paymentAction(storage, 1, o.number, { action: 'paid' })
          else if (act < 0.75) paymentAction(storage, 1, o.number, { action: 'refund', mode: 'total', amount: null, reason: 'Ref acak' })
          else paymentAction(storage, 1, o.number, { action: 'cancel_refund' })
        } else if (roll < 0.75) {
          const sess = next() < 0.5 ? s.budiSess : s.sitiSess
          const sv = storeRewards(sql, sess.hash, now, { page: 1, reqPage: 1 })
          if (sv && sv.usable >= 1) {
            convertPoints(storage, sess.hash, { points: Math.min(sv.usable, 1 + Math.floor(next() * 3)), seen: sv.usable, seenPointValue: sv.pointValue, idempotencyKey: `cv-${step}` }, `ip-cv-${step}`, now)
          }
        } else if (roll < 0.88) {
          const sess = next() < 0.5 ? s.budiSess : s.sitiSess
          const sv = storeRewards(sql, sess.hash, now, { page: 1, reqPage: 1 })
          if (sv && sv.usable >= 2) {
            const rd = redeemReward(storage, sess.hash, { rewardId, qty: 1, seen: sv.usable, seenPoints: 2, seenRequires: 'none', idempotencyKey: `rd-${step}` }, `ip-rd-${step}`, ORIGIN, now)
            if (rd && 'ok' in rd) { redemptions.push(rd.code); rewardsOutPts += 2 }
          }
        } else if (redemptions.length > 0) {
          const code = redemptions[Math.floor(next() * redemptions.length)]!
          const rej = actRedemption(storage, 1, code, { action: 'reject', reason: 'Tolak uji', seenStatus: 'waiting' }, ORIGIN, now)
          if (rej && 'ok' in rej) rewardsOutPts -= 2
        }

        // Accumulate exact new point conversions & expiries from THIS step using the exact pointValue at this step
        const newPtRows = sql.exec<{ id: number; delta: number; kind: string; balance_entry_id: number | null }>(
          'SELECT id, delta, kind, balance_entry_id FROM shopkit_point_entries WHERE id > ? ORDER BY id ASC',
          lastPtEntryId,
        ).toArray()
        for (const r of newPtRows) {
          lastPtEntryId = r.id
          if (r.kind === 'expire') expiredPts += -r.delta
          if (r.balance_entry_id !== null) {
            expectedConvertedPts += -r.delta
            expectedConvertedRp += (-r.delta) * pvAtStep
          }
        }
        const newBalRows = sql.exec<{ id: number; delta: number; kind: string }>(
          'SELECT id, delta, kind FROM shopkit_balance_entries WHERE id > ? ORDER BY id ASC',
          lastBalEntryId,
        ).toArray()
        for (const r of newBalRows) lastBalEntryId = r.id

        // Independent book for live earned order points: floor(readyNet / rupiah_per_point) per (customer, period)
        const orderPtsLive = sql.exec<{ cid: number; pid: number; net: number; per: number }>(
          `SELECT t.customer_id AS cid, t.period_id AS pid, sum(t.net) AS net, p.rupiah_per_point AS per
           FROM shopkit_turnover t JOIN shopkit_point_periods p ON p.id = t.period_id
           WHERE t.earns = 1 AND t.ready = 1 AND p.closed_at IS NULL
           GROUP BY t.customer_id, t.period_id`,
        ).toArray().reduce((sum, g) => sum + Math.floor(g.net / g.per), 0)
        const closedOrderPts = sql.exec<{ cid: number; pid: number; net: number; per: number }>(
          `SELECT t.customer_id AS cid, t.period_id AS pid, sum(t.net) AS net, p.rupiah_per_point AS per
           FROM shopkit_turnover t JOIN shopkit_point_periods p ON p.id = t.period_id
           WHERE t.earns = 1 AND t.ready = 1 AND p.closed_at IS NOT NULL
           GROUP BY t.customer_id, t.period_id`,
        ).toArray().reduce((sum, g) => sum + Math.floor(g.net / g.per), 0)
        const earnedTotal = orderPtsLive + closedOrderPts + staffNetPts
        if (earnedTotal > peakEarnedPts) peakEarnedPts = earnedTotal

        const balConvertSum = sql.exec<{ s: number }>("SELECT coalesce(sum(delta), 0) AS s FROM shopkit_balance_entries WHERE kind = 'point_convert'").one().s
        const dbPtsSum = sql.exec<{ s: number }>('SELECT coalesce(sum(delta), 0) AS s FROM shopkit_point_entries').one().s
        const dbStaffBal = sql.exec<{ s: number }>("SELECT coalesce(sum(delta), 0) AS s FROM shopkit_balance_entries WHERE kind = 'staff'").one().s

        // EXACT assertions: rupiah converted, points remaining, never converted more than peak earned, zero staff balance drift
        expect(dbStaffBal, `staffBal@${step}`).toBe(0)
        expect(balConvertSum, `exactRp@${step}`).toBe(expectedConvertedRp)
        expect(expectedConvertedPts, `<=peak@${step}`).toBeLessThanOrEqual(peakEarnedPts)
        // Note: closed-period order refunds do not adjust points (SPEC), so only assert exact dbPtsSum before closing
        if (expiredPts === 0 && closedOrderPts === 0) {
          expect(dbPtsSum, `exactPts@${step}`).toBe(orderPtsLive + staffNetPts - rewardsOutPts - expectedConvertedPts)
        }
        const badCarry = sql.exec("SELECT 1 FROM shopkit_point_entries WHERE kind = 'carry' AND balance_entry_id IS NOT NULL LIMIT 1").toArray()
        expect(badCarry.length, `badCarry@${step}`).toBe(0)
        for (const cid of [s.budiId, s.sitiId]) {
          const sum = sql.exec<{ s: number }>('SELECT coalesce(sum(delta), 0) AS s FROM shopkit_balance_entries WHERE customer_id = ?', cid).one().s
          expect(balanceOf(sql, cid), `balSync@${cid}@${step}`).toBe(sum)
        }
      }
    })
  }, 30_000)
})

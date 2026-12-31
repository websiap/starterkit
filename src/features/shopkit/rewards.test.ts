import { describe, expect, it } from 'vitest'
import { BUYER, productInput } from './order.sample'
import { dayOf, inMain, main, poShop } from './po.sample'
import { adjustPoints, customerPoints, pointSettings, pointsDue, runPointsAlarm, savePointSettings } from './points'
import { post } from './ledger'
import {
  actRedemption,
  cancelRedemption,
  deleteReward,
  deleteRewardWindow,
  getRedemption,
  listRedemptions,
  maskBankNumber,
  redeemReward,
  saveReward,
  saveRewardSchedule,
  saveRewardWindow,
  sendPointsExpiringNotices,
  storeRewards,
  type RewardInput,
} from './rewards'
import { deleteCustomer } from './customers'
import { saveEmailTemplate } from './notifications'
import { discoveryCacheOf, invalidateAfter, storefrontCacheOf } from './cache'
import { settleOrder } from './settle'
import { findOrCreatePeriod } from './points'
import { isAddress } from '@/features/mail/contract'
import { putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { call } from '../../../tests/helpers'

const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const yearStartOf = (at = Date.now()) => `${dayOf(at).slice(0, 4)}-01-01`

const outboxOf = (sql: SqlStorage) =>
  sql.exec<{ id: number; to_address: string; subject: string; text_body: string; ref: string }>('SELECT id, to_address, subject, text_body, ref FROM mail_outbox ORDER BY id').toArray()

const entriesOf = (sql: SqlStorage) =>
  sql.exec<{ id: number; customer_id: number | null; period_id: number; delta: number; after: number; kind: string }>('SELECT id, customer_id, period_id, delta, after, kind FROM shopkit_point_entries ORDER BY id').toArray()

const periodsOf = (sql: SqlStorage) =>
  sql.exec<{ id: number; first_day: string; last_day: string | null; usable_until: string | null; rupiah_per_point: number; closed_at: number | null }>('SELECT * FROM shopkit_point_periods ORDER BY first_day, id').toArray()

const enableMail = (sql: SqlStorage) => {
  for (const [k, v] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.example.com', 'mail.fromAddress': 'toko@example.com', 'mail.password': 'secret' })) {
    putSetting(sql, k, v, 1)
  }
  sql.exec("UPDATE users SET profile_email = 'staf@example.com' WHERE id = 1")
}

const randomHex64 = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')

async function makeSession(customerId: number, staffId: number | null = null, now = Date.now()) {
  const token = randomHex64()
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)', hash, customerId, now, now + 86_400_000 * 400, staffId)
  })
  return { token, hash }
}

function assertPointRewardInvariants(sql: SqlStorage) {
  const running = new Map<string, number>()
  for (const row of entriesOf(sql)) {
    const key = `${row.customer_id ?? 'null'}:${row.period_id}`
    const next = (running.get(key) ?? 0) + row.delta
    expect(row.delta, `entry ${row.id} non-zero`).not.toBe(0)
    expect(row.after, `entry ${row.id} running sum`).toBe(next)
    running.set(key, next)
  }
  const periods = periodsOf(sql)
  expect(periods.filter((p) => p.last_day === null).length).toBeLessThanOrEqual(1)
  for (let i = 0; i < periods.length - 1; i++) {
    expect(periods[i]!.last_day !== null && periods[i]!.last_day! < periods[i + 1]!.first_day).toBe(true)
  }
  const liveSum = sql.exec<{ period_id: number; n: number }>(
    `SELECT rp.period_id, coalesce(sum(rp.points), 0) AS n
     FROM shopkit_redemption_points rp
     JOIN shopkit_redemptions r ON r.id = rp.redemption_id
     WHERE r.status IN ('waiting', 'approved', 'done')
     GROUP BY rp.period_id`,
  ).toArray()
  const netTaken = sql.exec<{ period_id: number; n: number }>(
    `SELECT period_id, coalesce(sum(-delta), 0) AS n
     FROM shopkit_point_entries
     WHERE kind IN ('redeem', 'redeem_return')
     GROUP BY period_id`,
  ).toArray()
  // Note: when a closed period's share is returned to the running period on reject, it moves between periods;
  // total taken across all periods must match live redemptions minus voided closed-period cancellations.
  const voided = sql.exec<{ n: number }>(
    `SELECT coalesce(sum(voided_points), 0) AS n FROM shopkit_redemptions WHERE status = 'cancelled'`,
  ).one().n
  const totalLive = liveSum.reduce((s, r) => s + r.n, 0)
  const totalTaken = netTaken.reduce((s, r) => s + r.n, 0)
  expect(totalTaken - voided, 'net points taken across periods matches live redemptions').toBe(totalLive)
}

async function setupRewardStore(now = jakarta(2026, 6, 15, 10, 0), yearly = true) {
  const shop = await poShop()
  const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', shop.budi.code).one().id)
  const sitiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', shop.siti.code).one().id)
  const budiSession = await makeSession(budiId, null, now)
  const sitiSession = await makeSession(sitiId, null, now)
  const staffAsBudi = await makeSession(budiId, 1, now)
  const enableAt = async (at: number, patch: Record<string, unknown> = {}) => {
    const res = await inMain((sql, storage) => {
      const cur = pointSettings(sql, at)
      return savePointSettings(storage, 1, {
        enabled: true, from: yearStartOf(at), for: cur.for, per: 50_000, when: 'paid',
        yearly, until: '01-31', arrivalDays: 14, waitDays: 7, ...patch,
      }, at, 'https://toko.example')
    })
    expect(res).toEqual({ ok: true })
  }
  await enableAt(now)
  const givePoints = (customerId: number, periodDay: string, delta: number, at = now) => inMain((sql) => {
    let p = periodsOf(sql).find((x) => x.first_day <= periodDay && (x.last_day === null || x.last_day >= periodDay))
    if (!p) {
      const y = periodDay.slice(0, 4)
      p = sql.exec<ReturnType<typeof periodsOf>[number]>(
        yearly
          ? 'INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 50000, NULL) RETURNING *'
          : 'INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, NULL, NULL, 50000, NULL) RETURNING *',
        ...(yearly ? [`${y}-01-01`, `${y}-12-31`, `${Number(y) + 1}-01-31`] : [periodDay]),
      ).one()
    }
    post(sql, 'shopkit_point_entries', { customerId, periodId: p.id, delta, kind: 'staff', reason: 'Seed test', actorId: 1, at })
    return p.id
  })
  const makeReward = async (override: Partial<RewardInput> = {}) => {
    const res = await inMain((sql) => saveReward(sql, {
      name: 'Voucher 50rb', points: 10, description: 'Voucher belanja', image: null,
      stock: 5, visible: true, position: 0, requires: 'none', ...override,
    }, null, now))
    expect(res && 'id' in res, JSON.stringify(res)).toBe(true)
    return (res as { id: number }).id
  }
  return { ...shop, budiId, sitiId, budiSession, sitiSession, staffAsBudi, enableAt, givePoints, makeReward }
}

describe('TC-39 redemption concurrency, limits, idempotency, and validation', () => {
  it('allows only one of two concurrent redemptions when points, stock, window limit, or year limit suffice for one', async () => {
    const now = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(now)
    const p2026 = await s.givePoints(s.budiId, '2026-06-01', 10, now)
    const rPoints = await s.makeReward({ name: 'Poin 10', points: 10, stock: 10 })

    // 1. Points for one: concurrent calls.
    const [a1, a2] = await Promise.all([
      inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rPoints, qty: 1, seen: 10 }, 'c1', 'https://toko.example', now)),
      inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rPoints, qty: 1, seen: 10 }, 'c2', 'https://toko.example', now)),
    ])
    expect([a1, a2].filter((r) => r && 'ok' in r)).toHaveLength(1)
    expect([a1, a2].filter((r) => r && 'error' in r)).toHaveLength(1)
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, now)?.totals.usable)).toBe(0)

    // 2. Stock for one: two different customers race for stock = 1.
    await s.givePoints(s.budiId, '2026-06-01', 20, now)
    await s.givePoints(s.sitiId, '2026-06-01', 20, now)
    const rStock = await s.makeReward({ name: 'Stok 1', points: 5, stock: 1 })
    const [st1, st2] = await Promise.all([
      inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rStock, qty: 1, seen: 20 }, 'c1', 'https://toko.example', now)),
      inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rStock, qty: 1, seen: 20 }, 'c2', 'https://toko.example', now)),
    ])
    expect([st1, st2].filter((r) => r && 'ok' in r)).toHaveLength(1)
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', rStock).one().stock)).toBe(0)

    // 3. Window limit = 1 with two concurrent calls.
    await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 5 })
      saveRewardWindow(sql, { periodId: p2026, year: 2026, name: 'Juni', firstDay: '2026-06-01', lastDay: '2026-06-30', maxPerCustomer: 1 }, null, now)
    })
    const rUnlimited = await s.makeReward({ name: 'Bebas', points: 5, stock: null })
    const [w1, w2] = await Promise.all([
      inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rUnlimited, qty: 1, seen: 20 }, 'c2', 'https://toko.example', now)),
      inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rUnlimited, qty: 1, seen: 20 }, 'c2', 'https://toko.example', now)),
    ])
    expect([w1, w2].filter((r) => r && 'ok' in r)).toHaveLength(1)

    // 4. Yearly limit = 1 (with higher window limit).
    await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'always', yearMax: 1 })
    })
    const yRes = await inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rUnlimited, qty: 1, seen: 15 }, 'c2', 'https://toko.example', now))
    expect(yRes).toMatchObject({ status: 409, error: 'Batas penukaran tahun 2026 sudah tercapai.' })
    await inMain(assertPointRewardInvariants)
  })

  it('deduplicates repeated requests with the same idempotencyKey and enforces rate limit & stale seen', async () => {
    const now = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(now)
    await s.givePoints(s.budiId, '2026-06-01', 100, now)
    const rId = await s.makeReward({ name: 'Mug', points: 10, stock: 5 })

    // Duplicate retry with same idempotencyKey takes points and stock only once.
    const d1 = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 100, idempotencyKey: 'retry-1' }, 'c1', 'https://toko.example', now))
    const d2 = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 100, idempotencyKey: 'retry-1' }, 'c1', 'https://toko.example', now))
    expect(d1).toMatchObject({ ok: true })
    expect(d2).toEqual(d1)
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, now)?.totals.usable)).toBe(90)
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', rId).one().stock)).toBe(4)

    // Stale seen refused.
    const stale = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 100 }, 'c1', 'https://toko.example', now))
    expect(stale).toMatchObject({ status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' })

    // Rate limit: 10 attempts per customer in 15 minutes (we already used 1 non-duplicate; next 9 ok, 11th -> 429).
    let last: unknown
    for (let i = 0; i < 12; i++) {
      const bal = await inMain((sql) => customerPoints(sql, s.budi.code, 1, now)!.totals.usable)
      last = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: bal }, 'c1', 'https://toko.example', now))
      if (last && typeof last === 'object' && 'status' in last && last.status === 429) break
    }
    expect(last).toMatchObject({ status: 429 })
  })
})

describe('TC-40 windows, inclusive edges, yearly max, and non-expiring mode', () => {
  it('enforces windows of 1 and 2 with 2 per year (mid+end or twice end), counts requests (not qty), and checks inclusive edges', async () => {
    const t0 = jakarta(2026, 6, 1, 10, 0)
    const s = await setupRewardStore(t0)
    const p2026 = await s.givePoints(s.budiId, '2026-06-01', 100, t0)
    await s.givePoints(s.sitiId, '2026-06-01', 100, t0)
    const rId = await s.makeReward({ name: 'Voucher', points: 10, stock: null })

    await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 2 })
      expect(saveRewardWindow(sql, { periodId: p2026, year: 2026, name: 'Tengah', firstDay: '2026-06-10', lastDay: '2026-06-20', maxPerCustomer: 1 }, null, t0)).toMatchObject({ id: expect.any(Number) })
      // Overlapping refused.
      expect(saveRewardWindow(sql, { periodId: p2026, year: 2026, name: 'Overlap', firstDay: '2026-06-20', lastDay: '2026-06-25', maxPerCustomer: 1 }, null, t0)).toHaveProperty('errors')
      // Past usable_until refused.
      expect(saveRewardWindow(sql, { periodId: p2026, year: 2026, name: 'Too Late', firstDay: '2027-01-20', lastDay: '2027-02-01', maxPerCustomer: 2 }, null, t0)).toHaveProperty('errors')
      // Window 2 falls in January 2027 (still belongs to period 2026!).
      expect(saveRewardWindow(sql, { periodId: p2026, year: 2026, name: 'Akhir', firstDay: '2027-01-10', lastDay: '2027-01-31', maxPerCustomer: 2 }, null, t0)).toMatchObject({ id: expect.any(Number) })
    })

    // P5: p2026 already has entries, so changing until to 01-20 is only refused when empty 2027 has a window past it.
    const nextYearWin = await inMain((sql) => saveRewardWindow(sql, { periodId: null, year: 2027, name: 'Akhir 2027', firstDay: '2028-01-10', lastDay: '2028-01-31', maxPerCustomer: 1 }, null, t0)) as { id: number }
    const badUntil = await inMain((sql, storage) => savePointSettings(storage, 1, { ...pointSettings(sql, t0), until: '01-20' }, t0))
    expect(badUntil).toHaveProperty('errors')
    await inMain((sql) => { deleteRewardWindow(sql, nextYearWin.id) })
    expect(await inMain((sql, storage) => savePointSettings(storage, 1, { ...pointSettings(sql, t0), until: '01-20' }, t0))).toEqual({ ok: true })
    expect(await inMain((sql, storage) => savePointSettings(storage, 1, { ...pointSettings(sql, t0), until: '01-31' }, t0))).toEqual({ ok: true })

    // Edge: 1 minute before first_day 00:00 WIB -> refused; first_day 00:00 WIB -> accepted (qty=2 counts as 1 request).
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 2, seen: 100 }, 'b', 'https://toko.example', jakarta(2026, 6, 9, 23, 59)))).toMatchObject({ status: 409 })
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 2, seen: 100 }, 'b', 'https://toko.example', jakarta(2026, 6, 10, 0, 0)))).toMatchObject({ ok: true })
    // Second in Tengah window (max 1) refused.
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 80 }, 'b', 'https://toko.example', jakarta(2026, 6, 20, 23, 59)))).toMatchObject({ status: 409, error: 'Kamu sudah menukar 1 kali di jadwal ini.' })
    // 1 minute after last_day -> refused.
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 80 }, 'b', 'https://toko.example', jakarta(2026, 6, 21, 0, 0)))).toMatchObject({ status: 409 })

    // Akhir window (Jan 2027, still period 2026): Budi gets 2nd; 3rd hits yearly max = 2!
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 80 }, 'b', 'https://toko.example', jakarta(2027, 1, 31, 23, 59)))).toMatchObject({ ok: true })
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 70 }, 'b', 'https://toko.example', jakarta(2027, 1, 31, 23, 59)))).toMatchObject({ status: 409, error: 'Batas penukaran tahun 2026 sudah tercapai.' })

    // Siti skips Tengah and redeems twice in Akhir -> allowed; 3rd refused!
    expect(await inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rId, qty: 1, seen: 100 }, 's', 'https://toko.example', jakarta(2027, 1, 10, 0, 0)))).toMatchObject({ ok: true })
    expect(await inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rId, qty: 1, seen: 90 }, 's', 'https://toko.example', jakarta(2027, 1, 15, 0, 0)))).toMatchObject({ ok: true })
    expect(await inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, { rewardId: rId, qty: 1, seen: 80 }, 's', 'https://toko.example', jakarta(2027, 1, 20, 0, 0)))).toMatchObject({ status: 409, error: 'Batas penukaran tahun 2026 sudah tercapai.' })

    // Window with requests cannot be deleted.
    const winId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_reward_windows LIMIT 1').one().id)
    expect(await inMain((sql) => deleteRewardWindow(sql, winId))).toMatchObject({ status: 409 })
  })

  it('creates the running year period for a window when none exists', async () => {
    const t0 = jakarta(2026, 5, 1, 10, 0)
    const s = await setupRewardStore(t0, true)
    const res = await inMain((sql) => saveRewardWindow(sql, { periodId: null, year: 2026, name: 'Awal', firstDay: '2026-05-01', lastDay: '2026-05-31', maxPerCustomer: 1 }, null, t0))
    expect(res).toMatchObject({ id: expect.any(Number) })
    expect(await inMain(periodsOf)).toHaveLength(1)
    await inMain(assertPointRewardInvariants)
  })

  it('handles non-expiring yearly max by calendar year', async () => {
    const t0 = jakarta(2026, 5, 1, 10, 0)
    const s2 = await setupRewardStore(t0, false)
    await s2.givePoints(s2.budiId, '2026-05-01', 100, t0)
    const rId = await s2.makeReward({ name: 'Mug', points: 10, stock: null })
    await inMain((sql) => { saveRewardSchedule(sql, { mode: 'always', yearMax: 1 }) })
    expect(await inMain((sql, storage) => redeemReward(storage, s2.budiSession.hash, { rewardId: rId, qty: 1, seen: 100 }, 'b', 'https://toko.example', jakarta(2026, 12, 31, 23, 59)))).toMatchObject({ ok: true })
    expect(await inMain((sql, storage) => redeemReward(storage, s2.budiSession.hash, { rewardId: rId, qty: 1, seen: 90 }, 'b', 'https://toko.example', jakarta(2026, 12, 31, 23, 59)))).toMatchObject({ status: 409 })
    expect(await inMain((sql, storage) => redeemReward(storage, s2.budiSession.hash, { rewardId: rId, qty: 1, seen: 90 }, 'b', 'https://toko.example', jakarta(2027, 1, 1, 0, 1)))).toMatchObject({ ok: true })
  })
})

describe('TC-41 states, returns, closing splits, and negative balances', () => {
  it('handles full state machine, concurrent staff actions, and returns points/stock once', async () => {
    const t0 = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(t0)
    await s.givePoints(s.budiId, '2026-06-01', 50, t0)
    const rId = await s.makeReward({ name: 'Topi', points: 10, stock: 2 })

    // waiting -> approved -> done
    const rd1 = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 50 }, 'b', 'https://toko.example', t0)) as { ok: true; code: string }
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd1.code, { action: 'approve' }, 'https://toko.example', t0))).toMatchObject({ ok: true, status: 'approved' })
    // Customer cannot cancel after approved.
    expect(await inMain((sql, storage) => cancelRedemption(storage, s.budiSession.hash, rd1.code, t0))).toMatchObject({ status: 409 })
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd1.code, { action: 'done', note: 'Resi JNE123' }, 'https://toko.example', t0))).toMatchObject({ ok: true, status: 'done' })
    // Cannot reject after done.
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd1.code, { action: 'reject', reason: 'Terlambat' }, 'https://toko.example', t0))).toMatchObject({ status: 409 })

    // approved -> rejected (provisional (2)) gives points and stock back once.
    const rd2 = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 40 }, 'b', 'https://toko.example', t0)) as { ok: true; code: string }
    await inMain((sql, storage) => actRedemption(storage, 1, rd2.code, { action: 'approve' }, 'https://toko.example', t0))
    const [rj1, rj2] = await Promise.all([
      inMain((sql, storage) => actRedemption(storage, 1, rd2.code, { action: 'reject', reason: 'Stok rusak' }, 'https://toko.example', t0)),
      inMain((sql, storage) => actRedemption(storage, 1, rd2.code, { action: 'reject', reason: 'Dobel klik' }, 'https://toko.example', t0)),
    ])
    expect([rj1, rj2].filter((r) => r && 'ok' in r)).toHaveLength(1)
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, t0)?.totals.usable)).toBe(40)
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', rId).one().stock)).toBe(1)

    await inMain(assertPointRewardInvariants)
  })

  it('handles two-period split in January, closed-period reject->running vs cancel->void (also with late alarm), and negative debt (-10 + +50 = 40)', async () => {
    const jan = jakarta(2027, 1, 20, 10, 0)
    const s = await setupRewardStore(jan)
    const p2026 = await s.givePoints(s.budiId, '2026-06-01', 10, jakarta(2026, 6, 1))
    const p2027 = await s.givePoints(s.budiId, '2027-01-10', 20, jan)
    const rId = await s.makeReward({ name: 'Paket', points: 15, stock: 5 })

    // Spend 15: takes 10 from 2026 first, 5 from 2027.
    const rd1 = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 30 }, 'b', 'https://toko.example', jan)) as { ok: true; code: string }
    const splits = await inMain((sql) => sql.exec<{ period_id: number; points: number }>('SELECT rp.period_id, rp.points FROM shopkit_redemption_points rp JOIN shopkit_redemptions r ON r.id = rp.redemption_id WHERE r.code = ? ORDER BY rp.period_id', rd1.code).toArray())
    expect(splits).toEqual([{ period_id: p2026, points: 10 }, { period_id: p2027, points: 5 }])

    // Now it is 2027-02-05 (alarm LATE: p2026.closed_at is still NULL!).
    // Staff REJECTS rd1 -> 10 (from closed 2026) + 5 (from open 2027) BOTH go to running period 2027!
    const feb = jakarta(2027, 2, 5, 10, 0)
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd1.code, { action: 'reject', reason: 'Ditolak setelah tutup' }, 'https://toko.example', feb))).toMatchObject({ ok: true, status: 'rejected' })
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, feb)?.totals.usable)).toBe(30)
    await inMain(assertPointRewardInvariants)
  })

  it('voids closed period share on customer cancel after closing while returning open period share', async () => {
    const jan = jakarta(2027, 1, 20, 10, 0)
    const feb = jakarta(2027, 2, 5, 10, 0)
    const s2 = await setupRewardStore(jan)
    const q2026 = await s2.givePoints(s2.budiId, '2026-06-01', 10, jakarta(2026, 6, 1))
    await s2.givePoints(s2.budiId, '2027-01-10', 20, jan)
    const rId2 = await s2.makeReward({ name: 'Paket', points: 15, stock: 5 })
    const rd2 = await inMain((sql, storage) => redeemReward(storage, s2.budiSession.hash, { rewardId: rId2, qty: 1, seen: 30 }, 'b', 'https://toko.example', jan)) as { ok: true; code: string }
    expect(await inMain((sql, storage) => cancelRedemption(storage, s2.budiSession.hash, rd2.code, feb))).toMatchObject({ ok: true, status: 'cancelled', voidedPoints: 10 })
    expect(await inMain((sql) => customerPoints(sql, s2.budi.code, 1, feb)?.totals.usable)).toBe(20) // 10 from 2026 voided; 5 returned to 2027 -> 15+5=20!
    // Must not post a redeem_return row into the closed 2026 period.
    expect(await inMain((sql) => sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_point_entries WHERE period_id = ? AND kind = 'redeem_return'", q2026).one().n)).toBe(0)
    await inMain(assertPointRewardInvariants)
  })

  it('caps usable and spending at net balance when older usable period is negative (-10 + +50 = 40)', async () => {
    const jan = jakarta(2027, 1, 20, 10, 0)
    const s3 = await setupRewardStore(jan)
    await s3.givePoints(s3.budiId, '2026-06-01', -10, jakarta(2026, 6, 1))
    await s3.givePoints(s3.budiId, '2027-01-10', 50, jan)
    const view = await inMain((sql) => customerPoints(sql, s3.budi.code, 1, jan))
    expect(view?.totals.usable).toBe(40)
    const r41 = await s3.makeReward({ name: 'Mahal', points: 41, stock: 2 })
    const r40 = await s3.makeReward({ name: 'Pas', points: 40, stock: 2 })
    expect(await inMain((sql, storage) => redeemReward(storage, s3.budiSession.hash, { rewardId: r41, qty: 1, seen: 40 }, 'b', 'https://toko.example', jan))).toMatchObject({ status: 409, error: 'Poinmu belum cukup untuk hadiah ini.' })
    expect(await inMain((sql, storage) => redeemReward(storage, s3.budiSession.hash, { rewardId: r40, qty: 1, seen: 40 }, 'b', 'https://toko.example', jan))).toMatchObject({ ok: true })
    await inMain(assertPointRewardInvariants)
  })
})

describe('points off, privacy, deletion, and emails', () => {
  it('blocks new requests and customer cancels while off, lets staff answer, and protects reward/window history', async () => {
    const t0 = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(t0)
    await s.givePoints(s.budiId, '2026-06-01', 30, t0)
    const rId = await s.makeReward({ name: 'Kaos', points: 10, stock: 3 })
    const rd = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 30 }, 'b', 'https://toko.example', t0)) as { ok: true; code: string }

    // Reward with request cannot be deleted; price change leaves snapshot intact.
    expect(await inMain((sql) => deleteReward(sql, rId))).toMatchObject({ status: 409 })
    await inMain((sql) => saveReward(sql, { name: 'Kaos Baru', points: 25, description: '', image: null, stock: 2, visible: false, position: 0, requires: 'none' }, rId, t0))
    expect((await inMain((sql) => getRedemption(sql, rd.code, true)))?.pointsEach).toBe(10)

    // Switch points OFF.
    await s.enableAt(t0, { enabled: false })
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 20 }, 'b', 'https://toko.example', t0))).toMatchObject({ status: 409 })
    expect(await inMain((sql, storage) => cancelRedemption(storage, s.budiSession.hash, rd.code, t0))).toMatchObject({ status: 409 })
    // Staff can still reject waiting request and return points/stock.
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd.code, { action: 'reject', reason: 'Program off' }, 'https://toko.example', t0))).toMatchObject({ ok: true, status: 'rejected' })
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, t0)?.totals.usable)).toBe(30)
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', rId).one().stock)).toBe(3)
  })

  it('refuses staff Login Sebagai Pelanggan, hides bank/address from logs/emails/view, and scrubs on customer deletion', async () => {
    const t0 = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(t0)
    await inMain(enableMail)
    await s.givePoints(s.budiId, '2026-06-01', 30, t0)
    const rBank = await s.makeReward({ name: 'Uang Tunai', points: 10, stock: 5, requires: 'bank' })
    expect(maskBankNumber('1234567890')).toBe('••••7890')
    expect(maskBankNumber('1234')).toBe('••••')

    // Staff impersonation refused.
    expect(await inMain((sql, storage) => redeemReward(storage, s.staffAsBudi.hash, {
      rewardId: rBank, qty: 1, seen: 30, bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi',
    }, 'b', 'https://toko.example', t0))).toMatchObject({ status: 403, error: 'Masuk dengan akun pelanggan sendiri untuk melakukan ini.' })

    // Missing bank fields refused.
    expect(await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, {
      rewardId: rBank, qty: 1, seen: 30, bankName: 'BCA', bankNumber: '', bankOwner: 'Budi',
    }, 'b', 'https://toko.example', t0))).toMatchObject({ errors: { bank: 'Isi bank, nomor rekening, dan nama pemiliknya.' } })

    const rd = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, {
      rewardId: rBank, qty: 1, seen: 30, bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi',
    }, 'b', 'https://toko.example', t0)) as { ok: true; code: string }

    // Foreign customer gets null (404).
    expect(await inMain((sql, storage) => cancelRedemption(storage, s.sitiSession.hash, rd.code, t0))).toBeNull()

    // Foreign address id gets null (404).
    const rAddr = await s.makeReward({ name: 'Kaos', points: 10, stock: 5, requires: 'address' })
    const budiAddrId = await inMain((sql) => sql.exec<{ id: number }>(
      "INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, 0, 'Budi', '08123', '35.78.01', 'Jl. Rahasia 99', '60222') RETURNING id",
      s.budiId,
    ).one().id)
    expect(await inMain((sql, storage) => redeemReward(storage, s.sitiSession.hash, {
      rewardId: rAddr, qty: 1, seen: 0, addressId: budiAddrId,
    }, 's', 'https://toko.example', t0))).toBeNull()

    // Masked for point.view, full for point.redeem.
    const masked = await inMain((sql) => getRedemption(sql, rd.code, false))
    const full = await inMain((sql) => getRedemption(sql, rd.code, true))
    expect(masked?.bankNumber).toBe('••••7890')
    expect(full?.bankNumber).toBe('1234567890')
    expect((await inMain((sql) => listRedemptions(sql, { full: false }))).items[0]?.bankNumber).toBe('••••7890')

    // Bank number never appears in emails or events.
    await inMain((sql, storage) => actRedemption(storage, 1, rd.code, { action: 'approve' }, 'https://toko.example', t0))
    const mailDump = JSON.stringify(await inMain(outboxOf))
    const evDump = JSON.stringify(await inMain((sql) => [
      sql.exec('SELECT * FROM shopkit_customer_events').toArray(),
      sql.exec('SELECT * FROM shopkit_order_events').toArray(),
    ]))
    expect(mailDump).not.toContain('1234567890')
    expect(evDump).not.toContain('1234567890')

    // Cannot delete customer while waiting/approved.
    expect(await inMain((sql) => deleteCustomer(sql, s.budi.code))).toMatchObject({ status: 409 })

    // Complete -> bank still kept until customer deletion.
    await inMain((sql, storage) => actRedemption(storage, 1, rd.code, { action: 'done', note: 'Transfer ok' }, 'https://toko.example', t0))
    expect((await inMain((sql) => getRedemption(sql, rd.code, true)))?.bankNumber).toBe('1234567890')

    // Delete customer -> scrubs bank number and sets customer_id = NULL.
    expect(await inMain((sql) => deleteCustomer(sql, s.budi.code))).toEqual({ ok: true })
    const scrubbed = await inMain((sql) => sql.exec<{ customer_id: number | null; bank_name: string | null; bank_number: string | null; bank_owner: string | null; address_json: string | null }>('SELECT customer_id, bank_name, bank_number, bank_owner, address_json FROM shopkit_redemptions WHERE code = ?', rd.code).one())
    expect(scrubbed).toEqual({ customer_id: null, bank_name: null, bank_number: null, bank_owner: null, address_json: null })
  })

  it('sends Poin Akan Hangus once per customer and period (50 per step), skips 0/closed/off, and never loops', async () => {
    const jan10 = jakarta(2027, 1, 10, 8, 0)
    const s = await setupRewardStore(jan10)
    await inMain(enableMail)
    await inMain((sql) => { sql.exec("DELETE FROM shopkit_settle_jobs") })
    const p2026 = await s.givePoints(s.budiId, '2026-06-01', 10, jakarta(2026, 6, 1))
    // Seed 54 more customers with points in 2026 (= 55 total with > 0) + 1 with 0 points.
    await inMain((sql) => {
      for (let i = 1; i <= 54; i++) {
        const cid = sql.exec<{ id: number }>(
          `INSERT INTO shopkit_customers (code, first_name, email, newsletter, type, created_at, updated_at) VALUES (?, ?, ?, 0, 'login', ?, ?) RETURNING id`,
          `C-EXP${String(i).padStart(2, '0')}`, `User${i}`, `u${i}@example.com`, jan10, jan10,
        ).one().id
        post(sql, 'shopkit_point_entries', { customerId: cid, periodId: p2026, delta: 5, kind: 'staff', reason: 'Seed', actorId: 1, at: jan10 })
      }
      const zeroCid = sql.exec<{ id: number }>(
        `INSERT INTO shopkit_customers (code, first_name, email, newsletter, type, created_at, updated_at) VALUES ('C-ZERO', 'Zero', 'zero@example.com', 0, 'login', ?, ?) RETURNING id`,
        jan10, jan10,
      ).one().id
      post(sql, 'shopkit_point_entries', { customerId: zeroCid, periodId: p2026, delta: 5, kind: 'staff', reason: 'Seed', actorId: 1, at: jan10 })
      post(sql, 'shopkit_point_entries', { customerId: zeroCid, periodId: p2026, delta: -5, kind: 'staff', reason: 'Zero out', actorId: 1, at: jan10 })
    })

    // Step 1: sends 50.
    const sent1 = await inMain((sql) => sendPointsExpiringNotices(sql, jan10))
    expect(sent1).toBe(50)
    // Step 2: sends remaining 5 (total 55; zero@example.com skipped).
    const sent2 = await inMain((sql) => sendPointsExpiringNotices(sql, jan10))
    expect(sent2).toBe(5)
    // Step 3: sends 0 and pointsDue schedules tomorrow (NOT "now").
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jan10))).toBe(0)
    const due = await inMain((sql) => pointsDue(sql, jan10))
    expect(due).toBe(jakarta(2027, 1, 11, 0, 0))

    // Customer who gets FIRST points inside the 30-day window (after today's pass finished) gets one notice the NEXT day.
    const lateCid = await inMain((sql) => sql.exec<{ id: number }>(
      `INSERT INTO shopkit_customers (code, first_name, email, newsletter, type, created_at, updated_at) VALUES ('C-LATE', 'Late', 'late@example.com', 0, 'login', ?, ?) RETURNING id`,
      jan10, jan10,
    ).one().id)
    await inMain((sql) => { post(sql, 'shopkit_point_entries', { customerId: lateCid, periodId: p2026, delta: 3, kind: 'staff', reason: 'Late', actorId: 1, at: jan10 }) })
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jan10))).toBe(0)
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jakarta(2027, 1, 11, 0, 1)))).toBe(1)

    // Template off -> sends 0, writes no fake notice rows, pointsDue does NOT loop.
    const jan12 = jakarta(2027, 1, 12, 8, 0)
    await inMain((sql) => {
      saveEmailTemplate(sql, 'points_expiring', { subject: 'S', body: 'B', enabled: false })
      const cid = sql.exec<{ id: number }>(
        `INSERT INTO shopkit_customers (code, first_name, email, newsletter, type, created_at, updated_at) VALUES ('C-OFF', 'Off', 'off@example.com', 0, 'login', ?, ?) RETURNING id`,
        jan12, jan12,
      ).one().id
      post(sql, 'shopkit_point_entries', { customerId: cid, periodId: p2026, delta: 5, kind: 'staff', reason: 'Off', actorId: 1, at: jan12 })
    })
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jan12))).toBe(0)
    const dueOff = await inMain((sql) => pointsDue(sql, jan12))
    expect(dueOff === null || dueOff > jan12 + 86_400_000).toBe(true)

    // Past closing day (2027-02-05) -> never sends even when template is back on.
    await inMain((sql) => { saveEmailTemplate(sql, 'points_expiring', { subject: 'S', body: 'B', enabled: true }) })
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jakarta(2027, 2, 5, 8, 0)))).toBe(0)
  })

  it('keeps waiting request valid after refund pushes points negative and offsets negative balance on reject', async () => {
    const t0 = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(t0)
    const pRes = await s.send('products', 'POST', productInput(10, {
      name: 'Buku 100k', priceRules: [{ opts: [], minQty: 1, price: 100_000, compareAt: null, cost: null }],
    }))
    expect(pRes.status, await pRes.clone().text()).toBe(201)
    const p100 = await pRes.json<{ code: string }>()
    const courier = (await (await s.send('couriers')).json<{ id: number }[]>())[0]!
    const oRes = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.115.1', cookie: s.budi.cookie,
      body: { ...BUYER, lines: [{ code: p100.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000 },
    })
    expect(oRes.status, await oRes.clone().text()).toBe(201)
    const o = await oRes.json<{ number: string }>()
    await s.send(`orders/${o.number}/payment`, 'POST', { action: 'paid' })
    const oId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', o.number).one().id)
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', t0, oId)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', oId)
      sql.exec('DELETE FROM shopkit_point_entries')
      sql.exec('DELETE FROM shopkit_point_periods')
      settleOrder(sql, oId, t0)
    })
    // Order gave 2 points. Redeem 2 points -> balance 0, request waiting.
    const rId = await s.makeReward({ name: 'Stiker', points: 2, stock: 3 })
    const rd = await inMain((sql, storage) => redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 2 }, 'b', 'https://toko.example', t0)) as { ok: true; code: string }
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, t0)?.totals.balance)).toBe(0)

    // Full refund pushes balance to -2; waiting request stays waiting!
    await inMain((sql) => {
      sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 110000 WHERE id = ?", oId)
      settleOrder(sql, oId, t0)
    })
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, t0)?.totals)).toMatchObject({ balance: -2, usable: 0 })
    expect((await inMain((sql) => getRedemption(sql, rd.code, true)))?.status).toBe('waiting')

    // Rejecting waiting request returns +2, offsetting -2 -> 0!
    expect(await inMain((sql, storage) => actRedemption(storage, 1, rd.code, { action: 'reject', reason: 'Pesanan direfund' }, 'https://toko.example', t0))).toMatchObject({ ok: true, status: 'rejected' })
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, t0)?.totals)).toMatchObject({ balance: 0, usable: 0 })
    await inMain(assertPointRewardInvariants)
  })

  it('keeps storefront/discovery caches on reward writes and measures redeemReward row cost', async () => {
    const t0 = jakarta(2026, 6, 15, 10, 0)
    const s = await setupRewardStore(t0)
    await inMain((sql) => {
      storefrontCacheOf(sql).footerPages = []
      discoveryCacheOf(sql).sitemap = { at: t0, entries: [] }
      for (const m of ['shopkitSaveReward', 'shopkitDeleteReward', 'shopkitSaveRewardSchedule', 'shopkitSaveRewardWindow', 'shopkitDeleteRewardWindow', 'shopkitRedeemReward', 'shopkitCancelRedemption', 'shopkitActRedemption']) {
        invalidateAfter(sql, m)
      }
      expect(storefrontCacheOf(sql).footerPages).toEqual([])
      expect(discoveryCacheOf(sql).sitemap).toBeDefined()
    })

    await s.givePoints(s.budiId, '2026-06-01', 20, t0)
    const rId = await s.makeReward({ name: 'Voucher', points: 10, stock: 5 })
    const stats = await inMain((sql, storage) => {
      let read = 0
      let written = 0
      const wrapped = {
        exec: (...args: Parameters<SqlStorage['exec']>) => {
          const cur = sql.exec(...args)
          const rows = cur.toArray()
          read += cur.rowsRead
          written += cur.rowsWritten
          return { toArray: () => rows, one: () => rows[0]!, rowsRead: cur.rowsRead, rowsWritten: cur.rowsWritten }
        },
      } as unknown as SqlStorage
      const res = redeemReward({ sql: wrapped, transactionSync: storage.transactionSync.bind(storage) }, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 20 }, 'b', 'https://toko.example', t0)
      expect(res).toMatchObject({ ok: true })
      return { read, written }
    })
    console.info(`REDEEM_ROW_COST ${JSON.stringify(stats)}`)
    expect(stats.written).toBeGreaterThan(0)
  })
})

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FUZZ_SEEDS = [202612311, 202612312, 202612313, 202612314, 202612315, 202612316] as const

describe('randomized points + rewards invariants across two year ends', () => {
  for (const seed of FUZZ_SEEDS) {
    it(`seed=${seed}: holds running sums, stock, live points, limits, and order points == floor(net/rate)`, async () => {
      const rng = mulberry32(seed)
      const pick = <T,>(items: readonly T[]) => items[Math.floor(rng() * items.length)]!

      let clock = jakarta(2026, 11, 15, 10, 0)
      const s = await setupRewardStore(clock, true)
      const rA = await s.makeReward({ name: 'R-A', points: 2, stock: 5 })
      const rB = await s.makeReward({ name: 'R-B', points: 3, stock: 4 })
      const startStock = new Map<number, number | null>([[rA, 5], [rB, 4]])
      const customers = [
        { id: s.budiId, code: s.budi.code, hash: s.budiSession.hash },
        { id: s.sitiId, code: s.siti.code, hash: s.sitiSession.hash },
      ]
      const redemptions: string[] = []
      const orderIds: number[] = []
      await inMain((sql) => { saveRewardSchedule(sql, { mode: 'always', yearMax: 4 }) })

      const checkAll = async (step: number, label: string) => {
        await inMain((sql) => {
          assertPointRewardInvariants(sql)
          // Stock invariant: stock == startStock - sum(stock_taken of requests NOT rejected/cancelled) (catches P2).
          for (const [rid, start] of startStock.entries()) {
            const stock = sql.exec<{ stock: number | null }>('SELECT stock FROM shopkit_rewards WHERE id = ?', rid).one().stock
            if (stock === null || start === null) continue
            const used = sql.exec<{ n: number }>(
              "SELECT coalesce(sum(stock_taken), 0) AS n FROM shopkit_redemptions WHERE reward_id = ? AND status NOT IN ('rejected', 'cancelled')",
              rid,
            ).one().n
            expect(stock, `step ${step} (${label}): reward ${rid} stock`).toBe(start - used)
          }
          // Yearly cap invariant.
          const yearMax = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'shopkit.rewardYearMax'").toArray()[0]?.value
          const cap = yearMax ? Number(yearMax) : 0
          if (cap > 0) {
            const violations = sql.exec<{ customer_id: number; limit_year: string; n: number }>(
              "SELECT customer_id, limit_year, count(*) AS n FROM shopkit_redemptions WHERE customer_id IS NOT NULL AND status NOT IN ('rejected', 'cancelled') GROUP BY customer_id, limit_year HAVING count(*) > ?",
              cap,
            ).toArray()
            expect(violations, `step ${step} (${label}): yearMax exceeded`).toEqual([])
          }
          // Window cap invariant.
          const winViolations = sql.exec<{ id: number; n: number }>(
            `SELECT w.id, count(*) AS n FROM shopkit_redemptions r
             JOIN shopkit_reward_windows w ON w.id = r.window_id
             WHERE w.max_per_customer IS NOT NULL AND r.customer_id IS NOT NULL AND r.status NOT IN ('rejected', 'cancelled')
             GROUP BY r.customer_id, w.id HAVING count(*) > w.max_per_customer`,
          ).toArray()
          expect(winViolations, `step ${step} (${label}): window max exceeded`).toEqual([])
          // Order points invariant on open periods.
          const today = dayOf(clock)
          const pendingJobs = sql.exec('SELECT 1 FROM shopkit_settle_jobs LIMIT 1').toArray().length
          if (pendingJobs === 0) {
            for (const p of periodsOf(sql)) {
              if (p.closed_at !== null || (p.usable_until !== null && today > p.usable_until)) continue
              for (const c of customers) {
                const readyNet = sql.exec<{ n: number }>(
                  'SELECT coalesce(sum(net), 0) AS n FROM shopkit_turnover WHERE customer_id = ? AND period_id = ? AND earns = 1 AND ready = 1',
                  c.id, p.id,
                ).one().n
                const orderPts = sql.exec<{ n: number }>(
                  "SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries WHERE customer_id = ? AND period_id = ? AND kind = 'order'",
                  c.id, p.id,
                ).one().n
                expect(orderPts, `step ${step} (${label}): c=${c.id} p=${p.id} orderPts`).toBe(Math.floor(readyNet / p.rupiah_per_point))
              }
            }
          }
        })
      }

      const targetClock = jakarta(2028, 2, 1)
      const ops = ['order', 'refund', 'redeem', 'approve', 'reject', 'cancel', 'done', 'stock', 'toggle', 'window', 'advance', 'advance', 'alarm'] as const
      for (let step = 1; step <= 140 || clock <= targetClock; step++) {
        if (step > 400) break
        const op = pick(ops)
        switch (op) {
          case 'order': {
            const who = pick(customers)
            const net = pick([50_000, 100_000, 150_000])
            await inMain((sql) => {
              const id = sql.exec<{ id: number }>(
                `INSERT INTO shopkit_orders (
                   number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
                   courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code,
                   subtotal, discount, total, payment_status, shipping_status, stock_status, staff_note, paid_at, created_at, updated_at
                 ) VALUES (?, ?, ?, 'store', 'fuzz@example.com', 'Fuzz', '08123', '35.78.01', 'Surabaya', 'Jl. A', '60222',
                   NULL, 1, 'Ambil', '', 0, 100, 'transfer', 0, ?, 0, ?, 'paid', 'none', 'reduced', '', ?, ?, ?) RETURNING id`,
                `FZ-${step}`, `sec-${step}`, who.id, net, net, clock, clock, clock,
              ).one().id
              settleOrder(sql, id, clock)
              orderIds.push(id)
            })
            break
          }
          case 'refund': {
            if (!orderIds.length) break
            const id = pick(orderIds)
            await inMain((sql) => {
              const o = sql.exec<{ total: number; payment_status: string }>('SELECT total, payment_status FROM shopkit_orders WHERE id = ?', id).one()
              if (o.payment_status === 'paid') {
                sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = ? WHERE id = ?", o.total, id)
                settleOrder(sql, id, clock)
              }
            })
            break
          }
          case 'redeem': {
            const who = pick(customers)
            const rid = pick([rA, rB])
            const res = await inMain((sql, storage) => {
              const seen = customerPoints(sql, who.code, 1, clock)?.totals.usable ?? 0
              return redeemReward(storage, who.hash, { rewardId: rid, qty: pick([1, 2]), seen }, 'fz', 'https://toko.example', clock)
            })
            if (res && 'ok' in res) redemptions.push(res.code)
            break
          }
          case 'approve': {
            if (!redemptions.length) break
            await inMain((sql, storage) => actRedemption(storage, 1, pick(redemptions), { action: 'approve' }, 'https://toko.example', clock))
            break
          }
          case 'reject': {
            if (!redemptions.length) break
            await inMain((sql, storage) => actRedemption(storage, 1, pick(redemptions), { action: 'reject', reason: 'Fuzz reject' }, 'https://toko.example', clock))
            break
          }
          case 'cancel': {
            if (!redemptions.length) break
            const who = pick(customers)
            await inMain((sql, storage) => cancelRedemption(storage, who.hash, pick(redemptions), clock))
            break
          }
          case 'done': {
            if (!redemptions.length) break
            await inMain((sql, storage) => actRedemption(storage, 1, pick(redemptions), { action: 'done', note: 'OK' }, 'https://toko.example', clock))
            break
          }
          case 'stock': {
            const rid = pick([rA, rB])
            await inMain((sql) => {
              const cur = sql.exec<{ stock: number | null; name: string; points: number; description: string; image: string | null; visible: number; position: number; requires: 'none' | 'bank' | 'address' }>('SELECT * FROM shopkit_rewards WHERE id = ?', rid).one()
              const liveTaken = sql.exec<{ n: number }>("SELECT coalesce(sum(stock_taken), 0) AS n FROM shopkit_redemptions WHERE reward_id = ? AND status NOT IN ('rejected', 'cancelled')", rid).one().n
              if (rng() < 0.25 && cur.stock !== null) {
                // Switch limited -> unlimited
                saveReward(sql, { name: cur.name, points: cur.points, description: cur.description, image: cur.image, stock: null, seenStock: cur.stock, visible: !!cur.visible, position: cur.position, requires: cur.requires }, rid, clock)
                startStock.set(rid, null)
              } else if (cur.stock === null) {
                // Switch unlimited -> limited (5)
                saveReward(sql, { name: cur.name, points: cur.points, description: cur.description, image: cur.image, stock: 5, seenStock: null, visible: !!cur.visible, position: cur.position, requires: cur.requires }, rid, clock)
                startStock.set(rid, 5 + liveTaken)
              } else {
                const next = cur.stock + 1
                saveReward(sql, { name: cur.name, points: cur.points, description: cur.description, image: cur.image, stock: next, seenStock: cur.stock, visible: !!cur.visible, position: cur.position, requires: cur.requires }, rid, clock)
                startStock.set(rid, startStock.get(rid)! + 1)
              }
            })
            break
          }
          case 'toggle': {
            const on = rng() > 0.35
            await inMain((sql, storage) => {
              const cur = pointSettings(sql, clock)
              const per = rng() > 0.7 ? pick([25_000, 50_000, 100_000]) : cur.per
              const until = rng() > 0.7 ? pick(['01-15', '01-31', '02-15']) : cur.until
              savePointSettings(storage, 1, { ...cur, enabled: on, per, until, from: on ? yearStartOf(clock) : cur.from }, clock, 'https://toko.example')
            })
            break
          }
          case 'window': {
            const mode = rng() > 0.5 ? 'windows' : 'always'
            await inMain((sql) => {
              saveRewardSchedule(sql, { mode, yearMax: 4 })
              if (mode === 'windows') {
                const y = Number(dayOf(clock).slice(0, 4)) + (rng() > 0.6 ? 1 : 0)
                saveRewardWindow(sql, { periodId: null, year: y, name: `W-${y}`, firstDay: `${y}-01-01`, lastDay: `${y}-12-31`, maxPerCustomer: 3 }, null, clock)
              }
            })
            break
          }
          case 'advance':
            clock += Math.floor(rng() * 45 + 1) * 86_400_000
            break
          case 'alarm':
            await inMain((sql) => { runPointsAlarm(sql, clock) })
            break
        }
        await inMain((sql) => { runPointsAlarm(sql, clock) })
        await checkAll(step, op)
      }
      expect(clock).toBeGreaterThan(targetClock)
    }, 15_000)
  }
})

describe('16c review fixes (P1 to P9)', () => {
  const T = jakarta(2026, 6, 15, 10)
  const base = { name: 'Voucher', points: 10, description: '', image: null, stock: null as number | null, visible: true, position: 0, requires: 'none' as const }

  it('P1: a window for next year does not freeze next year rate; rejects years beyond this/next; handles tidak hangus', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', 5, T)
    expect(await inMain((sql) => saveRewardWindow(sql, { periodId: null, year: 2027, name: 'Akhir 2027', firstDay: '2027-12-01', lastDay: '2027-12-31', maxPerCustomer: 1 }, null, T))).toHaveProperty('id')
    // Future year 2028 refused for a new window.
    expect(await inMain((sql) => saveRewardWindow(sql, { periodId: null, year: 2028, name: 'Terlalu jauh', firstDay: '2028-06-01', lastDay: '2028-06-30', maxPerCustomer: 1 }, null, T))).toHaveProperty('errors')
    await s.enableAt(T, { per: 100_000 })
    expect(await inMain((sql) => findOrCreatePeriod(sql, '2027-02-01').rupiah_per_point)).toBe(100_000)
    // Switching to tidak hangus while 2026 has entries makes 2027 the single open-ended period with no overlap.
    await s.enableAt(T, { yearly: false, per: 75_000 })
    expect(await inMain((sql) => findOrCreatePeriod(sql, '2027-02-01'))).toMatchObject({ last_day: null, usable_until: null, rupiah_per_point: 75_000 })
    await inMain(assertPointRewardInvariants)
  })

  it('P2: stock is given back only when it was taken', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', 50, T)
    const id = await inMain((sql) => (saveReward(sql, base, null, T) as { id: number }).id)
    const r = await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: id, qty: 3, seen: 50 }, 'k', '', T)) as { code: string }
    await inMain((sql) => saveReward(sql, { ...base, stock: 5, seenStock: null }, id, T))
    await inMain((_q, st) => actRedemption(st, 1, r.code, { action: 'reject', reason: 'Tidak jadi' }, '', T))
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', id).one().stock)).toBe(5)
  })

  it('P3: an old form does not overwrite stock that was taken meanwhile', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', 50, T)
    const id = await inMain((sql) => (saveReward(sql, { ...base, stock: 5 }, null, T) as { id: number }).id)
    await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: id, qty: 3, seen: 50 }, 'k', '', T))
    const saved = await inMain((sql) => saveReward(sql, { ...base, stock: 5, seenStock: 5, description: 'Teks baru' }, id, T))
    expect(saved).toMatchObject({ status: 409, error: 'Jumlahnya baru saja berubah. Muat ulang halaman.' })
    expect(await inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_rewards WHERE id = ?', id).one().stock)).toBe(2)
  })

  it('P4: staff signed in as the customer do not see the full bank number or address', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', 50, T)
    const bankId = await inMain((sql) => (saveReward(sql, { ...base, requires: 'bank' }, null, T) as { id: number }).id)
    await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: bankId, qty: 1, seen: 50, bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' }, 'k1', '', T))
    const addrId = await inMain((sql) => sql.exec<{ id: number }>(
      "INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, 0, 'Budi', '08123', '35.78.01', 'Jl. Rahasia 99', '60222') RETURNING id",
      s.budiId,
    ).one().id)
    const shipId = await inMain((sql) => (saveReward(sql, { ...base, name: 'Kaos', requires: 'address' }, null, T) as { id: number }).id)
    await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: shipId, qty: 1, seen: 40, addressId: addrId }, 'k2', '', T))
    const staffView = JSON.stringify(await inMain((sql) => storeRewards(sql, s.staffAsBudi.hash, T)))
    expect(staffView).not.toContain('1234567890')
    expect(staffView).not.toContain('Jl. Rahasia 99')
    // Customer's own session still sees their own full data.
    const ownView = JSON.stringify(await inMain((sql) => storeRewards(sql, s.budiSession.hash, T)))
    expect(ownView).toContain('1234567890')
    expect(ownView).toContain('Jl. Rahasia 99')
  })

  it('P5: Berlaku sampai for the next period is not refused by a window of a period that keeps its own', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', 5, T)
    await inMain((sql) => saveRewardWindow(sql, { periodId: null, name: 'Akhir tahun', firstDay: '2026-12-15', lastDay: '2027-01-31', maxPerCustomer: 1 }, null, T))
    await s.enableAt(T, { until: '01-15' })
  })

  it('P6: late alarm: a minus of the closed year counts before the customer spends', async () => {
    const s = await setupRewardStore(T)
    await s.givePoints(s.budiId, '2026-06-01', -10, T)
    await s.givePoints(s.budiId, '2027-01-02', 50, jakarta(2027, 1, 2, 10))
    const id = await inMain((sql) => (saveReward(sql, { ...base, points: 50 }, null, T) as { id: number }).id)
    const at = jakarta(2027, 2, 1, 0, 5)
    expect(await inMain((sql) => customerPoints(sql, s.budi.code, 1, at)?.totals.usable)).toBe(40)
    const r = await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: id, qty: 1, seen: 50 }, 'k', '', at))
    expect(r).not.toHaveProperty('ok')
  })

  it('P7: odd email never crashes alarm/checkout/redemption and never loops pointsDue', async () => {
    const s = await setupRewardStore(T)
    await inMain((sql) => {
      enableMail(sql)
      sql.exec("DELETE FROM shopkit_settle_jobs")
      sql.exec("UPDATE shopkit_customers SET email = 'budi@ex,ample.com' WHERE id = ?", s.budiId)
    })
    expect(isAddress('budi@ex,ample.com')).toBe(false)
    await s.givePoints(s.budiId, '2026-06-01', 5, T)
    await s.givePoints(s.sitiId, '2026-06-01', 5, T)
    const at = jakarta(2027, 1, 10)
    const r = await inMain((sql) => {
      const sent = sendPointsExpiringNotices(sql, at)
      const next = pointsDue(sql, at)
      return { sent, next, mail: outboxOf(sql).map((m) => m.to_address) }
    })
    expect(r.sent).toBe(1)
    expect(r.mail).toEqual([s.siti.email])
    expect(r.next).not.toBe(at)

    // Redemption by customer with odd email succeeds without throwing.
    const rId = await inMain((sql) => (saveReward(sql, { ...base, points: 2 }, null, T) as { id: number }).id)
    const rd = await inMain((_q, st) => redeemReward(st, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 5 }, 'k', 'https://toko.example', at)) as { ok: true; code: string }
    expect(rd).toMatchObject({ ok: true })
    expect(await inMain((_q, st) => actRedemption(st, 1, rd.code, { action: 'approve' }, 'https://toko.example', at))).toMatchObject({ ok: true })

    // Checkout rejects odd email cleanly before creating an order or queueing mail.
    const prod = await s.send('products', 'POST', productInput(10, {
      name: 'Buku Email', priceRules: [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: null }],
    })).then((res) => res.json<{ code: string }>())
    const courier = (await (await s.send('couriers')).json<{ id: number }[]>())[0]!
    const badCheckout = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.115.99',
      body: { ...BUYER, email: 'budi@ex,ample.com', lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 60_000 },
    })
    expect(badCheckout.status).toBe(422)
    // Abandoned checkout reminder with a pre-existing bad email does not throw inside the alarm.
    await inMain((sql) => {
      sql.exec("INSERT INTO shopkit_abandoned_checkouts (token, email, name, phone, lines, items, subtotal, origin, reminded_at, created_at, updated_at) VALUES ('tok-bad', 'budi@ex,ample.com', 'Budi', '', '[]', '[]', 50000, 'https://toko.example', NULL, 0, 0)")
    })
    const { sendAbandonedReminders } = await import('./abandoned')
    await expect(inMain((sql) => sendAbandonedReminders(sql, at))).resolves.toBeUndefined()
  }, 30_000)

  it('P8: a customer with nothing usable (2026 +10, 2027 -50) gets no Poin Akan Hangus', async () => {
    const s = await setupRewardStore(T)
    await inMain((sql) => { enableMail(sql) })
    await s.givePoints(s.budiId, '2026-06-01', 10, T)
    await s.givePoints(s.budiId, '2027-01-02', -50, jakarta(2027, 1, 2, 10))
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jakarta(2027, 1, 10)))).toBe(0)
  })

  it('P9: a refused window leaves no period behind', async () => {
    const s = await setupRewardStore(T)
    const n = await inMain((sql) => periodsOf(sql).length)
    expect(await inMain((sql) => saveRewardWindow(sql, { periodId: null, year: 2001, name: 'Salah', firstDay: '2001-01-05', lastDay: '2001-01-06', maxPerCustomer: 1 }, null, T))).toHaveProperty('errors')
    expect(await inMain((sql) => periodsOf(sql).length)).toBe(n)
  })
})

describe('16c review fixes (L and C)', () => {
  const T = jakarta(2026, 6, 15, 10)

  it('L: existing customers with loose addresses keep working while new writes stay strict', async () => {
    const s = await setupRewardStore(T)
    const pw = 'Agen-Rahasia-1'
    const odd = 'budi(toko)@example.com'
    const otherOdd = 'lain(toko)@example.com'
    await inMain((sql) => { enableMail(sql) })

    // Login before email change succeeds (200).
    const before = await call('/api/shopkit/account/login', { method: 'POST', ip: '203.0.113.201', body: { email: s.budi.email, password: pw } })
    expect(before.status).toBe(200)

    // Existing customer stored in 0.2.0 with a loose address.
    await inMain((sql) => { sql.exec('UPDATE shopkit_customers SET email = ? WHERE id = ?', odd, s.budiId) })

    // 1. Login with stored loose email succeeds.
    const after = await call('/api/shopkit/account/login', { method: 'POST', ip: '203.0.113.202', body: { email: odd, password: pw } })
    expect(after.status).toBe(before.status)
    const cookie = after.headers.get('set-cookie')?.split(';')[0] ?? ''

    // 2. Forgot password lookup accepts stored loose email without 400 or throwing.
    const forgot = await call('/api/shopkit/account/forgot', { method: 'POST', ip: '203.0.113.203', body: { email: odd } })
    expect(forgot.status).toBe(200)

    // 3. Account edit preserves stored loose email untouched.
    const accEdit = await call('/api/shopkit/account', {
      method: 'PUT', cookie,
      body: { firstName: 'Budi', lastName: 'Baru', phone: '0812 3456 7890', newsletter: false, addresses: [] },
    })
    expect(accEdit.status).toBe(200)
    expect(await inMain((sql) => sql.exec<{ email: string }>('SELECT email FROM shopkit_customers WHERE id = ?', s.budiId).one().email)).toBe(odd)

    // 4. Reseller application works with stored loose email (no crash when queueing mail).
    await inMain((sql) => { sql.exec('UPDATE shopkit_customers SET reseller_group_id = NULL WHERE id = ?', s.budiId) })
    await call('/api/admin/shopkit/reseller-form', {
      method: 'PUT', cookie: s.admin,
      body: { enabled: true, title: 'Daftar Reseller', intro: 'Gabung', questions: [{ id: 'rencana', label: 'Rencana', kind: 'text', options: [], required: true }], defaultGroupId: null },
    })
    const apply = await call('/api/shopkit/reseller-application', {
      method: 'POST', cookie,
      body: { phone: '0812 3456 7890', district: '35.78.01', answers: { rencana: 'Toko online' } },
    })
    expect(apply.status).toBe(201)

    // 5. Staff customer edit: unchanged loose email allowed; changed to another loose email refused; new customer refused.
    const custBase = {
      firstName: 'Budi', lastName: 'Staff', phone: '0812 3456 7890', newsletter: false, type: 'login',
      tags: ['vip'], notes: 'Catatan', addresses: [], resellerGroupId: null,
    }
    expect((await call(`/api/admin/shopkit/customers/${s.budi.code}`, { method: 'PUT', cookie: s.admin, body: { ...custBase, email: odd } })).status).toBe(200)
    expect((await call(`/api/admin/shopkit/customers/${s.budi.code}`, { method: 'PUT', cookie: s.admin, body: { ...custBase, email: otherOdd } })).status).toBe(422)
    expect((await call('/api/admin/shopkit/customers', { method: 'POST', cookie: s.admin, body: { ...custBase, type: 'manual', email: otherOdd } })).status).toBe(422)

    // 6. Checkout: signed-in customer keeping own loose email succeeds; changing to another loose email refused; guest refused.
    const prod = await s.send('products', 'POST', productInput(10, {
      name: 'Buku Odd', priceRules: [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: null }],
    })).then((res) => res.json<{ code: string }>())
    const courier = (await (await s.send('couriers')).json<{ id: number }[]>())[0]!
    const ownCheckout = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.113.204', cookie,
      body: { ...BUYER, email: odd, lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 60_000 },
    })
    expect(ownCheckout.status, await ownCheckout.clone().text()).toBe(201)
    const created = await ownCheckout.json<{ number: string }>()
    const changedCheckout = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.113.205', cookie,
      body: { ...BUYER, email: otherOdd, lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 60_000 },
    })
    expect(changedCheckout.status).toBe(422)
    const guestOdd = await call('/api/shopkit/checkout', {
      method: 'POST', ip: '203.0.113.206',
      body: { ...BUYER, email: odd, lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 60_000 },
    })
    expect(guestOdd.status).toBe(422)

    // 7. Staff order edit: unchanged loose email allowed; changed to another loose email refused.
    const ord = await (await call(`/api/admin/shopkit/orders/${created.number}`, { cookie: s.admin })).json<{
      items: { position: number; qty: number; price: number }[]
      buyer: { name: string; phone: string; email: string }
      shipping: { pickup: boolean; name: string; cost: number | null; estimate: string }
      address: { district: string; line: string; postalCode: string } | null
      dropshipper: { name: string; phone: string } | null
    }>()
    const editForm = {
      items: ord.items.map((i) => ({ position: i.position, qty: i.qty, price: i.price })),
      name: 'Budi Edit', phone: ord.buyer.phone, email: odd,
      pickup: ord.shipping.pickup, district: ord.address?.district ?? '', address: ord.address?.line ?? '', postalCode: ord.address?.postalCode ?? '',
      shippingName: ord.shipping.name, shippingCost: ord.shipping.cost, shippingEstimate: ord.shipping.estimate, dropshipper: ord.dropshipper,
    }
    expect((await call(`/api/admin/shopkit/orders/${created.number}`, { method: 'PUT', cookie: s.admin, body: editForm })).status).toBe(200)
    expect((await call(`/api/admin/shopkit/orders/${created.number}`, { method: 'PUT', cookie: s.admin, body: { ...editForm, email: otherOdd } })).status).toBe(422)

    // 8. Draft finalize: duplicated order keeps loose email and finalizes unchanged; changing to another loose email refused.
    const dup = await (await call(`/api/admin/shopkit/orders/${created.number}/duplicate`, { method: 'POST', cookie: s.admin })).json<{ number: string }>()
    expect((await call(`/api/admin/shopkit/drafts/${dup.number}/finalize`, { method: 'POST', cookie: s.admin, body: { email: otherOdd, phone: ord.buyer.phone, reduceStock: false, sendEmail: false } })).status).toBe(422)
    expect((await call(`/api/admin/shopkit/drafts/${dup.number}/finalize`, { method: 'POST', cookie: s.admin, body: { email: odd, phone: ord.buyer.phone, reduceStock: false, sendEmail: false } })).status).toBe(201)

    // 9. Abandoned cart: loose email with phone drops un-emailable email and keeps phone; without phone refuses (422).
    const abPhone = await call('/api/shopkit/checkout/abandoned', {
      method: 'POST', ip: '203.0.113.207',
      body: { email: odd, phone: '0812 3456 7890', name: 'Budi', lines: [{ code: prod.code, combo: [], qty: 1 }] },
    })
    expect(abPhone.status).toBe(200)
    const abNoPhone = await call('/api/shopkit/checkout/abandoned', {
      method: 'POST', ip: '203.0.113.208',
      body: { email: odd, phone: '', name: 'Budi', lines: [{ code: prod.code, combo: [], qty: 1 }] },
    })
    expect(abNoPhone.status).toBe(422)
  })

  it('C: pointsDue is O(periods) in January after the day pass finishes, and stops at usable_until', async () => {
    const s = await setupRewardStore(T)
    await inMain((sql) => { enableMail(sql) })
    await s.givePoints(s.budiId, '2026-06-01', 10, T)
    const at = jakarta(2027, 1, 10, 8, 0)
    const r = await inMain((sql) => {
      sql.exec('DELETE FROM shopkit_settle_jobs')
      const pid = periodsOf(sql)[0]!.id
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) SELECT 'X-' || i, 'A', '', 'a' || i || '@example.com', '', 0, 'login', 1, 1 FROM n`)
      for (let k = 1; k <= 5; k++) sql.exec(`INSERT INTO shopkit_point_entries (customer_id, period_id, delta, after, kind, at) SELECT id, ?, 1, ?, 'staff', 1 FROM shopkit_customers WHERE code LIKE 'X-%'`, pid, k)
      sql.exec(`INSERT INTO shopkit_point_expiry_notices (customer_id, period_id, sent_at) SELECT DISTINCT customer_id, period_id, 1 FROM shopkit_point_entries WHERE customer_id IS NOT NULL`)
      // Finish today's pass once.
      sendPointsExpiringNotices(sql, at)
      const real = sql.exec.bind(sql)
      let reads = 0
      const spy = { exec: (q: string, ...a: unknown[]) => { const c = real(q, ...a as []); const rows = c.toArray(); reads += c.rowsRead; return { toArray: () => rows, one: () => rows[0], rowsRead: 0 } } } as unknown as SqlStorage
      const next = pointsDue(spy, at)
      return { next, reads }
    })
    expect(r.reads).toBeLessThan(500)
    expect(r.next).toBe(jakarta(2027, 1, 11, 0, 0))

    // A customer gaining points after today's pass finished is told tomorrow (next day).
    await s.givePoints(s.sitiId, '2026-06-02', 5, at)
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, at))).toBe(0)
    expect(await inMain((sql) => sendPointsExpiringNotices(sql, jakarta(2027, 1, 11, 0, 1)))).toBe(1)

    // On usable_until (Jan 31), after finishing that day's pass, next alarm is closing (Feb 1 00:00), not Feb 1 expiring.
    const jan31 = jakarta(2027, 1, 31, 8, 0)
    await inMain((sql) => { sendPointsExpiringNotices(sql, jan31) })
    const { pointsExpiringDue } = await import('./rewards')
    expect(await inMain((sql) => pointsExpiringDue(sql, jan31))).toBeNull()
  })
})

describe('expiring reminder (page + mail agree across schedule & limits)', () => {
  const clearMailAndNotices = (sql: SqlStorage) => {
    sql.exec('DELETE FROM mail_outbox')
    sql.exec('DELETE FROM shopkit_point_expiry_notices')
    sql.exec('UPDATE shopkit_point_periods SET warn_done_day = NULL, warn_pass_day = NULL, warn_after_id = 0')
  }

  it('matches across always, open window (< and > usableUntil), upcoming window (<= and > usableUntil), no window, limits, and January 2 periods', async () => {
    const s = await setupRewardStore(jakarta(2026, 6, 15, 10))
    await inMain((sql) => { enableMail(sql) })
    await s.givePoints(s.budiId, '2026-06-15', 20, jakarta(2026, 6, 15, 10))
    // Also give 2027 points so January has TWO open periods (2026 ending 31 Jan 2027 + 2027 ending 31 Jan 2028)
    await s.givePoints(s.budiId, '2027-01-05', 30, jakarta(2027, 1, 5, 10))
    const rId = await s.makeReward({ name: 'Voucher', points: 5, stock: 10 })

    // 1. Always open (2027-01-10): "Tukarkan paling lambat 31 Jan 2027."
    const jan10 = jakarta(2027, 1, 10, 10)
    const c1 = await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'always', yearMax: 0 })
      const view = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { note: view.expiringSoon?.redeemNote, mail }
    })
    expect(c1.note).toBe('Tukarkan paling lambat 31 Jan 2027.')
    expect(c1.mail).toContain('berlaku sampai 31 Jan 2027.')
    expect(c1.mail).toContain('Tukarkan paling lambat 31 Jan 2027.')

    // 2. Schedule mode, NO window -> null (no call to redeem)
    const c2 = await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 0 })
      const view = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { note: view.expiringSoon?.redeemNote, mail }
    })
    expect(c2.note).toBeNull()
    expect(c2.mail).toContain('berlaku sampai 31 Jan 2027.')
    expect(c2.mail).not.toMatch(/Tukarkan|Penukaran dibuka|\n\n\n/)

    // 3. Schedule mode, upcoming window AFTER usableUntil (June 2027) -> null
    const c3 = await inMain((sql) => {
      const p27 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2027-01-01'").one().id
      saveRewardWindow(sql, { periodId: p27, name: 'Juni 2027', firstDay: '2027-06-01', lastDay: '2027-06-30', maxPerCustomer: null }, null, jan10)
      const view = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { note: view.expiringSoon?.redeemNote, mail }
    })
    expect(c3.note).toBeNull()
    expect(c3.mail).not.toMatch(/Tukarkan|Penukaran dibuka/)

    // 4. Schedule mode, upcoming window starting ON usableUntil (31 Jan 2027) -> "Penukaran dibuka 31 Jan 2027 sampai 31 Jan 2027."
    const c4 = await inMain((sql) => {
      const p26 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      saveRewardWindow(sql, { periodId: p26, name: 'Akhir Jan', firstDay: '2027-01-31', lastDay: '2027-01-31', maxPerCustomer: 1 }, null, jan10)
      const view = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { note: view.expiringSoon?.redeemNote, mail }
    })
    expect(c4.note).toBe('Penukaran dibuka 31 Jan 2027 sampai 31 Jan 2027.')
    expect(c4.mail).toContain(c4.note!)

    // 5. Open window ending BEFORE usableUntil (2027-01-05..2027-01-20), checked on FIRST day (Jan 5) and LAST day (Jan 20)
    const c5 = await inMain((sql) => {
      const wId = sql.exec<{ id: number }>("SELECT id FROM shopkit_reward_windows WHERE name = 'Akhir Jan'").one().id
      const p26 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      saveRewardWindow(sql, { periodId: p26, name: 'Jan Awal', firstDay: '2027-01-05', lastDay: '2027-01-20', maxPerCustomer: 1 }, wId, jan10)
      const first = storeRewards(sql, s.budiSession.hash, jakarta(2027, 1, 5, 0, 1))!.expiringSoon?.redeemNote
      const last = storeRewards(sql, s.budiSession.hash, jakarta(2027, 1, 20, 23, 59))!.expiringSoon?.redeemNote
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jakarta(2027, 1, 20, 10))
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { first, last, mail }
    })
    expect(c5.first).toBe('Tukarkan paling lambat 20 Jan 2027.')
    expect(c5.last).toBe('Tukarkan paling lambat 20 Jan 2027.')
    expect(c5.mail).toContain('Tukarkan paling lambat 20 Jan 2027.')

    // 6. Open window ending AFTER usableUntil (2027 period window 2027-01-05..2027-02-15) -> earlier is 31 Jan 2027
    const c6 = await inMain((sql) => {
      sql.exec("DELETE FROM shopkit_reward_windows WHERE name = 'Jan Awal'")
      const p27 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2027-01-01'").one().id
      saveRewardWindow(sql, { periodId: p27, name: 'Lintas Feb', firstDay: '2027-01-05', lastDay: '2027-02-15', maxPerCustomer: null }, null, jan10)
      const view = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { note: view.expiringSoon?.redeemNote, mail }
    })
    expect(c6.note).toBe('Tukarkan paling lambat 31 Jan 2027.')
    expect(c6.mail).toContain('Tukarkan paling lambat 31 Jan 2027.')

    // 7. Window limit used up (max 1) and yearly limit used up (yearMax 1) -> null on both page and mail
    const c7 = await inMain((sql, storage) => {
      sql.exec("DELETE FROM shopkit_reward_windows")
      const p26 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      saveRewardWindow(sql, { periodId: p26, name: 'Jan Limit', firstDay: '2027-01-05', lastDay: '2027-01-25', maxPerCustomer: 1 }, null, jan10)
      redeemReward(storage, s.budiSession.hash, { rewardId: rId, qty: 1, seen: 50 }, 'lim1', 'https://toko.example', jan10)
      const winView = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const winMail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body

      // Yearly limit reached for upcoming window (2026 window opening Jan 26..30, yearMax=1 already used in 2026)
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 1 })
      sql.exec("UPDATE shopkit_reward_windows SET first_day = '2027-01-26', last_day = '2027-01-30', max_per_customer = 2 WHERE name = 'Jan Limit'")
      const yrView = storeRewards(sql, s.budiSession.hash, jan10)!
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const yrMail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { winNote: winView.expiringSoon?.redeemNote, winMail, yrNote: yrView.expiringSoon?.redeemNote, yrMail }
    })
    expect(c7.winNote).toBeNull()
    expect(c7.winMail).not.toMatch(/Tukarkan|Penukaran dibuka/)
    expect(c7.yrNote).toBeNull()
    expect(c7.yrMail).not.toMatch(/Tukarkan|Penukaran dibuka/)
  })

  it('guards unchanged/older saved points_expiring templates and preserves custom owner text', async () => {
    const s = await setupRewardStore(jakarta(2026, 6, 15, 10))
    await inMain((sql) => { enableMail(sql) })
    await s.givePoints(s.budiId, '2026-06-15', 10, jakarta(2026, 6, 15, 10))
    const jan10 = jakarta(2027, 1, 10, 10)

    const out = await inMain((sql) => {
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 0 })
      // Old unmodified default (0.3.0-rc) saved in DB
      saveEmailTemplate(sql, 'points_expiring', {
        subject: 'S', enabled: true,
        body: 'Halo {{ customer_name }},\n\nKamu masih punya {{ points_amount }} poin yang berlaku sampai {{ usable_until }}. Tukarkan paling lambat tanggal itu di:\n{{ points_link }}',
      })
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const oldNew = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body

      // Older default ("sebelum tanggal itu") saved in DB
      saveEmailTemplate(sql, 'points_expiring', {
        subject: 'S', enabled: true,
        body: 'Halo {{ customer_name }},\n\nKamu masih punya {{ points_amount }} poin yang berlaku sampai {{ usable_until }}. Tukarkan sebelum tanggal itu di:\n{{ points_link }}',
      })
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const oldBefore = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body

      // Custom owner text without the old phrase or {{ redeem_note }} stays untouched
      saveEmailTemplate(sql, 'points_expiring', {
        subject: 'S', enabled: true,
        body: 'Catatan khusus toko untuk {{ customer_name }}: {{ points_amount }} poin s.d. {{ usable_until }}.',
      })
      clearMailAndNotices(sql)
      sendPointsExpiringNotices(sql, jan10)
      const custom = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox ORDER BY id DESC LIMIT 1').one().text_body
      return { oldNew, oldBefore, custom }
    })
    expect(out.oldNew).not.toMatch(/Tukarkan paling lambat|Tukarkan sebelum/)
    expect(out.oldNew).toContain('Lihat poinmu di:')
    expect(out.oldBefore).not.toMatch(/Tukarkan paling lambat|Tukarkan sebelum/)
    expect(out.oldBefore).toContain('Lihat poinmu di:')
    expect(out.custom).toBe('Catatan khusus toko untuk Budi: 10 poin s.d. 31 Jan 2027.')
  })
})

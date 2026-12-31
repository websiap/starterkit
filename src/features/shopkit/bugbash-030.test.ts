// Regression tests for the 0.3.0 black-box tester faults (red-first).
import { describe, expect, it } from 'vitest'
import { getSetting, putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { inMain, poShop } from './po.sample'
import { post } from './ledger'
import { customerPoints, pointSettings, parsePointsFor, runPointsAlarm, savePointSettings, type PointPeriodRow } from './points'
import { cleanBankNumber, missingPointsFor, rewardAvailability } from './points-contract'
import { parseLenient, parseWholeInput } from './admin/NumberInput'
import { deleteResellerGroup, listResellerGroups } from './customers'
import { signedRupiah } from './format'
import { redeemReward, saveReward, saveRewardWindow, storeRewards } from './rewards'
import { settleOrder } from './settle'
import { dayIn } from './report'

const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const periodsOf = (sql: SqlStorage) =>
  sql.exec<PointPeriodRow>('SELECT * FROM shopkit_point_periods ORDER BY first_day ASC, id ASC').toArray()

function assertNoOverlapOrGap(periods: PointPeriodRow[]) {
  const openEnded = periods.filter((p) => p.last_day === null)
  expect(openEnded.length).toBeLessThanOrEqual(1)
  for (let i = 1; i < periods.length; i++) {
    const prev = periods[i - 1]!
    const cur = periods[i]!
    expect(prev.last_day).not.toBeNull()
    expect(prev.last_day! < cur.first_day, `overlap: ${prev.first_day}..${prev.last_day} vs ${cur.first_day}..${cur.last_day}`).toBe(true)
  }
}

describe('0.3.0 bug-bash regressions', () => {
  it('#1: changing setting on a yearly period with entries never cuts that period mid-year', async () => {
    const s = await poShop()
    const jul1 = jakarta(2027, 7, 1, 10)
    const jul2 = jakarta(2027, 7, 2, 10)
    const jan28 = jakarta(2028, 1, 2, 10)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)

    const out = await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), enabled: true, from: '2027-01-01', per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, jul1, 'https://toko.example')
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 1, delta: 5, kind: 'staff', reason: 'Seed 2027', actorId: 1, at: jul1 })

      // (a) yearly -> tidak hangus -> yearly (there and back)
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: false }, jul1, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: true }, jul1, 'https://toko.example')
      const afterBack = periodsOf(sql)

      // (b) yearly -> tidak hangus -> new rate
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: false }, jul1, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), per: 20_000 }, jul1, 'https://toko.example')
      const afterRate = periodsOf(sql)

      // (c) there and back twice
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: true, per: 10_000 }, jul1, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: false, per: 30_000 }, jul1, 'https://toko.example')
      const afterTwice = periodsOf(sql)

      // Next order on Jul 2 still belongs to 2027 (NOT a second 2027 period)
      sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (91, 'BB-1', 's1', ?, 'store', 'b@example.com', 'B', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'none', 'reduced', ?, ?, ?)`,
        budiId, jul2, jul2, jul2,
      )
      settleOrder(sql, 91, jul2)
      const afterJul2 = periodsOf(sql)

      // First order of 2028 with Tidak hangus opens ONE open-ended period from 2028-01-01
      sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (92, 'BB-2', 's2', ?, 'store', 'b@example.com', 'B', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'none', 'reduced', ?, ?, ?)`,
        budiId, jan28, jan28, jan28,
      )
      settleOrder(sql, 92, jan28)
      const afterJan28 = periodsOf(sql)
      return { afterBack, afterRate, afterTwice, afterJul2, afterJan28 }
    })

    for (const list of [out.afterBack, out.afterRate, out.afterTwice, out.afterJul2, out.afterJan28]) {
      assertNoOverlapOrGap(list)
    }
    expect(out.afterBack).toHaveLength(1)
    expect(out.afterBack[0]!.last_day).toBe('2027-12-31')
    expect(out.afterRate).toHaveLength(1)
    expect(out.afterRate[0]!.last_day).toBe('2027-12-31')
    expect(out.afterTwice).toHaveLength(1)
    expect(out.afterTwice[0]!.last_day).toBe('2027-12-31')
    expect(out.afterJul2).toHaveLength(1)
    expect(out.afterJan28).toHaveLength(2)
    expect(out.afterJan28[1]!.first_day).toBe('2028-01-01')
    expect(out.afterJan28[1]!.last_day).toBeNull()
  })

  it('#1b: empty future period with a window keeps yearly 2027 intact, and a real open-ended period still ends today', async () => {
    const s = await poShop()
    const jul1 = jakarta(2027, 7, 1, 10)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)

    const res = await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), enabled: true, from: '2027-01-01', per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, jul1, 'https://toko.example')
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 1, delta: 5, kind: 'staff', reason: 'Seed', actorId: 1, at: jul1 })
      // Empty 2028 period with a window
      const w = saveRewardWindow(sql, { year: 2028, name: 'W28', firstDay: '2028-06-01', lastDay: '2028-06-30', maxPerCustomer: 1 }, null, jul1)
      expect(w).toMatchObject({ id: expect.any(Number) })
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: false }, jul1, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: true }, jul1, 'https://toko.example')
      const afterToggle = periodsOf(sql)

      // Real open-ended period with entries STILL ends today on rate change
      sql.exec('DELETE FROM shopkit_reward_windows; DELETE FROM shopkit_point_entries; DELETE FROM shopkit_point_periods')
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (10, '2027-01-01', NULL, NULL, 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 10, delta: 5, kind: 'staff', reason: 'Open', actorId: 1, at: jul1 })
      savePointSettings(storage, 1, { ...pointSettings(sql, jul1), yearly: false, per: 20_000 }, jul1, 'https://toko.example')
      const afterOpenChange = periodsOf(sql)
      return { afterToggle, afterOpenChange }
    })

    assertNoOverlapOrGap(res.afterToggle)
    expect(res.afterToggle[0]!.last_day).toBe('2027-12-31')
    expect(res.afterOpenChange[0]!.last_day).toBe('2027-07-01')
  })

  it('#3: missingPointsFor uses signed balance (-1 for cost 2 -> 3) and qty * price (2x2 at 0 -> 4)', async () => {
    expect(missingPointsFor(2, -1)).toBe(3)
    expect(missingPointsFor(4, 0)).toBe(4)
    expect(missingPointsFor(4, 4)).toBe(0)
    expect(missingPointsFor(4, 10)).toBe(0)

    const a = rewardAvailability({
      scheduleMode: 'always', window: null, nextWindow: null, yearMax: 0, yearUsed: 0, windowUsed: 0,
      rewardPoints: 2, rewardStock: null, qty: 1, usable: 0, balance: -1,
    })
    expect(a.missingPoints).toBe(3)

    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const tok = 'e'.repeat(64)
    const hash = (await sessionHash(tok))!
    const view = await inMain((sql, storage) => {
      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      savePointSettings(storage, 1, { ...pointSettings(sql, now), enabled: true, from: today, per: 10_000, when: 'paid', yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7 }, now, 'https://toko.example')
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)", hash, budiId, now, now + 86_400_000)
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2026-01-01', NULL, NULL, 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 1, delta: -1, kind: 'order', reason: 'Ref', actorId: null, at: now })
      saveReward(sql, { name: 'R', points: 2, description: '', image: null, stock: 10, visible: true, position: 0, requires: 'none' }, null, now)
      return storeRewards(sql, hash, now)!
    })
    expect(view.rewards[0]!.availability.missingPoints).toBe(3)
  })

  it('#4: NumberInput lenient mode accepts ordinary edits; strict mode rejects malformed decimals and minus', () => {
    // Default (lenient) mode matches 6920a40e81 on every edit
    expect(parseLenient('', false)).toBeNull()
    expect(parseLenient('85.0000', false)).toBe(850_000)
    expect(parseLenient('85.00', false)).toBe(8_500)
    expect(parseLenient('1150.000', false)).toBe(1_150_000)
    expect(parseLenient('Rp 85.000,-', false)).toBe(85_000)
    expect(parseLenient('-5', true)).toBe(-5)
    expect(parseLenient('-5', false)).toBe(5)

    // Strict mode (opt-in, Ubah Poin)
    expect(parseWholeInput('', { negative: false })).toEqual({ value: null, error: null })
    expect(parseWholeInput('1500', { negative: false })).toEqual({ value: 1500, error: null })
    expect(parseWholeInput('1.500', { negative: false })).toEqual({ value: 1500, error: null })
    expect(parseWholeInput('Rp1.500', { negative: false })).toEqual({ value: 1500, error: null })
    expect(parseWholeInput('Rp 1.250.000', { negative: false })).toEqual({ value: 1_250_000, error: null })
    expect(parseWholeInput('-5', { negative: true })).toEqual({ value: -5, error: null })
    expect(parseWholeInput('1.5', { negative: false }).error).toBeTruthy()
    expect(parseWholeInput('1,5', { negative: false }).error).toBeTruthy()
    expect(parseWholeInput('-1', { negative: false }).error).toBeTruthy()
  })

  it('#6: bank number accepts digits with spaces/dots/dashes (5-30 digits), rejects junk, and stores digits only', async () => {
    expect(cleanBankNumber('1234-5678 90.12')).toBe('123456789012')
    expect(cleanBankNumber('abc-123456!@#<b>9</b>')).toBeNull()
    expect(cleanBankNumber('1234')).toBeNull()
    expect(cleanBankNumber('1'.repeat(31))).toBeNull()

    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const tok = 'f'.repeat(64)
    const hash = (await sessionHash(tok))!
    const res = await inMain((sql, storage) => {
      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      savePointSettings(storage, 1, { ...pointSettings(sql, now), enabled: true, from: today, per: 10_000, when: 'paid', yearly: false, until: '01-31', arrivalDays: 14, waitDays: 7 }, now, 'https://toko.example')
      sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)", hash, budiId, now, now + 86_400_000)
      sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2026-01-01', NULL, NULL, 10000, NULL)")
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 1, delta: 20, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      const rId = (saveReward(sql, { name: 'Bank', points: 5, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'bank' }, null, now) as { id: number }).id
      const bad = redeemReward(storage, hash, { rewardId: rId, qty: 1, seen: 20, bankName: 'BCA', bankNumber: 'abc-123456!@#<b>9</b>', bankOwner: 'Budi' }, 'b1', 'https://toko.example', now)
      const ok = redeemReward(storage, hash, { rewardId: rId, qty: 1, seen: 20, bankName: 'BCA', bankNumber: '1234-5678 90.12', bankOwner: 'Budi' }, 'b2', 'https://toko.example', now)
      const stored = sql.exec<{ bank_number: string }>('SELECT bank_number FROM shopkit_redemptions ORDER BY id DESC LIMIT 1').toArray()[0]?.bank_number
      return { bad, ok, stored }
    })
    expect(res.bad).toHaveProperty('errors.bank')
    expect(res.ok).toHaveProperty('code')
    expect(res.stored).toBe('123456789012')
  })

  it('#7: signedRupiah formats negative amounts with leading minus sign (−Rp254)', () => {
    expect(signedRupiah(254)).toBe('Rp254')
    expect(signedRupiah(-254)).toBe('−Rp254')
    expect(signedRupiah(0)).toBe('Rp0')
  })

  it('#9: reseller groups report points membership and deleting the only group stores [] (never all)', async () => {
    const s = await poShop()
    const now = Date.now()
    const res = await inMain((sql, storage) => {
      const grpId = s.gold
      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      savePointSettings(storage, 1, { ...pointSettings(sql, now), enabled: true, from: today, for: [grpId], per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, now, 'https://toko.example')
      const before = listResellerGroups(sql).find((g) => g.id === grpId)!
      deleteResellerGroup(sql, grpId)
      const rawPointsFor = getSetting(sql, 'shopkit.pointsFor')
      const parsedPointsFor = parsePointsFor(rawPointsFor)
      return { before, rawPointsFor, parsedPointsFor }
    })
    expect(res.before).toMatchObject({ inPointsFor: true, onlyPointsGroup: true })
    expect(res.rawPointsFor).toBe('[]')
    expect(res.parsedPointsFor).toEqual([])
  })

  it('Decision 22: order ineligible when paid stays 0 while on, then earns after off/on recount from that date', async () => {
    const s = await poShop()
    const day = jakarta(2027, 3, 10, 10)
    const dayStr = '2027-03-10'
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const otherGroupId = s.gold

    const out = await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      sql.exec('UPDATE shopkit_customers SET reseller_group_id = NULL WHERE id = ?', budiId)
      savePointSettings(storage, 1, { ...pointSettings(sql, day), enabled: true, from: '2027-01-01', for: [otherGroupId], per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, day, 'https://toko.example')
      sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (99, 'D22-1', 's99', ?, 'store', 'b@example.com', 'B', '0812', '35.78.01', 'Surabaya', 'Jl', '60222',
          0, 'JNE', '', 0, 200, 'transfer', 0, 50000, 0, 50000, 'paid', 'none', 'reduced', ?, ?, ?)`,
        budiId, day, day, day,
      )
      settleOrder(sql, 99, day)
      runPointsAlarm(sql, day)
      const afterPaid = customerPoints(sql, s.budi.code, 1, day)!.totals.usable

      // Open rules to all WITHOUT switching off/on -> stays 0
      savePointSettings(storage, 1, { ...pointSettings(sql, day), for: 'all' }, day, 'https://toko.example')
      runPointsAlarm(sql, day)
      const afterOpenWithoutToggle = customerPoints(sql, s.budi.code, 1, day)!.totals.usable

      // Switch off, then on again from the same day -> recounts with current rules ('all') and earns 5
      savePointSettings(storage, 1, { ...pointSettings(sql, day), enabled: false }, day, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, day), enabled: true, from: dayStr, for: 'all' }, day, 'https://toko.example')
      runPointsAlarm(sql, day)
      const afterOffOn = customerPoints(sql, s.budi.code, 1, day)!.totals.usable

      // Narrow rules back to excluded group, off and on again -> order that already earned KEEPS its 5 points (add-only)
      savePointSettings(storage, 1, { ...pointSettings(sql, day), enabled: false }, day, 'https://toko.example')
      savePointSettings(storage, 1, { ...pointSettings(sql, day), enabled: true, from: dayStr, for: [otherGroupId] }, day, 'https://toko.example')
      runPointsAlarm(sql, day)
      const afterNarrowOffOn = customerPoints(sql, s.budi.code, 1, day)!.totals.usable
      return { afterPaid, afterOpenWithoutToggle, afterOffOn, afterNarrowOffOn }
    })

    expect(out.afterPaid).toBe(0)
    expect(out.afterOpenWithoutToggle).toBe(0)
    expect(out.afterOffOn).toBe(5)
    expect(out.afterNarrowOffOn).toBe(5)
  })
})

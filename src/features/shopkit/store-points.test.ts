import { describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { inMain, poShop } from './po.sample'
import { post } from './ledger'
import { pointSettings, savePointSettings } from './points'
import { redeemReward, saveReward, saveRewardSchedule, saveRewardWindow, type RewardInput } from './rewards'
import { settleOrder } from './settle'

const jakarta = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const yearStartOf = (at = Date.now()) => {
  const y = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(new Date(at))
  return `${y}-01-01`
}

async function makeCustomerSession(customerId: number, staffId: number | null = null, now = Date.now()) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)',
      hash, customerId, now, now + 86_400_000 * 30, staffId,
    )
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('16e part 1: /akun/poin, /api/shopkit/points, TC-52 privacy, parity, row cost', () => {
  it('points off: /akun/poin and API return 404, /akun has no link to /akun/poin', async () => {
    const s = await poShop()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId)

    expect((await call('/akun/poin')).status).toBe(404)
    expect((await call('/akun/poin', { cookie: ses.cookie })).status).toBe(404)
    expect((await call('/api/shopkit/points', { cookie: ses.cookie })).status).toBe(404)

    const akun = await call('/akun', { cookie: ses.cookie })
    expect(akun.status).toBe(200)
    expect(akun.headers.get('cache-control')).toContain('private')
    expect(akun.headers.get('cache-control')).toContain('no-store')
    expect(await akun.text()).not.toContain('/akun/poin')
  })

  it('signed out with points on: /akun/poin redirects to /akun/masuk?next=%2Fakun%2Fpoin; API returns 401', async () => {
    await poShop()
    const now = Date.now()
    await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, now), enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
    })

    const page = await call('/akun/poin')
    expect(page.status).toBe(302)
    expect(page.headers.get('location')).toBe('/akun/masuk?next=%2Fakun%2Fpoin')

    const api = await call('/api/shopkit/points')
    expect(api.status).toBe(401)
    expect(api.headers.get('cache-control')).toContain('private')
    expect(api.headers.get('cache-control')).toContain('no-store')
  })

  it('TC-52: raw response privacy, staff-as-customer masking/refusal, foreign cancel 404, no-store, no staff usernames', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const otherId = await inMain((sql) =>
      sql.exec<{ id: number }>(
        "INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, type, created_at, updated_at) VALUES ('C-OTH01', 'Siti', 'Lain', 'siti.lain@example.com', '0812000000', 'login', ?, ?) RETURNING id",
        now, now,
      ).one().id,
    )
    const budiSes = await makeCustomerSession(budiId, null, now)
    const staffSes = await makeCustomerSession(budiId, 1, now)
    const otherSes = await makeCustomerSession(otherId, null, now)
    const secretBank = '445566778899'
    const secretOwner = 'Budi Sangat Rahasia'
    const secretAddr = 'Jalan Sangat Pribadi 99'

    const { rdBankCode, rNoneId } = await inMain((sql, st) => {
      for (const [k, v] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.example.com', 'mail.fromAddress': 'toko@example.com', 'mail.password': 'secret' })) {
        putSetting(sql, k, v, 1)
      }
      sql.exec("UPDATE users SET profile_email = 'staf@example.com' WHERE id = 1")
      savePointSettings(st, 1, { ...pointSettings(sql, now), enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, 'https://toko.example')
      const p = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
        yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`,
      ).one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p, delta: 50, kind: 'staff', reason: 'Bonus', actorId: 1, at: now })
      post(sql, 'shopkit_point_entries', { customerId: otherId, periodId: p, delta: 50, kind: 'staff', reason: 'Other', actorId: 1, at: now })
      sql.exec(
        "INSERT INTO shopkit_customer_addresses (customer_id, position, name, phone, district, address, postal_code) VALUES (?, 0, 'Budi', '0812345', '35.78.01', ?, '60222')",
        budiId, secretAddr,
      )
      const base: RewardInput = { name: 'Voucher', points: 5, description: '', image: null, stock: 5, visible: true, position: 0, requires: 'none' }
      const rNoneId = (saveReward(sql, base, null, now) as { id: number }).id
      const rBankId = (saveReward(sql, { ...base, name: 'Cashback', requires: 'bank' }, null, now) as { id: number }).id
      saveReward(sql, { ...base, name: 'Kaos', requires: 'address' }, null, now)
      const rd = redeemReward(st, budiSes.hash, { rewardId: rBankId, qty: 1, seen: 50, bankName: 'BCA', bankNumber: secretBank, bankOwner: secretOwner }, 'k1', 'https://toko.example', now) as { code: string }
      // Explicitly assert staff email link opens the exact request code in admin.
      const mailRow = sql.exec<{ text_body: string }>("SELECT text_body FROM mail_outbox WHERE subject LIKE '%Penukaran hadiah baru%' ORDER BY id DESC LIMIT 1").one()
      expect(mailRow.text_body).toContain(`/admin/customer/redemption?code=${rd.code}`)
      return { rdBankCode: rd.code, rNoneId }
    })

    // Own session sees full bank number, saved address, no staff username (`owner`), no `hasRequests`.
    const ownRes = await call('/api/shopkit/points', { cookie: budiSes.cookie })
    expect(ownRes.status).toBe(200)
    expect(ownRes.headers.get('cache-control')).toBe('private, no-store')
    const ownRaw = await ownRes.text()
    expect(ownRaw).toContain(secretBank)
    expect(ownRaw).toContain(secretOwner)
    expect(ownRaw).toContain(secretAddr)
    expect(ownRaw).not.toContain('siti.lain@example.com')
    expect(ownRaw).not.toContain('"actor"')
    expect(ownRaw).not.toContain('"hasRequests"')

    // Staff "Login Sebagai Pelanggan" sees amounts & masked bank, NO full bank/owner/address, and gets 403 on write!
    const staffRes = await call('/api/shopkit/points', { cookie: staffSes.cookie })
    expect(staffRes.status).toBe(200)
    const staffRaw = await staffRes.text()
    expect(staffRaw).toContain('••••8899')
    expect(staffRaw).not.toContain(secretBank)
    expect(staffRaw).not.toContain(secretOwner)
    expect(staffRaw).not.toContain(secretAddr)
    expect((await call('/api/shopkit/points', {
      method: 'POST', cookie: staffSes.cookie,
      body: { rewardId: rNoneId, qty: 1, seen: 45, idempotencyKey: 'stf-1' },
    })).status).toBe(403)
    expect((await call(`/api/shopkit/points/${rdBankCode}`, { method: 'DELETE', cookie: staffSes.cookie })).status).toBe(403)

    // Another customer cannot cancel Budi's request (404) or see Budi's bank data.
    expect((await call(`/api/shopkit/points/${rdBankCode}`, { method: 'DELETE', cookie: otherSes.cookie })).status).toBe(404)
    const otherRaw = await (await call('/api/shopkit/points', { cookie: otherSes.cookie })).text()
    expect(otherRaw).not.toContain(secretBank)
    expect(otherRaw).not.toContain(rdBankCode)

    // /akun/poin page has no-store, strict-origin, no tracking scripts, and links from /akun.
    const pageRes = await call('/akun/poin', { cookie: budiSes.cookie })
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('cache-control')).toBe('private, no-store')
    expect(pageRes.headers.get('referrer-policy')).toBe('strict-origin')
    const html = await pageRes.text()
    expect(html).not.toContain('fbevents')
    expect(html).not.toContain('gtag')

    const akunHtml = await (await call('/akun', { cookie: budiSes.cookie })).text()
    expect(akunHtml).toContain('/akun/poin')
    expect(akunHtml).toContain('45')
  })

  it('POST double click (idempotencyKey) takes points & stock once; stale seen returns 409', async () => {
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, now)
    const rId = await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, now), enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, '')
      const p = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
        yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`,
      ).one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p, delta: 20, kind: 'staff', reason: 'Seed', actorId: 1, at: now })
      return (saveReward(sql, { name: 'V', points: 5, description: '', image: null, stock: 2, visible: true, position: 0, requires: 'none' }, null, now) as { id: number }).id
    })

    const r1 = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, idempotencyKey: 'same-key-1' } })
    const r2 = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, idempotencyKey: 'same-key-1' } })
    expect(r1.status).toBe(201)
    expect(r2.status).toBe(201)
    expect((await r1.json<{ code: string }>()).code).toBe((await r2.json<{ code: string }>()).code)

    // Stale seen returns 409 without deducting.
    const stale = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, idempotencyKey: 'diff-key' } })
    expect(stale.status).toBe(409)
  })

  it('parity: displayed reward availability matches redeemReward outcome across 40 random states', async () => {
    const rng = mulberry32(160501)
    const { storeRewards } = await import('./rewards')
    const s = await poShop()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId)
    const baseTime = jakarta(2026, 6, 15, 10)
    await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, baseTime), enabled: true, from: '2026-01-01', per: 10_000, when: 'paid' }, baseTime, '')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
    })

    for (let i = 0; i < 40; i++) {
      const mode = rng() < 0.5 ? 'always' : 'windows'
      const winOpen = rng() < 0.6
      const yearMax = rng() < 0.5 ? 0 : (1 + Math.floor(rng() * 3))
      const winMax = rng() < 0.5 ? null : (1 + Math.floor(rng() * 2))
      const stock = rng() < 0.25 ? 0 : rng() < 0.5 ? null : (1 + Math.floor(rng() * 3))
      const pts = Math.floor(rng() * 20) - 5 // includes negative balances
      const price = 1 + Math.floor(rng() * 12)

      const check = await inMain((sql, st) => {
        sql.exec('DELETE FROM shopkit_redemption_points')
        sql.exec('DELETE FROM shopkit_redemptions')
        sql.exec('DELETE FROM shopkit_reward_windows')
        sql.exec('DELETE FROM shopkit_rewards')
        sql.exec('DELETE FROM shopkit_point_entries')
        sql.exec('DELETE FROM auth_attempts')
        const pId = sql.exec<{ id: number }>('SELECT id FROM shopkit_point_periods ORDER BY id LIMIT 1').one().id
        if (pts !== 0) post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: pId, delta: pts, kind: 'staff', reason: 'Seed', actorId: 1, at: baseTime })
        saveRewardSchedule(sql, { mode, yearMax }, 1)
        if (mode === 'windows') {
          if (winOpen) saveRewardWindow(sql, { periodId: pId, name: 'W', firstDay: '2026-06-01', lastDay: '2026-06-30', maxPerCustomer: winMax }, null, baseTime)
          else saveRewardWindow(sql, { periodId: pId, name: 'W', firstDay: '2026-07-01', lastDay: '2026-07-31', maxPerCustomer: winMax }, null, baseTime)
        }
        const rId = (saveReward(sql, { name: 'R', points: price, description: '', image: null, stock, visible: true, position: 0, requires: 'none' }, null, baseTime) as { id: number }).id
        const view = storeRewards(sql, ses.hash, baseTime) as { usable: number; rewards: { id: number; availability: { canRedeem: boolean; message: string | null } }[] }
        const shown = view.rewards.find((r) => r.id === rId)!.availability
        const res = redeemReward(st, ses.hash, { rewardId: rId, qty: 1, seen: view.usable }, `p-${i}`, '', baseTime)
        return { shown, res }
      })
      if (check.shown.canRedeem) {
        expect(check.res, `iter ${i}`).toHaveProperty('ok', true)
      } else {
        expect(check.res, `iter ${i}`).toMatchObject({ status: 409, error: check.shown.message })
      }
    }
  })

  it('row cost: under 200 rows read for 200 entries, 100 orders, 50 requests, 20 rewards', async () => {
    const { pointsSummary, storeRewards } = await import('./rewards')
    const s = await poShop()
    const now = Date.now()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, now)

    const measured = await inMain((sql, st) => {
      const measure = (fn: () => void) => {
        let read = 0, written = 0
        const orig = sql.exec.bind(sql)
        ;(sql as unknown as { exec: (...args: unknown[]) => unknown }).exec = (...args: unknown[]) => {
          const cur = orig(...(args as [string, ...SqlStorageValue[]])) as SqlStorageCursor<Record<string, SqlStorageValue>>
          const oa = cur.toArray.bind(cur), oo = cur.one.bind(cur)
          cur.toArray = () => { const out = oa(); read += cur.rowsRead; written += cur.rowsWritten; return out }
          cur.one = () => { const out = oo(); read += cur.rowsRead; written += cur.rowsWritten; return out }
          return cur
        }
        try { fn() } finally { sql.exec = orig }
        return { read, written }
      }
      const summaryOff = measure(() => { pointsSummary(sql, ses.hash, now) })

      savePointSettings(st, 1, { ...pointSettings(sql, now), enabled: true, from: yearStartOf(now), per: 10_000, when: 'paid' }, now, '')
      const pId = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (?, ?, ?, 10000, NULL) RETURNING id",
        yearStartOf(now), `${yearStartOf(now).slice(0, 4)}-12-31`, `${Number(yearStartOf(now).slice(0, 4)) + 1}-01-31`,
      ).one().id
      // 100 orders + turnover
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
        INSERT INTO shopkit_orders (number, secret, customer_id, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
        SELECT 'RC-' || i, 'sr' || i, ?, 'budi@example.com', 'Budi', '0812', '', '', '', '',
          1, 'Ambil', '', 0, 100, 'transfer', 0, 10000, 0, 10000, 'paid', 'none', 'reduced', ?, ?, ? FROM n`,
        budiId, now - 1000, now - 1000, now - 1000)
      const oids = sql.exec<{ id: number }>("SELECT id FROM shopkit_orders WHERE number LIKE 'RC-%'").toArray()
      for (const o of oids) settleOrder(sql, o.id, now)
      // 200 entries
      for (let i = 0; i < 100; i++) post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: pId, delta: 1, kind: 'staff', reason: `E${i}`, actorId: 1, at: now })
      // 20 rewards
      for (let i = 0; i < 20; i++) saveReward(sql, { name: `R${i}`, points: 5, description: '', image: null, stock: 10, visible: true, position: i, requires: 'none' }, null, now)
      const rId = sql.exec<{ id: number }>('SELECT id FROM shopkit_rewards ORDER BY id LIMIT 1').one().id
      // 50 redemptions (done so no cancel share queries)
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 50)
        INSERT INTO shopkit_redemptions (code, customer_id, reward_id, reward_name, points_each, qty, stock_taken, points_total, voided_points, limit_year, status, requires, created_at, updated_at)
        SELECT 'RD-RC' || printf('%02d', i), ?, ?, 'R0', 5, 1, 0, 5, 0, '2026', 'done', 'none', ?, ? FROM n`,
        budiId, rId, now, now)

      const summaryOn = measure(() => { pointsSummary(sql, ses.hash, now) })
      const view = measure(() => { storeRewards(sql, ses.hash, now) })
      const usable = (storeRewards(sql, ses.hash, now) as { usable: number }).usable
      const redeem = measure(() => { redeemReward(st, ses.hash, { rewardId: rId, qty: 1, seen: usable }, 'rc-redeem', '', now) })
      return { summaryOff, summaryOn, view, redeem }
    })
    console.info('STORE_POINTS_ROWS', JSON.stringify(measured))
    expect(measured.summaryOff.written).toBe(0)
    expect(measured.summaryOn.written).toBe(0)
    expect(measured.view.read).toBeLessThan(200)
    expect(measured.view.written).toBe(0)
  })
})
void bootstrapAdmin; void putSetting

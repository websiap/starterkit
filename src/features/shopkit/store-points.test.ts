import { describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { sessionHash } from '@/features/auth/server'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { inMain, poShop } from './po.sample'
import { safeNextPath } from './customer'
import { post } from './ledger'
import { pointSettings, savePointSettings } from './points'
import { parseRedeemPayload, rewardAvailability } from './points-contract'
import { cancelRedemption, redeemReward, saveReward, saveRewardSchedule, saveRewardWindow, storeRewards, type RewardInput } from './rewards'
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
  const expiresAt = Math.max(now, Date.now(), jakarta(2027, 3, 1)) + 86_400_000 * 30
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)',
      hash, customerId, Math.min(now, Date.now()), expiresAt, staffId,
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
      body: { rewardId: rNoneId, qty: 1, seen: 45, seenPoints: 5, seenRequires: 'none', idempotencyKey: 'stf-1' },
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

    const r1 = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, seenPoints: 5, seenRequires: 'none', idempotencyKey: 'same-key-1' } })
    const r2 = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, seenPoints: 5, seenRequires: 'none', idempotencyKey: 'same-key-1' } })
    expect(r1.status).toBe(201)
    expect(r2.status).toBe(201)
    expect((await r1.json<{ code: string }>()).code).toBe((await r2.json<{ code: string }>()).code)

    // Stale seen returns 409 without deducting.
    const stale = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rId, qty: 1, seen: 20, seenPoints: 5, seenRequires: 'none', idempotencyKey: 'diff-key' } })
    expect(stale.status).toBe(409)
  })

  it('R1/B1: refuses silently taking changed reward points or required fields; API requires seenPoints/seenRequires', async () => {
    const s = await poShop()
    const t0 = jakarta(2026, 6, 15, 10)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, t0)
    const { rid } = await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-06-15', per: 10_000, when: 'paid' }, t0, '')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      const pId = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: pId, delta: 200, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
      const rid = (saveReward(sql, { name: 'Voucher', points: 10, description: '', image: null, stock: null, visible: true, position: 0, requires: 'none' }, null, t0) as { id: number }).id
      return { rid }
    })

    // Missing seenPoints/seenRequires rejected by API contract.
    const missing = await call('/api/shopkit/points', { method: 'POST', cookie: ses.cookie, body: { rewardId: rid, qty: 1, seen: 200, idempotencyKey: 'm-1' } })
    expect(missing.status).toBe(422)

    // Staff raises points 10 -> 150 after dialog opened: 409, balance stays 200!
    await inMain((sql) => { sql.exec('UPDATE shopkit_rewards SET points = 150 WHERE id = ?', rid) })
    const raised = await call('/api/shopkit/points', {
      method: 'POST', cookie: ses.cookie,
      body: { rewardId: rid, qty: 1, seen: 200, seenPoints: 10, seenRequires: 'none', idempotencyKey: 'r1-price' },
    })
    expect(raised.status).toBe(409)
    expect(await inMain((sql) => storeRewards(sql, ses.hash, t0)!.usable)).toBe(200)

    // Staff changes requires none -> bank after dialog opened: 409 before bank validation!
    await inMain((sql) => { sql.exec("UPDATE shopkit_rewards SET points = 10, requires = 'bank' WHERE id = ?", rid) })
    const reqChanged = await call('/api/shopkit/points', {
      method: 'POST', cookie: ses.cookie,
      body: { rewardId: rid, qty: 1, seen: 200, seenPoints: 10, seenRequires: 'none', idempotencyKey: 'r1-req' },
    })
    expect(reqChanged.status).toBe(409)
    expect((await reqChanged.json<{ error: string }>()).error).toContain('Data yang diminta')
    expect(await inMain((sql) => storeRewards(sql, ses.hash, t0)!.usable)).toBe(200)
  })

  it('R2/B2: cancel refuses to silently void points after period closing; returns 409 with voidedPoints', async () => {
    const s = await poShop()
    const t0 = jakarta(2026, 6, 15, 10)
    const late = jakarta(2027, 1, 31, 23, 55)
    const afterMidnight = jakarta(2027, 2, 1, 0, 5)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, t0)

    const result = await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-06-15', per: 10_000, when: 'paid' }, t0, '')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      const pId = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: pId, delta: 50, kind: 'staff', reason: 'Seed', actorId: 1, at: t0 })
      const rid = (saveReward(sql, { name: 'Voucher', points: 10, description: '', image: null, stock: null, visible: true, position: 0, requires: 'none' }, null, t0) as { id: number }).id
      const red = redeemReward(st, ses.hash, { rewardId: rid, qty: 1, seen: 50, seenPoints: 10, seenRequires: 'none' }, 'k-b2', '', late) as { code: string }
      const said = storeRewards(sql, ses.hash, late)!.requests.items[0].cancelVoidsPoints
      const blocked = cancelRedemption(st, ses.hash, red.code, afterMidnight, said)
      const statusAfterBlocked = sql.exec<{ status: string }>('SELECT status FROM shopkit_redemptions WHERE code = ?', red.code).one().status
      const confirmed = cancelRedemption(st, ses.hash, red.code, afterMidnight, 10)
      return { said, blocked, statusAfterBlocked, confirmed }
    })
    expect(result.said).toBe(0)
    expect(result.blocked).toMatchObject({ status: 409, voidedPoints: 10 })
    expect(result.statusAfterBlocked).toBe('waiting')
    expect(result.confirmed).toMatchObject({ ok: true, status: 'cancelled', voidedPoints: 10 })
  })

  it('R3/B7: safeNextPath blocks open redirects including /..// and 500 random fuzz inputs', () => {
    const origin = 'https://toko.example'
    const bad = [
      '/\\evil.example/x', '/\\evil.example', '//evil.example/x', '//evil.example',
      '/\t/evil.example', '/\n/evil.example', 'https://evil.example/x', 'javascript:alert(1)',
      '/..//evil.example', '/.//evil.example', '/a/..//evil.example', '/%2F/evil.example',
      ' /x', '\\\\evil.example', '/%5Cevil.example', '/akun\\evil', '/akun\n/evil',
      '/akun /evil', '/akun\x00', '/\x00/evil.example',
    ]
    for (const raw of bad) {
      const result = safeNextPath(raw, origin)
      const parsed = new URL(result, origin)
      expect(parsed.origin, `raw=${JSON.stringify(raw)} result=${JSON.stringify(result)}`).toBe(origin)
      expect(new URL(parsed.pathname + parsed.search + parsed.hash, origin).origin, `double-parse ${JSON.stringify(raw)}`).toBe(origin)
      expect(result, `protocol-relative ${JSON.stringify(raw)}`).not.toMatch(/^\/\//)
    }
    expect(safeNextPath('/akun/poin?page=2#hist', origin)).toBe('/akun/poin?page=2#hist')
    expect(safeNextPath(null, origin)).toBe('/akun')

    // 500 random fuzz strings made of / \ . % @ : ? # \t \n and letters
    const rng = mulberry32(20261231)
    const alphabet = ['/','\\','.','%','@',':','?','#','\t','\n','a','b','x','2','F','5','C']
    for (let i = 0; i < 500; i++) {
      const len = Math.floor(rng() * 18)
      let raw = ''
      for (let j = 0; j < len; j++) raw += alphabet[Math.floor(rng() * alphabet.length)]
      const result = safeNextPath(raw, origin)
      const parsed = new URL(result, origin)
      expect(parsed.origin, `fuzz[${i}] raw=${JSON.stringify(raw)} result=${JSON.stringify(result)}`).toBe(origin)
      expect(new URL(parsed.pathname + parsed.search + parsed.hash, origin).origin, `fuzz-double[${i}] ${JSON.stringify(raw)}`).toBe(origin)
      expect(result).not.toMatch(/^\/\//)
    }
  })

  it('R4/B3, R5, R6/B5, R7, R8: non-earning group, qty/stock errors, period name on history, limitYear, empty page', async () => {
    const s = await poShop()
    const t0 = jakarta(2026, 6, 15, 10)
    const jan = jakarta(2027, 1, 6, 12)
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, t0)

    const out = await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-06-15', per: 10_000, when: 'paid' }, t0, '')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL)")
      const p26 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      const p27 = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2027-01-01'").one().id
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p26, delta: 40, kind: 'staff', reason: 'Seed 26', actorId: 1, at: t0 })
      post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p27, delta: 5, kind: 'staff', reason: 'Seed 27', actorId: 1, at: jan })

      // R6/B5: history item names its period in January with two periods.
      const vJan = storeRewards(sql, ses.hash, jan)!
      const page99 = storeRewards(sql, ses.hash, jan, { page: 99 })!.history

      // R4/B3: group earns nothing -> canEarn=false, nextPointIn=null.
      const g = sql.exec<{ id: number }>('SELECT id FROM shopkit_reseller_groups LIMIT 1').toArray()[0]
      sql.exec('UPDATE shopkit_customers SET reseller_group_id = NULL WHERE id = ?', budiId)
      putSetting(sql, 'shopkit.pointsFor', JSON.stringify([g?.id ?? 999]), 1)
      const vNoEarn = storeRewards(sql, ses.hash, jan)!

      // R7: 2026 window used in Jan 2027 reports limitYear = '2026' and year_limit names 2026.
      saveRewardSchedule(sql, { mode: 'windows', yearMax: 1 }, 1)
      saveRewardWindow(sql, { periodId: p26, name: 'W26', firstDay: '2026-12-15', lastDay: '2027-01-31', maxPerCustomer: null }, null, jan)
      const rid = (saveReward(sql, { name: 'V', points: 5, description: '', image: null, stock: null, visible: true, position: 0, requires: 'none' }, null, jan) as { id: number }).id
      redeemReward(st, ses.hash, { rewardId: rid, qty: 1, seen: 45, seenPoints: 5, seenRequires: 'none' }, 'y26', '', jan)
      const vLimit = storeRewards(sql, ses.hash, jan)!
      return { vJan, page99, vNoEarn, vLimit }
    })

    // R6/B5
    expect(out.vJan.usable).toBe(45)
    expect(out.vJan.history.items[0].after).toBe(5)
    expect(out.vJan.history.items[0].period).toBe('Periode 2027')
    // R8
    expect(out.page99).toMatchObject({ items: [], page: 99, hasMore: false })
    // R4/B3
    expect(out.vNoEarn.canEarn).toBe(false)
    expect(out.vNoEarn.nextPointIn).toBeNull()
    expect(out.vNoEarn.usable).toBe(45)
    const akunHtml = await (await call('/akun', { cookie: ses.cookie })).text()
    const realUsable = await inMain((sql) => storeRewards(sql, ses.hash, Date.now())!.usable)
    expect(akunHtml).toContain(realUsable > 0 ? 'tidak mengumpulkan poin baru' : 'Akunmu tidak mengumpulkan poin.')
    // R7
    expect(out.vLimit.limitYear).toBe('2026')
    expect(out.vLimit.rewards[0].availability).toMatchObject({ reason: 'year_limit', message: 'Batas penukaran tahun 2026 sudah tercapai.' })
    // R5
    expect(rewardAvailability({ scheduleMode: 'always', window: null, nextWindow: null, yearMax: 0, yearUsed: 0, windowUsed: 0, rewardPoints: 1, rewardStock: 10, qty: 12, usable: 100 }).message).toBe('Stok tersisa 10.')
    expect(rewardAvailability({ scheduleMode: 'always', window: null, nextWindow: null, yearMax: 0, yearUsed: 0, windowUsed: 0, rewardPoints: 1, rewardStock: 0, qty: 1, usable: 100 }).message).toBe('Stok hadiah ini habis.')
    expect(parseRedeemPayload({ rewardId: 1, qty: 1001, seen: 100, seenPoints: 1, seenRequires: 'none' })).toEqual({ errors: { qty: 'Jumlah maksimal 1.000 per penukaran.' } })
  })

  it('B4 parity: 250 random states with earlier requests, two periods, January & closing; every reason occurs', async () => {
    const rng = mulberry32(77)
    const seenReasons: Record<string, number> = {}
    const s = await poShop()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const ses = await makeCustomerSession(budiId, null, jakarta(2027, 1, 20))
    const t0 = jakarta(2026, 6, 15, 10)
    await inMain((sql, st) => {
      savePointSettings(st, 1, { ...pointSettings(sql, t0), enabled: true, from: '2026-06-15', per: 10_000, when: 'paid' }, t0, '')
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
      sql.exec("INSERT INTO shopkit_point_periods (first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES ('2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL)")
    })

    const bad = await inMain((sql, st) => {
      const a = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2026-01-01'").one().id
      const b = sql.exec<{ id: number }>("SELECT id FROM shopkit_point_periods WHERE first_day = '2027-01-01'").one().id
      const days: [number, number, number][] = [[2026, 12, 20], [2027, 1, 10], [2027, 1, 31], [2027, 2, 1], [2027, 2, 10]]
      const out: unknown[] = []
      for (let i = 0; i < 250; i++) {
        for (const t of ['shopkit_redemption_points', 'shopkit_redemptions', 'shopkit_reward_windows', 'shopkit_rewards', 'shopkit_point_entries', 'auth_attempts']) {
          sql.exec(`DELETE FROM ${t}`)
        }
        sql.exec('UPDATE shopkit_point_periods SET closed_at = NULL')
        const [y, m, d] = days[Math.floor(rng() * days.length)]!
        const at = jakarta(y, m, d, 12)
        const mode = rng() < 0.5 ? 'always' : 'windows'
        saveRewardSchedule(sql, { mode, yearMax: Math.floor(rng() * 4) }, 1)
        if (mode === 'windows') {
          sql.exec("INSERT INTO shopkit_reward_windows (period_id, name, first_day, last_day, max_per_customer, created_at, updated_at) VALUES (?, 'A', '2026-12-15', '2027-01-31', ?, 1, 1)", a, rng() < 0.4 ? null : 1 + Math.floor(rng() * 2))
          if (rng() < 0.5) sql.exec("INSERT INTO shopkit_reward_windows (period_id, name, first_day, last_day, max_per_customer, created_at, updated_at) VALUES (?, 'B', '2027-02-05', '2027-02-28', 1, 1, 1)", b)
        }
        post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: a, delta: 100, kind: 'staff', reason: 'Seed', actorId: 1, at: at - 9e6 })
        post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: b, delta: 100, kind: 'staff', reason: 'Seed', actorId: 1, at: at - 9e6 })
        const rid = (saveReward(sql, { name: 'R', points: 1 + Math.floor(rng() * 12), description: '', image: null, stock: rng() < 0.3 ? Math.floor(rng() * 3) : null, visible: true, position: 0, requires: 'none' }, null, t0) as { id: number }).id
        const helper = (saveReward(sql, { name: 'H', points: 1, description: '', image: null, stock: null, visible: true, position: 1, requires: 'none' }, null, t0) as { id: number }).id
        for (let k = Math.floor(rng() * 3); k > 0; k--) {
          redeemReward(st, ses.hash, { rewardId: helper, qty: 1, seen: storeRewards(sql, ses.hash, at - 5e6)!.usable, seenPoints: 1, seenRequires: 'none' }, `h${k}`, '', at - 5e6)
        }
        for (const [p, r] of [[a, rng()], [b, rng()]] as const) {
          const cur = sql.exec<{ n: number }>('SELECT coalesce(sum(delta), 0) AS n FROM shopkit_point_entries WHERE customer_id = ? AND period_id = ?', budiId, p).one().n
          const want = Math.floor(r * 30) - 12
          if (want !== cur) post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: p, delta: want - cur, kind: 'staff', reason: 'Adj', actorId: 1, at: at - 4e6 })
        }
        const v = storeRewards(sql, ses.hash, at)!
        const av = v.rewards.find((x) => x.id === rid)!.availability
        const res = redeemReward(st, ses.hash, { rewardId: rid, qty: 1, seen: v.usable, seenPoints: v.rewards.find((x) => x.id === rid)!.points, seenRequires: 'none' }, 'z', '', at) as { ok?: true; error?: string }
        seenReasons[av.reason ?? 'ok'] = (seenReasons[av.reason ?? 'ok'] ?? 0) + 1
        if (av.canRedeem !== !!res.ok || (!av.canRedeem && res.error !== av.message)) out.push([i, y, m, d, mode, v.usable, v.balance, av, res])
      }
      return out
    })
    console.info('B4_REASONS', JSON.stringify(seenReasons))
    expect(bad).toEqual([])
    for (const key of ['ok', 'window_closed', 'year_limit', 'window_limit', 'out_of_stock', 'insufficient_points']) {
      expect(seenReasons[key] ?? 0, `reason ${key} must occur`).toBeGreaterThan(0)
    }
  }, 60_000)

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

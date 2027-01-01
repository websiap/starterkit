// Paket B Stage 3 (16n Part 1): Affiliate portal (`/akun/afiliasi`), link maker validation,
// strict zero buyer/order/product PII check in JSON AND HTML, cross-affiliate isolation,
// few-rows-read paging, stopped/waiting views, and admin `Jadikan Afiliasi` from customer detail.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { applyMigrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { buildAffiliateLink, parseAffiliatePage } from './affiliate-contract'
import {
  storeAffiliateAdjustments,
  storeAffiliateCommissions,
  storeAffiliatePayouts,
  storeAffiliateView,
} from './affiliates'
import { adjustCommission, runCommissionAlarm } from './commissions'
import type { OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import { createPayoutBatch } from './payouts'
import { inMain } from './po.sample'

const TERMS = 'Syarat afiliasi versi 1.'
const DEFAULT_AFF = {
  enabled: true,
  queryCode: 'affiliate',
  separator: '-' as const,
  name: 'Program Afiliasi',
  days: 30,
  rate: 10,
  countReseller: false,
  minPayout: 50_000,
  payoutDay: 25,
  payoutMode: 'bank' as const,
  signupOpen: true,
  autoApprove: true,
  terms: TERMS,
}

let admin = ''
let store: Awaited<ReturnType<typeof readyStore>>

const adminCall = (path: string, method = 'GET', body?: unknown, cookie = admin) =>
  call(`/api/admin/shopkit/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })

const joinAff = async (name: string, email: string, phone: string, bankNumber = '1234567890') => {
  const su = await call('/api/shopkit/account/signup', {
    method: 'POST',
    body: { name, email, password: 'Password123!', phone },
  })
  expect(su.status).toBe(201)
  const cookie = su.headers.get('Set-Cookie')!.split(';')[0]!
  const j = await call('/api/shopkit/affiliate/join', {
    method: 'POST',
    cookie,
    body: { payoutMethod: 'bank', bankName: 'BCA', bankNumber, bankOwner: name, agreed: true, termsVersion: 1 },
  })
  expect(j.status).toBe(200)
  const data = await j.json<{ id: number; code: string }>()
  return { id: data.id, code: data.code, cookie }
}

const measureRows = <T,>(sql: SqlStorage, fn: () => T): { result: T; read: number } => {
  let read = 0
  const counted = new WeakSet<object>()
  const add = (cur: SqlStorageCursor<Record<string, SqlStorageValue>>) => {
    if (counted.has(cur)) return
    counted.add(cur)
    read += cur.rowsRead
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
    return { result, read }
  } finally {
    ;(sql as unknown as { exec: typeof orig }).exec = orig
  }
}

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  store = await readyStore(admin, 500)
  expect((await adminCall('affiliate', 'PUT', DEFAULT_AFF)).status).toBe(200)
})

describe('16n part 1: link maker validation', () => {
  it('builds links for own shop addresses only and rejects external hosts/schemes', () => {
    const origin = 'https://tokoku.test'
    expect(buildAffiliateLink('/produk/kaos-hitam', origin, 'affiliate', 'RINA1')).toEqual({
      ok: true,
      url: 'https://tokoku.test/produk/kaos-hitam?affiliate=RINA1',
    })
    expect(buildAffiliateLink('https://tokoku.test/produk/kaos?AFFILIATE=OLD&utm_source=ig#ulas', origin, 'affiliate', 'rina1')).toEqual({
      ok: true,
      url: 'https://tokoku.test/produk/kaos?utm_source=ig&affiliate=RINA1#ulas',
    })
    expect(buildAffiliateLink('https://evil.example/produk/kaos', origin, 'affiliate', 'RINA1').ok).toBe(false)
    // Q5: host without https:// accepted ONLY when host matches storeOrigin
    expect(buildAffiliateLink('tokoku.test/produk/kaos', origin, 'affiliate', 'RINA1')).toEqual({
      ok: true,
      url: 'https://tokoku.test/produk/kaos?affiliate=RINA1',
    })
    expect(buildAffiliateLink('evil.example/produk/kaos', origin, 'affiliate', 'RINA1').ok).toBe(false)
    expect(buildAffiliateLink('//evil.example/x', origin, 'affiliate', 'RINA1').ok).toBe(false)
    expect(buildAffiliateLink('javascript:alert(1)', origin, 'affiliate', 'RINA1').ok).toBe(false)
    expect(buildAffiliateLink('/\\evil.example', origin, 'affiliate', 'RINA1').ok).toBe(false)
    expect(buildAffiliateLink('', origin, 'affiliate', 'RINA1').ok).toBe(false)
    // Q1: page clamp handles absurd values safely
    expect(parseAffiliatePage('99999999999999999999999')).toBe(100_000)
    expect(parseAffiliatePage('-5')).toBe(1)
    expect(parseAffiliatePage('abc')).toBe(1)
    expect(parseAffiliatePage('3')).toBe(3)
  })
})

describe('16n part 1: /akun/afiliasi privacy (JSON + HTML), isolation, tax split, states & Jadikan Afiliasi', () => {
  it('never leaks buyer name/email/phone/address/order number/product/internal note in JSON or HTML, and isolates affiliates', async () => {
    const rina = await joinAff('Rina Satu', 'rina@example.com', '081211111111', '1234567890')
    const budi = await joinAff('Budi Dua', 'budi@example.com', '081222222222', '9876543210')

    // Distinct secret buyer details that MUST NEVER appear in Rina's JSON or HTML
    const secretBuyer = {
      name: 'Siti Rahasia Pembeli',
      email: 'sitirahasia@pembeli.test',
      phone: '089988776655',
      address: 'Jl. Melati Rahasia No 77',
    }
    const orderRes = await call('/api/shopkit/checkout', {
      method: 'POST',
      ip: '203.0.113.50',
      body: {
        ...BUYER,
        ...secretBuyer,
        lines: [{ code: store.product.code, combo: [], qty: 1 }],
        shipping: `courier:${store.courier.id}`,
        payment: 'transfer',
        expectedTotal: 60_000,
        coupon: '',
        affiliateClicks: [{ code: rina.code, at: Date.now() }],
      },
    })
    expect(orderRes.status).toBe(201)
    const ord = await orderRes.json<OrderCreated>()

    // Give Rina a December staff bonus + payout with tax & a secret internal note containing buyer name
    await inMain((sql) => {
      adjustCommission(sql, rina.id, 1, { delta: 100_000, reason: 'Bonus pencapaian bulanan', seenBalance: 0 }, Date.parse('2026-12-15T03:00:00Z'))
      adjustCommission(sql, budi.id, 1, { delta: 77_777, reason: 'RAHASIABUDI', seenBalance: 0 }, Date.parse('2026-12-15T03:00:00Z'))
    })
    await inMain((sql) => {
      const s = { sql, transactionSync: <T,>(f: () => T) => f() }
      createPayoutBatch(s, 1, {
        items: [{ affiliateId: rina.id, seenAmount: 100_000, taxAmount: 10_000, seenMethod: 'bank', seenBankName: 'BCA', seenBankNumber: '1234567890', seenBankOwner: 'Rina Satu' }],
        paidDate: '2027-01-01',
        note: 'INTERNALNOTERAHASIA Siti',
        idempotencyKey: 'portal-pay-1',
      }, Date.parse('2027-01-01T03:00:00Z'))
    })

    const htmlRes = await call('/akun/afiliasi', { cookie: rina.cookie })
    expect(htmlRes.status).toBe(200)
    const html = await htmlRes.text()

    const commRes = await call(`/api/shopkit/affiliate/commissions?page=1&affiliateId=${budi.id}`, { cookie: rina.cookie })
    expect(commRes.status).toBe(200)
    const commText = await commRes.text()

    const adjRes = await call(`/api/shopkit/affiliate/adjustments?page=1&affiliateId=${budi.id}`, { cookie: rina.cookie })
    expect(adjRes.status).toBe(200)
    const adjText = await adjRes.text()

    const payRes = await call(`/api/shopkit/affiliate/payouts?page=1&affiliateId=${budi.id}`, { cookie: rina.cookie })
    expect(payRes.status).toBe(200)
    const payText = await payRes.text()

    const forbidden = [
      secretBuyer.name,
      secretBuyer.email,
      secretBuyer.phone,
      secretBuyer.address,
      ord.number,
      'INTERNALNOTERAHASIA',
      'RAHASIABUDI',
      '77777',
      '9876543210',
    ]
    for (const bad of forbidden) {
      expect(html, `HTML leaked ${bad}`).not.toContain(bad)
      expect(commText, `commissions JSON leaked ${bad}`).not.toContain(bad)
      expect(adjText, `adjustments JSON leaked ${bad}`).not.toContain(bad)
      expect(payText, `payouts JSON leaked ${bad}`).not.toContain(bad)
    }
    // Own bank number masked in payout history; tax split present
    const payJson = JSON.parse(payText) as { items: { grossAmount: number; taxAmount: number; netAmount: number; bankNumber: string }[] }
    expect(payJson.items[0]).toMatchObject({ grossAmount: 100_000, taxAmount: 10_000, netAmount: 90_000 })
    expect(payJson.items[0]!.bankNumber).not.toBe('1234567890')
    expect(payJson.items[0]!.bankNumber).toContain('7890')

    // Large page returns empty array, never another affiliate's rows or 500 (Q1)
    const highPage = await (await call('/api/shopkit/affiliate/commissions?page=99', { cookie: rina.cookie })).json<{ items: unknown[] }>()
    expect(highPage.items).toEqual([])
    const huge = '99999999999999999999999'
    expect((await call(`/api/shopkit/affiliate/commissions?page=${huge}`, { cookie: rina.cookie })).status).toBe(200)
    expect((await call(`/api/shopkit/affiliate/adjustments?page=${huge}`, { cookie: rina.cookie })).status).toBe(200)
    expect((await call(`/api/shopkit/affiliate/payouts?page=${huge}`, { cookie: rina.cookie })).status).toBe(200)
    expect((await adminCall(`affiliates?page=${huge}`)).status).toBe(200)
    expect((await adminCall(`commissions?page=${huge}`)).status).toBe(200)
    expect((await adminCall(`affiliates/${rina.id}/commissions?page=${huge}`)).status).toBe(200)
    expect((await adminCall(`affiliate-payouts?page=${huge}`)).status).toBe(200)
    expect((await adminCall(`affiliate-payouts/preview?page=${huge}`)).status).toBe(200)

    // Stopped member still sees their balance, commissions, and payouts
    expect((await adminCall(`affiliates/${rina.id}`, 'POST', { action: 'stop', reason: 'Berhenti uji' })).status).toBe(200)
    expect((await call('/api/shopkit/affiliate/commissions?page=1', { cookie: rina.cookie })).status).toBe(200)
    expect((await call('/api/shopkit/affiliate/payouts?page=1', { cookie: rina.cookie })).status).toBe(200)
  })

  it('supports Jadikan Afiliasi from admin customer detail with permission gating and bank masking', async () => {
    const su = await call('/api/shopkit/account/signup', {
      method: 'POST',
      body: { name: 'Dewi Calon', email: 'dewi-calon@example.com', password: 'Password123!', phone: '081277778888' },
    })
    expect(su.status).toBe(201)
    const custCode = await inMain((sql) => sql.exec<{ code: string }>('SELECT code FROM shopkit_customers WHERE email = ?', 'dewi-calon@example.com').one().code)

    // Before adding: null
    expect(await (await adminCall(`customers/${custCode}/affiliate`)).json()).toEqual({ affiliate: null })

    // Limited staff with affiliate.view only can read but NOT add
    const viewCookie = await accountSession(admin, 'affview16n', 'admin')
    const staffId = (await (await adminCall('staff')).json<{ id: number; self: boolean }[]>()).find((s) => !s.self)!.id
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['affiliate.view'] })).status).toBe(200)
    expect((await adminCall(`customers/${custCode}/affiliate`, 'GET', undefined, viewCookie)).status).toBe(200)
    expect((await adminCall('affiliates', 'POST', { customerCode: custCode }, viewCookie)).status).toBe(403)

    // Admin adds via Jadikan Afiliasi -> pending_terms
    const addRes = await adminCall('affiliates', 'POST', { customerCode: custCode })
    expect(addRes.status).toBe(201)
    const got = await (await adminCall(`customers/${custCode}/affiliate`, 'GET', undefined, viewCookie)).json<{ affiliate: { status: string; bankOwner: string | null } }>()
    expect(got.affiliate.status).toBe('pending_terms')
    expect(got.affiliate.bankOwner).toBeNull()

    // Q2: agreeing to terms returns refreshed view containing products & coupons immediately
    const dewiLogin = await call('/api/shopkit/account/login', {
      method: 'POST',
      body: { email: 'dewi-calon@example.com', password: 'Password123!' },
    })
    const dewiCookie = dewiLogin.headers.get('Set-Cookie')!.split(';')[0]!
    const agreeRes = await call('/api/shopkit/affiliate/agree', { method: 'POST', cookie: dewiCookie, body: { version: 1 } })
    expect(agreeRes.status).toBe(200)
    const agreeData = await agreeRes.json<{ ok: boolean; status: string; view?: { products?: unknown[]; coupons?: unknown[] } }>()
    expect(agreeData.status).toBe('active')
    expect(agreeData.view?.products).toBeDefined()
    expect(agreeData.view?.products?.length).toBeGreaterThan(0)
    expect(agreeData.view?.coupons).toBeDefined()
  })

  it('keeps /akun/afiliasi paging reads small with 500 commissions and 100 payouts', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      const now = Date.parse('2027-02-15T03:00:00Z')
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-1', 'Rina', 'A', 'r@t.com', '0812', 0, 'login', ?, ?)", now, now)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA500', 'active', 'bank', 'BCA', '1234567890', 'Rina', 1, ?, ?, ?)", now, now, now)
      sql.exec('INSERT INTO shopkit_affiliate_terms (version, body, created_by, created_at) VALUES (1, ?, 1, ?)', TERMS, now)
      const hash = 'a'.repeat(64)
      sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)', hash, now, now + 86_400_000)

      for (let i = 1; i <= 500; i++) {
        sql.exec(`INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, created_at, updated_at) VALUES (?, ?, 's', 'b@t.com', 'B', '089', '', '', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'not_reduced', ?, ?)`, i, `O-${i}`, now, now)
        sql.exec("INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, ready_day, updated_at) VALUES (?, 1, 10, 'link', 50000, 5000, 'ready', '2027-01-10', ?)", i, now)
      }
      for (let p = 1; p <= 100; p++) {
        sql.exec("INSERT INTO shopkit_affiliate_payouts (affiliate_id, method, gross_amount, tax_amount, net_amount, months, cutoff_day, paid_date, note, status, idempotency_key, created_at) VALUES (1, 'bank', 50000, 0, 50000, '2027-01', '2027-01-31', '2027-02-01', '', 'paid', ?, ?)", `k-${p}`, now)
      }

      const viewCost = measureRows(sql, () => storeAffiliateView(sql, hash, 'https://toko.test'))
      const commCost = measureRows(sql, () => storeAffiliateCommissions(sql, hash, 1))
      const payCost = measureRows(sql, () => storeAffiliatePayouts(sql, hash, 1))
      const adjCost = measureRows(sql, () => storeAffiliateAdjustments(sql, hash, 1))
      console.log('PORTAL_16N_COSTS', JSON.stringify({ viewRead: viewCost.read, commRead: commCost.read, payRead: payCost.read, adjRead: adjCost.read }))
      expect(commCost.result?.items).toHaveLength(20)
      expect(commCost.result?.hasMore).toBe(true)
      expect(payCost.result?.items).toHaveLength(20)
      expect(payCost.result?.hasMore).toBe(true)
      expect(viewCost.read).toBeLessThan(40)
      expect(commCost.read).toBeLessThan(40)
      expect(payCost.read).toBeLessThan(40)
      expect(adjCost.read).toBeLessThan(40)
    })
  })
})

// Paket B Stage 3 (16k): Affiliates program, terms versioning, members, /daftar-afiliasi, /akun/afiliasi,
// TC-30 (off), TC-52 (privacy/own-session), TC-61 (terms), TC-62 (permissions), TC-63 (deletion).
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import {
  isAffiliateCodeActive,
  parseAffiliateSettings,
  RESERVED_QUERY_CODES,
} from './affiliate-contract'
import {
  actAffiliate,
  addAffiliateByStaff,
  agreeAffiliateTerms,
  affiliateSettings,
  affiliateSignupPage,
  affiliateSummary,
  joinAffiliate,
  listAffiliates,
  saveAffiliateSettings,
  storeAffiliateView,
} from './affiliates'
import { saveBalanceSettings } from './balance'
import { deleteCustomer } from './customers'
import { listEmailTemplates } from './notifications'
import { paymentAction, shippingAction } from './order-admin'
import { createOrder, reportPayment } from './orders'
import { savePage } from './pages'
import { dayIn } from './report'
import { saveAccess } from './staff'

const atWib = (iso: string) => new Date(`${iso}+07:00`).getTime()

async function inMain<T>(fn: (sql: SqlStorage, storage: DurableObjectStorage) => T | Promise<T>): Promise<T> {
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, { storage }) => fn(storage.sql, storage))
}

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

const DEFAULT_CFG = {
  enabled: true,
  queryCode: 'affiliate',
  separator: '-' as const,
  name: 'Program Mitra',
  days: 30,
  rate: 10,
  countReseller: false,
  minPayout: 50_000,
  payoutDay: 0,
  payoutMode: 'bank' as const,
  signupOpen: true,
  autoApprove: false,
  terms: '## Syarat\n- Komisi dihitung dari nilai bersih.',
}

async function setupCustomers(now = atWib('2027-01-15T10:00:00')) {
  const { cookie: adminCookie } = await bootstrapAdmin('admin')
  const tokBudi = 'a'.repeat(64)
  const tokSiti = 'b'.repeat(64)
  const tokStaffAs = 'c'.repeat(64)
  const hashBudi = (await sessionHash(tokBudi))!
  const hashSiti = (await sessionHash(tokSiti))!
  const hashStaffAs = (await sessionHash(tokStaffAs))!
  await inMain((sql) => {
    putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
    sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-AF001', 'Budi', 'Mitra', 'budi@toko.id', '081234567890', 0, 'login', ?, ?)", now, now)
    sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (2, 'C-AF002', 'Siti', 'Kedua', 'siti@toko.id', '081234567891', 0, 'login', ?, ?)", now, now)
    sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (3, 'C-AF003', 'Manual', 'User', 'manual@toko.id', '081234567892', 0, 'manual', ?, ?)", now, now)
    sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)', hashBudi, now, now + 86_400_000 * 30)
    sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 2, ?, ?, NULL)', hashSiti, now, now + 86_400_000 * 30)
    sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, 1)', hashStaffAs, now, now + 86_400_000 * 30)
  })
  return { adminCookie, tokBudi, tokSiti, tokStaffAs, hashBudi, hashSiti, hashStaffAs, now }
}

describe('Paket B Stage 3 (16k): Affiliates program and members', () => {
  it('TC-30: off by default hides pages, emails, /akun card, and leaves base lifecycle row cost at 112/67', async () => {
    const s = await setupCustomers()
    expect((await call('/daftar-afiliasi')).status).toBe(404)
    expect((await call('/akun/afiliasi', { cookie: `shopkit_customer=${s.tokBudi}` })).status).toBe(404)
    const akunHtml = await (await call('/akun', { cookie: `shopkit_customer=${s.tokBudi}` })).text()
    expect(akunHtml).not.toContain('/akun/afiliasi')
    const templates = await inMain((sql) => listEmailTemplates(sql).templates.map((t) => t.key))
    expect(templates).not.toContain('staff_affiliate_application')
    expect(templates).not.toContain('affiliate_approved')
    expect(templates).not.toContain('affiliate_rejected')

    const access = await (await call('/api/admin/shopkit/access', { cookie: s.adminCookie })).json<{ affiliateOn: boolean; affiliateOpen: boolean }>()
    expect(access.affiliateOn).toBe(false)
    expect(access.affiliateOpen).toBe(false)

    // Lifecycle row cost unchanged from 0.4.0 (112 read / 67 written)
    const t0 = atWib('2027-02-10T10:00:00')
    const life = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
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
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-LIFE1', 'Kaos', 'kaos', 'Desc', 'public', 50000, 50000, 50, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 50)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 500)')
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-LIFE1', 'Budi', 'Uji', 'budi@example.com', '081234567890', 0, 'login', ?, ?)", t0, t0)
      const h = 'e'.repeat(64)
      sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)', h, t0, t0 + 86_400_000 * 30)
      const c1 = measure(sql, () => createOrder(storage, {
        email: 'budi@example.com', name: 'Budi Uji', phone: '081234567890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000,
      }, 'ip:203.0.113.10', h, null, t0))
      if (!('created' in c1.result)) throw new Error('order failed')
      const { number, secret } = c1.result.created
      const total = sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', number).one().total
      const c2 = measure(sql, () => reportPayment(storage, number, secret, { transferDate: dayIn(t0, 'Asia/Jakarta'), accountId: 1, fromBank: 'BCA', fromName: 'Budi Uji', amount: total }, 'media/p.png', 'ip:203.0.113.10', null))
      const c3 = measure(sql, () => paymentAction(storage, 1, number, { action: 'paid' }, null))
      const c4 = measure(sql, () => shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'R1', items: null }, null))
      const c5 = measure(sql, () => shippingAction(storage, 1, number, { action: 'delivered' }, null))
      // Warm second order on the same DO with a fresh customer (after one-time cold hasAnyOrderAffiliate check): exact 112/67!
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (2, 'C-LIFE2', 'Sari', 'Uji', 'sari@example.com', '081234567891', 0, 'login', ?, ?)", t0, t0)
      const h2 = 'f'.repeat(64)
      sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 2, ?, ?, NULL)', h2, t0, t0 + 86_400_000 * 30)
      const w1 = measure(sql, () => createOrder(storage, {
        email: 'sari@example.com', name: 'Sari Uji', phone: '081234567891', district: '35.78.01', address: 'Jl. Melati 2', postalCode: '60221',
        dropshipper: null, note: '', newsletter: false, coupon: '', lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
        shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000,
      }, 'ip:203.0.113.11', h2, null, t0))
      if (!('created' in w1.result)) throw new Error('warm order failed')
      const wn = w1.result.created.number, ws = w1.result.created.secret
      const wt = sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', wn).one().total
      const w2 = measure(sql, () => reportPayment(storage, wn, ws, { transferDate: dayIn(t0, 'Asia/Jakarta'), accountId: 1, fromBank: 'BCA', fromName: 'Sari Uji', amount: wt }, 'media/p2.png', 'ip:203.0.113.11', null))
      const w3 = measure(sql, () => paymentAction(storage, 1, wn, { action: 'paid' }, null))
      const w4 = measure(sql, () => shippingAction(storage, 1, wn, { action: 'ship', courier: 'JNE', resi: 'R2', items: null }, null))
      const w5 = measure(sql, () => shippingAction(storage, 1, wn, { action: 'delivered' }, null))
      return {
        cold: { read: c1.read + c2.read + c3.read + c4.read + c5.read, written: c1.written + c2.written + c3.written + c4.written + c5.written },
        warm: { read: w1.read + w2.read + w3.read + w4.read + w5.read, written: w1.written + w2.written + w3.written + w4.written + w5.written },
      }
    })
    expect(life.cold).toEqual({ read: 113, written: 67 }) // +1 one-time cold boot check for shopkit_order_affiliates
    expect(life.warm).toEqual({ read: 112, written: 67 }) // exact 0.4.0 steady-state!
  })

  it('validates settings: refuses every reserved Query Code, empty terms when enabling, and Saldo mode while balance off', async () => {
    const s = await setupCustomers()
    // Every reserved query code and utm_* prefix must be refused
    for (const q of [...RESERVED_QUERY_CODES, 'utm_source', 'utm_custom', 'utm', 'UTM_SOURCE']) {
      const parsed = parseAffiliateSettings({ ...DEFAULT_CFG, queryCode: q })
      expect(parsed && 'errors' in parsed, `expected ${q} to be refused`).toBe(true)
    }
    expect(parseAffiliateSettings({ ...DEFAULT_CFG, queryCode: 'a' })).toMatchObject({ errors: { queryCode: expect.any(String) } })
    expect(parseAffiliateSettings({ ...DEFAULT_CFG, queryCode: 'my-ref' })).toMatchObject({ errors: { queryCode: expect.any(String) } })
    expect(parseAffiliateSettings({ ...DEFAULT_CFG, queryCode: 'mitra_01' })).toMatchObject({ value: { queryCode: 'mitra_01' } })

    // Cannot enable with empty terms
    await inMain((sql) => {
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, terms: '   ' }, ORIGIN, s.now)).toMatchObject({ errors: { terms: expect.any(String) } })
      // Cannot pick balance/both while shopkit.balance is off
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, payoutMode: 'balance' }, ORIGIN, s.now)).toMatchObject({ errors: { payoutMode: expect.any(String) } })
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, payoutMode: 'both' }, ORIGIN, s.now)).toMatchObject({ errors: { payoutMode: expect.any(String) } })
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, s.now, true)
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, payoutMode: 'both' }, ORIGIN, s.now)).toMatchObject({ ok: true })
    })
  })

  it('TC-61: terms versioning keeps old agreed version readable, keeps link active after update, and lets member agree to new version', async () => {
    const s = await setupCustomers()
    await inMain((sql, storage) => {
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, autoApprove: true, terms: 'Syarat versi 1' }, ORIGIN, s.now)
      // Saving unchanged terms does NOT create a new version
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, autoApprove: true, terms: 'Syarat versi 1' }, ORIGIN, s.now + 1000)
      expect(affiliateSettings(sql).termsVersion).toBe(1)

      const joined = joinAffiliate(storage, s.hashBudi, { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234-5678-90', bankOwner: 'Budi' }, 'ip-j', ORIGIN, s.now)
      expect(joined).toMatchObject({ ok: true, status: 'active' })

      // Publish version 2
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, autoApprove: true, terms: 'Syarat versi 2 baru' }, ORIGIN, s.now + 5000)
      expect(affiliateSettings(sql).termsVersion).toBe(2)

      // Member stays active under version 1 and can read BOTH v1 and v2
      const view = storeAffiliateView(sql, s.hashBudi)!
      expect(view.status).toBe('active')
      expect(isAffiliateCodeActive(true, view.status, view.agreedVersion)).toBe(true)
      expect(view.agreedTerms?.version).toBe(1)
      expect(view.agreedTerms?.body).toBe('Syarat versi 1')
      expect(view.latestTerms?.version).toBe(2)
      expect(view.needsAgreement).toBe(true)

      // Agree to v2
      const ag = agreeAffiliateTerms(sql, s.hashBudi, 2, s.now + 6000)
      expect(ag).toMatchObject({ ok: true, status: 'active', agreedVersion: 2 })
      expect(storeAffiliateView(sql, s.hashBudi)!.needsAgreement).toBe(false)
    })
  })

  it('handles all states, code retirement (no reuse), isAffiliateCodeActive, concurrent join, Manual/guest block, and existing /halaman/daftar-afiliasi page', async () => {
    const s = await setupCustomers()
    // Store page with slug 'daftar-afiliasi' stays untouched at /halaman/daftar-afiliasi
    await inMain((sql) => {
      savePage(sql, { title: 'Info Afiliasi', slug: 'daftar-afiliasi', body: 'Isi halaman lama tetap utuh.', visibility: 'public' }, null)
    })
    const existing = await call('/halaman/daftar-afiliasi')
    expect(existing.status).toBe(200)
    expect(await existing.text()).toContain('Isi halaman lama tetap utuh.')

    await inMain((sql) => {
      saveAffiliateSettings(sql, 1, DEFAULT_CFG, ORIGIN, s.now)
    })
    // Sign-in prompt with safe next
    const signupHtml = await (await call('/daftar-afiliasi')).text()
    expect(signupHtml).toContain('/akun/masuk?next=%2Fdaftar-afiliasi')

    // Concurrent / double-click join -> only one membership row
    const [j1, j2] = await Promise.all([
      call('/api/shopkit/affiliate/join', {
        method: 'POST', cookie: `shopkit_customer=${s.tokBudi}`,
        body: { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' },
      }),
      call('/api/shopkit/affiliate/join', {
        method: 'POST', cookie: `shopkit_customer=${s.tokBudi}`,
        body: { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' },
      }),
    ])
    expect([j1.status, j2.status].sort()).toEqual([200, 409])
    const budiAff = await inMain((sql) => sql.exec<{ id: number; code: string; status: string }>('SELECT id, code, status FROM shopkit_affiliates WHERE customer_id = 1').toArray())
    expect(budiAff).toHaveLength(1)
    expect(budiAff[0]!.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/)
    expect(budiAff[0]!.status).toBe('waiting')
    expect(isAffiliateCodeActive(true, 'waiting', 1)).toBe(false)

    // Reject with reason -> reapply -> approve -> stop -> restart -> change code (retires old)
    await inMain((sql, storage) => {
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'reject', reason: 'Data kurang lengkap' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'rejected' })
      expect(isAffiliateCodeActive(true, 'rejected', 1)).toBe(false)
      expect(joinAffiliate(storage, s.hashBudi, { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' }, 'ip-re', ORIGIN, s.now)).toMatchObject({ ok: true, status: 'waiting' })
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'approve' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'active' })
      expect(isAffiliateCodeActive(true, 'active', 1)).toBe(true)
      expect(isAffiliateCodeActive(false, 'active', 1)).toBe(false)
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'stop', reason: 'Langgar aturan' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'stopped' })
      expect(isAffiliateCodeActive(true, 'stopped', 1)).toBe(false)
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'restart' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'active' })

      const oldCode = budiAff[0]!.code
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'code', code: 'budi2027' }, ORIGIN, s.now)).toMatchObject({ ok: true, code: 'BUDI2027' })
      // Old code is retired forever (even case-insensitively)
      expect(actAffiliate(sql, 1, budiAff[0]!.id, { action: 'code', code: oldCode.toLowerCase() }, ORIGIN, s.now)).toMatchObject({ status: 409 })

      // Staff cannot add Manual customer; adding Siti creates pending_terms
      expect(addAffiliateByStaff(sql, 1, 'C-AF003', s.now)).toMatchObject({ status: 422 })
      const siti = addAffiliateByStaff(sql, 1, 'C-AF002', s.now)
      expect(siti).toMatchObject({ ok: true, status: 'pending_terms' })
      const sitiId = (siti as { id: number }).id
      expect(isAffiliateCodeActive(true, 'pending_terms', null)).toBe(false)
      // Cannot give Siti the retired old code or Budi's code
      expect(actAffiliate(sql, 1, sitiId, { action: 'code', code: oldCode }, ORIGIN, s.now)).toMatchObject({ status: 409 })
      expect(actAffiliate(sql, 1, sitiId, { action: 'code', code: 'budi2027' }, ORIGIN, s.now)).toMatchObject({ status: 409 })
    })

    // Existing store page STILL works alongside active /daftar-afiliasi
    expect((await call('/halaman/daftar-afiliasi')).status).toBe(200)
  })

  it('TC-52, TC-62, TC-63: permissions, strict bank privacy, staff-as-customer masking/refusal, and customer deletion erases PII & retires code', async () => {
    const s = await setupCustomers()
    const cNone = await accountSession(s.adminCookie, 'anone', 'admin')
    const cView = await accountSession(s.adminCookie, 'aview', 'admin')
    const cMgr = await accountSession(s.adminCookie, 'amgr', 'admin')
    const cPay = await accountSession(s.adminCookie, 'apay', 'admin')

    const affId = await inMain((sql, storage) => {
      const uid = (u: string) => sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', u).one().id
      saveAccess(sql, 1, uid('anone'), { full: false, permissions: [] })
      saveAccess(sql, 1, uid('aview'), { full: false, permissions: ['affiliate.view'] })
      saveAccess(sql, 1, uid('amgr'), { full: false, permissions: ['affiliate.manage'] })
      saveAccess(sql, 1, uid('apay'), { full: false, permissions: ['affiliate.payout'] })
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, autoApprove: true }, ORIGIN, s.now)
      const res = joinAffiliate(storage, s.hashBudi, { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '9876543210', bankOwner: 'Budi Pemilik Rahasia' }, 'ip-b', ORIGIN, s.now)
      if (!('id' in res)) throw new Error('join failed')
      return res.id
    })

    // TC-62 matrix & bank privacy
    expect((await call('/api/admin/shopkit/affiliate', { cookie: cNone })).status).toBe(403)
    expect((await call('/api/admin/shopkit/affiliate', { cookie: cView })).status).toBe(403)
    expect((await call('/api/admin/shopkit/affiliate', { cookie: cMgr })).status).toBe(200)
    expect((await call('/api/admin/shopkit/affiliates', { cookie: cNone })).status).toBe(403)

    for (const [role, cookie, expectFull] of [
      ['view', cView, false],
      ['mgr', cMgr, false],
      ['pay', cPay, true],
      ['admin', s.adminCookie, true],
    ] as const) {
      const listTxt = await (await call('/api/admin/shopkit/affiliates', { cookie })).text()
      expect(listTxt, `list ${role} must never leak full bank`).not.toContain('9876543210')
      expect(listTxt, `list ${role} must never leak bank owner`).not.toContain('Budi Pemilik Rahasia')
      const detRes = await call(`/api/admin/shopkit/affiliates/${affId}`, { cookie })
      expect(detRes.status).toBe(200)
      const detTxt = await detRes.text()
      if (expectFull) {
        expect(detTxt).toContain('9876543210')
        expect(detTxt).toContain('Budi Pemilik Rahasia')
      } else {
        expect(detTxt).not.toContain('9876543210')
        expect(detTxt).not.toContain('Budi Pemilik Rahasia')
      }
    }

    // TC-52: staff-as-customer masked on /akun/afiliasi and refused on mutating endpoints
    const staffPageRes = await call('/akun/afiliasi', { cookie: `shopkit_customer=${s.tokStaffAs}` })
    expect(staffPageRes.status).toBe(200)
    expect(staffPageRes.headers.get('cache-control')).toContain('no-store')
    const staffPageTxt = await staffPageRes.text()
    expect(staffPageTxt).not.toContain('9876543210')
    expect(staffPageTxt).not.toContain('Budi Pemilik Rahasia')
    expect((await call('/api/shopkit/affiliate/join', { method: 'POST', cookie: `shopkit_customer=${s.tokStaffAs}`, body: { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi Pemilik' } })).status).toBe(403)
    expect((await call('/api/shopkit/affiliate/agree', { method: 'POST', cookie: `shopkit_customer=${s.tokStaffAs}`, body: { version: 1 } })).status).toBe(403)
    expect((await call('/api/shopkit/affiliate/payout', { method: 'PUT', cookie: `shopkit_customer=${s.tokStaffAs}`, body: { payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi Pemilik' } })).status).toBe(403)
    // Foreign / unknown answer alike
    expect((await call('/api/admin/shopkit/affiliates/999999', { cookie: s.adminCookie })).status).toBe(404)
    expect(await inMain((sql) => listAffiliates(sql, { status: 'all', q: 'budi@toko.id', page: 1 }, false).items.length)).toBe(1)

    // TC-63: delete customer erases bank account and agreement PII, keeps code retired forever
    const budiCode = await inMain((sql) => {
      const code = sql.exec<{ code: string }>('SELECT code FROM shopkit_affiliates WHERE id = ?', affId).one().code
      expect(deleteCustomer(sql, 'C-AF001')).toEqual({ ok: true })
      const after = sql.exec<{ customer_id: number | null; bank_name: string | null; bank_number: string | null; bank_owner: string | null; agreed_version: number | null; agreed_at: number | null; status: string }>(
        'SELECT customer_id, bank_name, bank_number, bank_owner, agreed_version, agreed_at, status FROM shopkit_affiliates WHERE id = ?', affId,
      ).one()
      expect(after).toEqual({
        customer_id: null, bank_name: null, bank_number: null, bank_owner: null,
        agreed_version: null, agreed_at: null, status: 'stopped',
      })
      expect(sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_affiliate_agreements WHERE affiliate_id = ?', affId).one().n).toBe(0)
      expect(sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_affiliate_retired_codes WHERE code = ?', code).one().n).toBe(1)
      // Terms themselves remain intact
      expect(sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_affiliate_terms').one().n).toBe(1)
      return code
    })
    expect(budiCode).toMatch(/^[A-Z0-9]{8}$/)

    // Migrations check: 0055 runs cleanly on top of released 0.4.0 (0054)
    const migs040 = migrations.filter((m) => m.name !== 'shopkit_0055_affiliates' && m.name !== 'shopkit_0056_order_affiliates' && m.name !== 'shopkit_0057_commissions' && m.name !== 'shopkit_0058_affiliate_payouts')
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      applyMigrations(storage, migs040)
      applyMigrations(storage)
      expect(storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM _migrations WHERE name = 'shopkit_0055_affiliates'").one().n).toBe(1)
    })
  })

  it('M1-M7 repairs: stale termsVersion 409, <=20 rows with 1,000 members, paused Saldo saves, strict stop/restart/re-add, off->404, reason erased, reserved query codes', async () => {
    const s = await setupCustomers()

    // M7: Duitku return, Google sign-in, and extra reserved names (case-insensitive)
    for (const q of ['reference', 'resultcode', 'merchantorderid', 'REFERENCE', 'code', 'state', 'scope', 'error', 'authuser', 'prompt', 'hd', 'type', 'format', 'auto', 'kupon', 'coupon', 'ref', 'preview', 'id']) {
      expect(parseAffiliateSettings({ ...DEFAULT_CFG, queryCode: q }), `expected ${q} refused`).toMatchObject({ errors: { queryCode: expect.any(String) } })
    }

    // M1: page shows v1, staff publishes v2, customer submits termsVersion: 1 -> 409 with exact message & latestTerms v2
    await inMain((sql) => {
      saveAffiliateSettings(sql, 1, DEFAULT_CFG, ORIGIN, s.now)
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, terms: '## Syarat v2\nBaru!' }, ORIGIN, s.now + 1000)
    })
    const staleJoin = await call('/api/shopkit/affiliate/join', {
      method: 'POST', cookie: `shopkit_customer=${s.tokBudi}`,
      body: { agreed: true, termsVersion: 1, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' },
    })
    expect(staleJoin.status).toBe(409)
    expect(await staleJoin.json()).toMatchObject({
      error: 'Syarat baru saja diperbarui. Baca dulu yang baru.',
      latestTerms: { version: 2, body: '## Syarat v2\nBaru!' },
    })

    // M3: payoutMode='both' with Saldo ON, then Saldo switched OFF -> unrelated save & switching program OFF still succeed; changing TO balance/both refused
    await inMain((sql) => {
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, s.now, true)
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, payoutMode: 'both' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      saveBalanceSettings(sql, 1, false, 12, ORIGIN, s.now, true)
      // Existing 'both' stays allowed when saving unrelated field or switching off
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, payoutMode: 'both', name: 'Mitra Baru' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, enabled: false, payoutMode: 'both' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      // Switching back to bank succeeds; trying to switch TO balance/both while Saldo is off is refused
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, enabled: true, payoutMode: 'bank' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      expect(saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, enabled: true, payoutMode: 'balance' }, ORIGIN, s.now)).toMatchObject({ errors: { payoutMode: expect.any(String) } })
    })

    // M4: stop only from active & pending_terms (refused on waiting/rejected/stopped); Jadikan Afiliasi reactivates rejected
    await inMain((sql, storage) => {
      const joined = joinAffiliate(storage, s.hashBudi, { agreed: true, termsVersion: 3, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Budi' }, 'ip-m4', ORIGIN, s.now)
      expect(joined).toMatchObject({ ok: true, status: 'waiting' })
      const budiId = (joined as { id: number }).id
      // Cannot stop waiting
      expect(actAffiliate(sql, 1, budiId, { action: 'stop', reason: 'Stop salah' }, ORIGIN, s.now)).toMatchObject({ status: 409 })
      // Reject -> cannot stop rejected
      expect(actAffiliate(sql, 1, budiId, { action: 'reject', reason: 'Alasan rahasia Budi' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'rejected' })
      expect(actAffiliate(sql, 1, budiId, { action: 'stop', reason: 'Stop salah' }, ORIGIN, s.now)).toMatchObject({ status: 409 })
      // Staff Jadikan Afiliasi on rejected reactivates it (active since terms v2 were already agreed to!)
      expect(addAffiliateByStaff(sql, 1, 'C-AF001', s.now)).toMatchObject({ ok: true, status: 'active' })
      // Stop active -> restart returns active
      expect(actAffiliate(sql, 1, budiId, { action: 'stop', reason: 'Budi menipu' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'stopped' })
      expect(actAffiliate(sql, 1, budiId, { action: 'restart' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'active' })

      // M4 + pending_terms: stop pending_terms -> restart returns pending_terms
      const siti = addAffiliateByStaff(sql, 1, 'C-AF002', s.now) as { id: number; status: string }
      expect(siti.status).toBe('pending_terms')
      expect(actAffiliate(sql, 1, siti.id, { action: 'stop', reason: 'Tunda dulu' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'stopped' })
      expect(actAffiliate(sql, 1, siti.id, { action: 'restart' }, ORIGIN, s.now)).toMatchObject({ ok: true, status: 'pending_terms' })

      // M6: deleteCustomer erases reason
      expect(actAffiliate(sql, 1, budiId, { action: 'stop', reason: 'Budi menipu' }, ORIGIN, s.now)).toMatchObject({ ok: true })
      expect(deleteCustomer(sql, 'C-AF001')).toEqual({ ok: true })
      expect(sql.exec<{ reason: string }>('SELECT reason FROM shopkit_affiliates WHERE id = ?', budiId).one().reason).toBe('')
    })

    // M5: program off -> /akun/afiliasi 404, /akun hides card, all 3 customer APIs return 404 (staff list stays!)
    await inMain((sql) => {
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, enabled: false }, ORIGIN, s.now)
    })
    expect((await call('/akun/afiliasi', { cookie: `shopkit_customer=${s.tokSiti}` })).status).toBe(404)
    expect(await (await call('/akun', { cookie: `shopkit_customer=${s.tokSiti}` })).text()).not.toContain('/akun/afiliasi')
    expect((await call('/api/shopkit/affiliate/join', { method: 'POST', cookie: `shopkit_customer=${s.tokSiti}`, body: { agreed: true, termsVersion: 3, payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Siti' } })).status).toBe(404)
    expect((await call('/api/shopkit/affiliate/agree', { method: 'POST', cookie: `shopkit_customer=${s.tokSiti}`, body: { version: 3 } })).status).toBe(404)
    expect((await call('/api/shopkit/affiliate/payout', { method: 'PUT', cookie: `shopkit_customer=${s.tokSiti}`, body: { payoutMethod: 'bank', bankName: 'BCA', bankNumber: '1234567890', bankOwner: 'Siti' } })).status).toBe(404)
    expect((await call('/api/admin/shopkit/affiliates', { cookie: s.adminCookie })).status).toBe(200)

    // M2: 1,000 members -> customer pages and code check read <= 20 rows (no count(*), no upper(code) scan)
    await inMain((sql) => {
      saveAffiliateSettings(sql, 1, { ...DEFAULT_CFG, enabled: true }, ORIGIN, s.now)
      sql.exec(
        `WITH RECURSIVE cnt(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM cnt WHERE i < 1000)
         INSERT INTO shopkit_affiliates (code, status, payout_method, reason, created_at, updated_at)
         SELECT 'SEED' || printf('%05d', i), 'active', 'bank', '', ?, ? FROM cnt`,
        s.now, s.now,
      )
    })
    const costs = await inMain((sql) => {
      const m1 = measure(sql, () => affiliateSettings(sql))
      const mGuestSignup = measure(sql, () => affiliateSignupPage(sql, null))
      const mAkunSummary = measure(sql, () => affiliateSummary(sql, s.hashSiti))
      const mSignup = measure(sql, () => storeAffiliateView(sql, s.hashSiti))
      const mAct = measure(sql, () => actAffiliate(sql, 1, 2, { action: 'code', code: 'NEWSITI1' }, ORIGIN, s.now))
      return {
        adminSettingsRead: m1.read,
        guestSignupRead: mGuestSignup.read,
        akunSummaryRead: mAkunSummary.read,
        customerViewRead: mSignup.read,
        codeChangeRead: mAct.read,
      }
    })
    console.info('AFF_1000_COSTS', JSON.stringify(costs))
    expect(costs.guestSignupRead).toBeLessThanOrEqual(20)
    expect(costs.akunSummaryRead).toBeLessThanOrEqual(20)
    expect(costs.customerViewRead).toBeLessThanOrEqual(20)
    expect(costs.codeChangeRead).toBeLessThanOrEqual(20)
    expect(await (await call('/daftar-afiliasi')).status).toBe(200)
  })
})

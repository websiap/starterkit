// Paket B Stage 3 (16l): Whose order — link parameter, consent, coupon splitting, own purchase privacy,
// reseller switch, admin visibility, deletion, cost. Tests: TC-53..TC-57 (script logic), TC-68.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { putSetting } from '@/features/settings/server'
import { applyMigrations } from '@/server/migrations'
import type { DiscountInput } from './discount-form'
import type { AdminOrder, CheckoutPreview, OrderCreated, StoreInvoice } from './order'
import { BUYER, readyStore } from './order.sample'
const outbox = () => inMain((sql) => sql.exec<{ to_address: string; ref: string; text_body: string }>('SELECT to_address, ref, text_body FROM mail_outbox ORDER BY id').toArray())
import { inMain, restored } from './po.sample'
import { createOrder, reportPayment } from './orders'
import { paymentAction, shippingAction } from './order-admin'
import { dayIn } from './report'
import { buildCheckoutLink, parseCheckoutLink } from './checkout-link'
import { AFFILIATE_STORAGE_KEY, affiliateHeadScript, mergeAffiliateClicks, normalizePhoneId, parseAffiliateClicks } from './affiliate-contract'
import { dayOf } from './po.sample'
import type { GeneralSettings } from './contract'
import type { PoPeriod } from './po'
import { CHOICE_KEY, choiceText } from './tracking'

const TERMS = 'Syarat afiliasi versi 1.'
const DEFAULT_SETTINGS = {
  enabled: true,
  queryCode: 'affiliate',
  separator: '-' as '-' | '_' | '.',
  name: 'Program Afiliasi',
  days: 30,
  rate: 10,
  countReseller: false,
  minPayout: 50_000,
  payoutDay: 0,
  payoutMode: 'bank' as const,
  signupOpen: true,
  autoApprove: true,
  terms: TERMS,
}

let admin = ''
let store: Awaited<ReturnType<typeof readyStore>>

const adminCall = (path: string, method = 'GET', body?: unknown, cookie = admin) =>
  call(`/api/admin/shopkit/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })

const saveAffSettings = async (patch: Partial<typeof DEFAULT_SETTINGS> = {}) => {
  const r = await adminCall('affiliate', 'PUT', { ...DEFAULT_SETTINGS, ...patch })
  expect(r.status).toBe(200)
  return r.json()
}

const makeDiscount = async (patch: Partial<DiscountInput> = {}) => {
  const body: DiscountInput = {
    name: 'Diskon Afiliasi',
    type: 'amount',
    value: 5_000,
    maxAmount: null,
    freeProduct: null,
    minTotal: null,
    minQty: null,
    payment: null,
    customerIds: [],
    groupIds: [],
    productIds: [],
    catalogIds: [],
    categoryIds: [],
    startsAt: null,
    endsAt: null,
    code: 'HEMAT',
    maxUses: null,
    maxPerCustomer: null,
    stackable: true,
    active: true,
    affiliate: false,
    tags: [],
    notes: '',
    ...patch,
  }
  const r = await adminCall('discounts', 'POST', body)
  return { status: r.status, body: await r.json<Record<string, unknown>>() }
}

const signupAndJoin = async (
  name: string,
  email: string,
  phone: string,
  bankNumber = '1234567890',
) => {
  const su = await call('/api/shopkit/account/signup', {
    method: 'POST',
    body: { name, email, password: 'Password123!', phone },
  })
  expect(su.status).toBe(201)
  const cookie = su.headers.get('Set-Cookie')!.split(';')[0]!
  const join = await call('/api/shopkit/affiliate/join', {
    method: 'POST',
    cookie,
    body: {
      payoutMethod: 'bank',
      bankName: 'BCA',
      bankNumber,
      bankOwner: name,
      agreed: true,
      termsVersion: 1,
    },
  })
  expect(join.status).toBe(200)
  const data = await join.json<{ code: string; status: string }>()
  return { cookie, code: data.code, status: data.status }
}

const preview = async (
  opts: { coupon?: string; email?: string; cookie?: string; district?: string; qty?: number } = {},
) => {
  const r = await call('/api/shopkit/checkout/preview', {
    method: 'POST',
    cookie: opts.cookie,
    body: {
      lines: [{ code: store.product.code, combo: [], qty: opts.qty ?? 1 }],
      district: opts.district ?? BUYER.district,
      shipping: `courier:${store.courier.id}`,
      payment: 'transfer',
      coupon: opts.coupon ?? '',
      email: opts.email ?? BUYER.email,
    },
  })
  return { status: r.status, body: await r.json<CheckoutPreview>() }
}

const checkout = async (
  opts: {
    coupon?: string
    email?: string
    phone?: string
    name?: string
    cookie?: string
    affiliateClicks?: unknown
    checkoutKey?: string
    ip?: string
    expectedTotal?: number
  } = {},
) => {
  const pv = await preview({ coupon: opts.coupon, email: opts.email, cookie: opts.cookie })
  const discount = pv.body.discounts.products + pv.body.discounts.shipping
  const total = opts.expectedTotal ?? pv.body.cart.subtotal - discount + store.courier.rates[0]!.price
  const r = await call('/api/shopkit/checkout', {
    method: 'POST',
    cookie: opts.cookie,
    ip: opts.ip ?? '203.0.113.55',
    body: {
      ...BUYER,
      name: opts.name ?? BUYER.name,
      email: opts.email ?? BUYER.email,
      phone: opts.phone ?? BUYER.phone,
      lines: [{ code: store.product.code, combo: [], qty: 1 }],
      shipping: `courier:${store.courier.id}`,
      payment: 'transfer',
      expectedTotal: total,
      coupon: opts.coupon ?? '',
      ...(opts.checkoutKey ? { checkoutKey: opts.checkoutKey } : {}),
      ...(opts.affiliateClicks !== undefined ? { affiliateClicks: opts.affiliateClicks } : {}),
    },
  })
  return { status: r.status, body: await r.json<OrderCreated & { errors?: Record<string, string>; error?: string }>() }
}

const orderAffRow = (number: string) =>
  inMain((sql) =>
    sql
      .exec<{
        code: string
        rate: number
        source: string
        coupon_code: string | null
        no_commission_reason: string | null
      }>(
        `SELECT a.code, oa.rate, oa.source, oa.coupon_code, oa.no_commission_reason
         FROM shopkit_order_affiliates oa
         JOIN shopkit_orders o ON o.id = oa.order_id
         JOIN shopkit_affiliates a ON a.id = oa.affiliate_id
         WHERE o.number = ?`,
        number,
      )
      .toArray()[0] ?? null,
  )

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  store = await readyStore(admin, 200)
})

describe('16l: pure helpers (phone, untrusted clicks, head script)', () => {
  it('normalizes Indonesian phone formats identically', () => {
    expect(normalizePhoneId('0812-3456-7890')).toBe('081234567890')
    expect(normalizePhoneId('+62 812 3456 7890')).toBe('081234567890')
    expect(normalizePhoneId('6281234567890')).toBe('081234567890')
    expect(normalizePhoneId('+62-0812-3456-7890')).toBe('081234567890')
    expect(normalizePhoneId('81234567890')).toBe('081234567890')
    expect(normalizePhoneId('')).toBe('')
  })

  it('treats browser affiliate clicks as untrusted, clamps future times, keeps at most 3', () => {
    const now = 1_700_000_000_000
    expect(parseAffiliateClicks(null, now)).toEqual([])
    expect(parseAffiliateClicks('ABC', now)).toEqual([])
    expect(
      parseAffiliateClicks(
        [
          { code: 'x', at: now }, // too short
          { code: 'bad-code', at: now }, // separator not allowed
          { code: 'one', at: now - 5_000 },
          { code: 'two', at: now + 999_999 }, // future clamped to now
          { code: 'THREE', at: now - 1_000 },
          { code: 'FOUR', at: now - 500 },
        ],
        now,
      ),
    ).toEqual([
      { code: 'THREE', at: now - 1_000 },
      { code: 'FOUR', at: now - 500 },
      { code: 'TWO', at: now },
    ])

    // N1: mergeAffiliateClicks deduplicates keeping latest time, then keeps last 3 BY TIME (not position)
    expect(
      mergeAffiliateClicks(
        [
          { c: 'OLD1', t: now - 40_000 },
          { c: 'NEWEST', t: now - 1_000 },
          { c: 'MID1', t: now - 20_000 },
        ],
        [
          { c: 'OLD2', t: now - 30_000 },
          { c: 'MID2', t: now - 10_000 },
          { c: 'MID1', t: now - 5_000 }, // newer duplicate of MID1
        ],
        now,
      ),
    ).toEqual([
      { code: 'MID2', at: now - 10_000 },
      { code: 'MID1', at: now - 5_000 },
      { code: 'NEWEST', at: now - 1_000 },
    ])
  })

  it('head script strips query param preserving other params & hash, handles Tolak and broken/closed storage', () => {
    function runScript(
      queryCode: string,
      url: string,
      opts: {
        local?: Record<string, string>
        session?: Record<string, string>
        throwStorage?: boolean
      } = {},
    ) {
      const local = new Map(Object.entries(opts.local ?? {}))
      const session = new Map(Object.entries(opts.session ?? {}))
      const makeStore = (m: Map<string, string>) => ({
        getItem: (k: string) => {
          if (opts.throwStorage) throw new Error('SecurityError')
          return m.get(k) ?? null
        },
        setItem: (k: string, v: string) => {
          if (opts.throwStorage) throw new Error('SecurityError')
          m.set(k, v)
        },
        removeItem: (k: string) => {
          if (opts.throwStorage) throw new Error('SecurityError')
          m.delete(k)
        },
      })
      const parsed = new URL(url)
      const loc = { pathname: parsed.pathname, search: parsed.search, hash: parsed.hash }
      const replaced: string[] = []
      const hist = {
        state: { keep: 1 },
        replaceState: (_s: unknown, _t: string, next: string) => {
          replaced.push(next)
          const u = new URL(next, parsed.origin)
          loc.pathname = u.pathname
          loc.search = u.search
          loc.hash = u.hash
        },
      }
      const fn = new Function(
        'location',
        'history',
        'localStorage',
        'sessionStorage',
        affiliateHeadScript(queryCode),
      )
      fn(loc, hist, makeStore(local), makeStore(session))
      return { replaced, loc, local: Object.fromEntries(local), session: Object.fromEntries(session) }
    }

    // Preserves ?p[0][id]=, ?d=, ?utm_source=, ?s=, and #hash verbatim
    const r1 = runScript(
      'affiliate',
      'https://toko.test/checkout/new?p[0][id]=P-1&d=HEMAT&utm_source=ig&affiliate=rina27#top',
    )
    expect(r1.replaced).toEqual(['/checkout/new?p[0][id]=P-1&d=HEMAT&utm_source=ig#top'])
    const saved1 = JSON.parse(r1.local[AFFILIATE_STORAGE_KEY]!) as { c: string; t: number }[]
    expect(saved1).toHaveLength(1)
    expect(saved1[0]!.c).toBe('RINA27')
    // N1: always written to sessionStorage too so pressing Tolak on this page keeps this visit's code
    const sess1 = JSON.parse(r1.session[AFFILIATE_STORAGE_KEY]!) as { c: string; t: number }[]
    expect(sess1).toHaveLength(1)
    expect(sess1[0]!.c).toBe('RINA27')

    // Deduplicates and keeps last 3
    const existing = JSON.stringify([
      { c: 'AAA', t: 1 },
      { c: 'BBB', t: 2 },
      { c: 'CCC', t: 3 },
    ])
    const r2 = runScript('affiliate', 'https://toko.test/?affiliate=ddd', {
      local: { [AFFILIATE_STORAGE_KEY]: existing },
    })
    expect((JSON.parse(r2.local[AFFILIATE_STORAGE_KEY]!) as { c: string }[]).map((x) => x.c)).toEqual([
      'BBB',
      'CCC',
      'DDD',
    ])

    // Tolak earlier: removes localStorage and stores in sessionStorage
    const r3 = runScript('affiliate', 'https://toko.test/produk/kaos?affiliate=budi1', {
      local: {
        [CHOICE_KEY]: choiceText('no', Date.now()),
        [AFFILIATE_STORAGE_KEY]: existing,
      },
    })
    expect(r3.local[AFFILIATE_STORAGE_KEY]).toBeUndefined()
    expect((JSON.parse(r3.session[AFFILIATE_STORAGE_KEY]!) as { c: string }[]).map((x) => x.c)).toEqual([
      'BUDI1',
    ])
    expect(r3.replaced).toEqual(['/produk/kaos'])

    // Storage refused and broken JSON never throw, still strip param
    const r4 = runScript('mitra', 'https://toko.test/invoice/TB-1?s=secret99&MITRA=rina27#bayar', {
      throwStorage: true,
    })
    expect(r4.replaced).toEqual(['/invoice/TB-1?s=secret99#bayar'])

    const r5 = runScript('affiliate', 'https://toko.test/?affiliate=rina27', {
      local: { [CHOICE_KEY]: '{broken', [AFFILIATE_STORAGE_KEY]: '{broken' },
    })
    expect((JSON.parse(r5.local[AFFILIATE_STORAGE_KEY]!) as { c: string }[]).map((x) => x.c)).toEqual([
      'RINA27',
    ])
  })
})

describe('16l: TC-53 HTML, cache headers, redirects, and cache invalidation', () => {
  it('TC-53: HTML and Cache-Control match with and without affiliate param; off has no script; queryCode change clears cache', async () => {
    // Off: no affiliate script anywhere
    const offRes = await call('/produk/kaos')
    const offHtml = await offRes.text()
    expect(offRes.status).toBe(200)
    expect(offHtml).not.toContain('shopkit.afiliasi')

    // On: identical HTML and Cache-Control with and without ?affiliate=KODE
    await saveAffSettings({ queryCode: 'mitra' })
    const rPlain = await call('/produk/kaos')
    const rAff = await call('/produk/kaos?mitra=RINA2027')
    const [hPlain, hAff] = [await rPlain.text(), await rAff.text()]
    expect(rPlain.status).toBe(200)
    expect(rAff.status).toBe(200)
    expect(hAff).toBe(hPlain)
    expect(rAff.headers.get('Cache-Control')).toBe(rPlain.headers.get('Cache-Control'))
    expect(rPlain.headers.get('Cache-Control')).toBe('public, max-age=60, stale-while-revalidate=300')
    expect(hPlain).toContain('var q="mitra"')
    expect(hPlain).not.toContain('RINA2027')

    // Head script sits strictly before tracking script
    const headIdx = hPlain.indexOf('shopkit.afiliasi')
    const mainIdx = hPlain.indexOf('site/main.tsx')
    expect(headIdx).toBeGreaterThan(-1)
    expect(headIdx).toBeLessThan(mainIdx)

    // Changing queryCode invalidates storefront cache immediately
    await saveAffSettings({ queryCode: 'ref_id' })
    const hUpdated = await (await call('/produk/kaos')).text()
    expect(hUpdated).toContain('var q="ref_id"')

    // /product/[slug] 301 preserves query string
    const redir = await call('/product/kaos?ref_id=RINA2027&utm_source=wa')
    expect(redir.status).toBe(301)
    expect(redir.headers.get('Location')).toBe('/produk/kaos?ref_id=RINA2027&utm_source=wa')
  })
})

describe('16l: TC-54 attribution, TC-55 coupons, TC-56 own purchase, TC-68 privacy', () => {
  it('TC-54: last active click within Masa Aktif wins; inactive/unknown/future/malformed ignored; idempotent checkoutKey; drafts/PO skip', async () => {
    await saveAffSettings({ days: 30, rate: 12.5, autoApprove: true })
    const rina = await signupAndJoin('Rina', 'rina@example.com', '081211111111', '1111111111')
    const budi = await signupAndJoin('Budi', 'budi@example.com', '081222222222', '2222222222')
    const sari = await signupAndJoin('Sari', 'sari@example.com', '081233333333', '3333333333')
    // Stop Sari
    expect((await adminCall(`affiliates/${await inMain((s) => s.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE code = ?', sari.code).one().id)}`, 'POST', { action: 'stop', reason: 'Berhenti dulu' })).status).toBe(200)

    const now = Date.now()
    const day = 86_400_000

    // Stopped Sari after active Rina does not push Rina out; unknown after Rina does not push Rina out
    const o1 = await checkout({
      affiliateClicks: [
        { code: rina.code, at: now - 29 * day },
        { code: 'TIDAKADA', at: now - 1000 },
        { code: sari.code, at: now - 500 },
      ],
      checkoutKey: 'key-tc54-order-1',
    })
    expect(o1.status).toBe(201)
    expect(await orderAffRow(o1.body.number)).toEqual({
      code: rina.code,
      rate: 12.5,
      source: 'link',
      coupon_code: null,
      no_commission_reason: null,
    })

    // Retried checkoutKey returns same order and keeps 1 row
    const o1Retry = await checkout({
      affiliateClicks: [{ code: budi.code, at: now }],
      checkoutKey: 'key-tc54-order-1',
    })
    expect(o1Retry.status).toBe(201)
    expect(o1Retry.body.number).toBe(o1.body.number)
    expect((await orderAffRow(o1.body.number))?.code).toBe(rina.code)

    // 1 second before vs 1 second after Masa Aktif end
    const oBefore = await checkout({
      affiliateClicks: [{ code: budi.code, at: now - 30 * day + 2_000 }],
      ip: '203.0.113.56',
    })
    expect((await orderAffRow(oBefore.body.number))?.code).toBe(budi.code)

    const oAfter = await checkout({
      affiliateClicks: [{ code: budi.code, at: now - 30 * day - 1_000 }],
      ip: '203.0.113.57',
    })
    expect(oAfter.status).toBe(201)
    expect(await orderAffRow(oAfter.body.number)).toBeNull()

    // Bad affiliate list never stops a sale
    const oBad = await checkout({
      affiliateClicks: { broken: true },
      ip: '203.0.113.58',
    })
    expect(oBad.status).toBe(201)
    expect(await orderAffRow(oBad.body.number)).toBeNull()

    // Drafts finalized by staff never get an affiliate row
    const draft = await (await adminCall(`orders/${o1.body.number}/duplicate`, 'POST', {})).json<{ number: string }>()
    const final = await adminCall(`drafts/${draft.number}/finalize`, 'POST', { email: '', phone: '081322221111', reduceStock: false })
    expect(final.status).toBe(201)
    const finalNum = (await final.json<{ number: string }>()).number
    expect(await orderAffRow(finalNum)).toBeNull()

    // Backup/restore preserves shopkit_order_affiliates
    const savedAff = await restored((sql) =>
      sql.exec('SELECT affiliate_id, rate, source FROM shopkit_order_affiliates').toArray(),
    )
    expect(savedAff.length).toBeGreaterThanOrEqual(2)
  })

  it('TC-55: exact match wins; last separator splits; affiliate needs code; hidden from choices; off refuses; coupon beats link; max len 51', async () => {
    await saveAffSettings({ separator: '-', autoApprove: true })
    const rina = await signupAndJoin('Rina', 'rina@example.com', '081211111111', '1111111111')
    const budi = await signupAndJoin('Budi', 'budi@example.com', '081222222222', '2222222222')

    // Affiliate tick without Kode Kupon refused
    const noCode = await makeDiscount({ code: '', affiliate: true })
    expect(noCode.status).toBe(422)

    // Base affiliate coupon containing separator (HEMAT-PRO), plus ordinary exact coupon (HEMAT-PRO-EXACT)
    expect((await makeDiscount({ name: 'Aff HEMAT', code: 'HEMAT', value: 5_000, affiliate: true, maxUses: 1 })).status).toBe(201)
    expect((await makeDiscount({ name: 'Aff PRO', code: 'HEMAT-PRO', value: 7_000, affiliate: true })).status).toBe(201)
    expect((await makeDiscount({ name: 'Ordinary Exact', code: `HEMAT-${rina.code}`, value: 9_000, affiliate: false })).status).toBe(201)

    // Max length 51 (30 + 1 + 20)
    const longBase = 'A'.repeat(30)
    const longAff = await signupAndJoin('Long', 'long@example.com', '081299999999', '9999999999')
    const longCode = 'B'.repeat(20)
    expect((await adminCall(`affiliates/${await inMain((s) => s.exec<{ id: number }>('SELECT id FROM shopkit_affiliates WHERE code = ?', longAff.code).one().id)}`, 'POST', { action: 'code', code: longCode })).status).toBe(200)
    expect((await makeDiscount({ name: 'Long', code: longBase, value: 4_000, affiliate: true })).status).toBe(201)
    const fullLong = `${longBase}-${longCode}`
    expect(fullLong.length).toBe(51)
    const builtLink = buildCheckoutLink('https://toko.test', [{ code: store.product.code, combo: [], qty: 1 }], fullLong)
    expect(parseCheckoutLink(new URL(builtLink).search).coupon).toBe(fullLong)
    const pvLong = await preview({ coupon: fullLong })
    expect(pvLong.body.discounts.coupon).toEqual({ code: fullLong, error: null })
    expect(pvLong.body.discounts.products).toBe(4_000)

    // Never offered in couponChoices
    const pvEmpty = await preview()
    expect(pvEmpty.body.coupons.map((c) => c.code)).toEqual([`HEMAT-${rina.code}`])

    // Exact ordinary coupon beats split
    const pvExact = await preview({ coupon: `hemat-${rina.code.toLowerCase()}` })
    expect(pvExact.body.discounts.products).toBe(9_000)

    // Bare affiliate coupon refused
    const pvBare = await preview({ coupon: 'HEMAT' })
    expect(pvBare.body.discounts.coupon?.error).toBe('Kupon ini dipakai bersama kode afiliasi.')

    // Unknown or stopped affiliate code refused
    const pvUnknown = await preview({ coupon: 'HEMAT-NOPE' })
    expect(pvUnknown.body.discounts.coupon?.error).toBe('Kode afiliasi tidak ditemukan.')

    // Last separator splits HEMAT-PRO-BUDI -> base HEMAT-PRO, aff BUDI
    const pvSplit = await preview({ coupon: `hemat-pro-${budi.code.toLowerCase()}` })
    expect(pvSplit.body.discounts.products).toBe(7_000)
    expect(pvSplit.body.discounts.coupon).toEqual({ code: `HEMAT-PRO-${budi.code}`, error: null })

    // Coupon beats link click (use a buyer email/phone distinct from Budi so this is not an own purchase)
    const oBeat = await checkout({
      email: 'pembeli@example.com',
      phone: '089911112222',
      coupon: `HEMAT-${budi.code}`,
      affiliateClicks: [{ code: rina.code, at: Date.now() }],
    })
    expect(oBeat.status).toBe(201)
    expect(await orderAffRow(oBeat.body.number)).toEqual({
      code: budi.code,
      rate: 10,
      source: 'coupon',
      coupon_code: `HEMAT-${budi.code}`,
      no_commission_reason: null,
    })

    // maxUses counts over ALL affiliates (HEMAT has maxUses=1, already used by Budi)
    const pvMax = await preview({ coupon: `HEMAT-${longCode}` })
    expect(pvMax.body.discounts.coupon?.error).toBe('Kuota kupon ini sudah habis.')

    // maxPerCustomer counts over ALL affiliates too (different affiliate code still blocked)
    expect((await makeDiscount({ name: 'Once', code: 'SEKALI', value: 3_000, affiliate: true, maxPerCustomer: 1 })).status).toBe(201)
    const oOnce = await checkout({
      email: 'satu@example.com',
      phone: '089933334444',
      coupon: `SEKALI-${rina.code}`,
      ip: '203.0.113.59',
    })
    expect(oOnce.status).toBe(201)
    expect((await preview({ email: 'satu@example.com', coupon: `SEKALI-${budi.code}` })).body.discounts.coupon?.error).toBe('Kamu sudah memakai kupon ini.')

    // Other separators (_ and .)
    await saveAffSettings({ separator: '_' })
    expect((await preview({ coupon: `HEMAT-PRO_${budi.code}` })).body.discounts.products).toBe(7_000)
    await saveAffSettings({ separator: '.' })
    expect((await preview({ coupon: `HEMAT-PRO.${budi.code}` })).body.discounts.products).toBe(7_000)
    await saveAffSettings({ separator: '-' })

    // Program off: affiliate coupon never becomes ordinary; combined text answers unknown
    await saveAffSettings({ enabled: false })
    expect((await preview({ coupon: 'HEMAT' })).body.discounts.coupon?.error).toBe('Kode kupon tidak ditemukan.')
    expect((await preview({ coupon: `HEMAT-${budi.code}` })).body.discounts.coupon?.error).toBe('Kode kupon tidak ditemukan.')
  })

  it('TC-56 & TC-68: own purchase rules, privacy of typed email/phone, reseller switch, admin visibility, deletion', async () => {
    await saveAffSettings({ countReseller: false, autoApprove: true })
    const rina = await signupAndJoin('Rina Wati', 'rina@example.com', '0812-3456-7890', '1111111111')
    const budi = await signupAndJoin('Budi Santoso', 'budi@example.com', '0812-9999-8888', '2222222222')
    expect((await makeDiscount({ name: 'Aff', code: 'AFF', value: 5_000, affiliate: true })).status).toBe(201)

    // Signed in as Rina: own coupon refused; own link skipped (older Budi still counts)
    const pvOwn = await preview({ coupon: `AFF-${rina.code}`, cookie: rina.cookie })
    expect(pvOwn.body.discounts.coupon?.error).toBe('Kode afiliasimu sendiri tidak bisa dipakai.')
    const oOwnLink = await checkout({
      cookie: rina.cookie,
      email: 'rina@example.com',
      phone: '081234567890',
      affiliateClicks: [
        { code: budi.code, at: Date.now() - 5_000 },
        { code: rina.code, at: Date.now() },
      ],
      ip: '203.0.113.60',
    })
    expect(oOwnLink.status).toBe(201)
    expect((await orderAffRow(oOwnLink.body.number))?.code).toBe(budi.code)

    // TC-68: Guest with Rina's email (mixed case) or phone (+62/62/08 with dashes/spaces) equals stranger
    const strangerPv = await preview({ coupon: `AFF-${rina.code}`, email: 'stranger@example.com' })
    const rinaEmailPv = await preview({ coupon: `AFF-${rina.code}`, email: 'RINA@EXAMPLE.COM' })
    expect(rinaEmailPv.status).toBe(strangerPv.status)
    expect(rinaEmailPv.body).toEqual(strangerPv.body)

    const oStranger = await checkout({
      coupon: `AFF-${rina.code}`,
      email: 'stranger@example.com',
      phone: '089900001111',
      ip: '203.0.113.61',
    })
    const oRinaEmail = await checkout({
      coupon: `AFF-${rina.code}`,
      email: 'RINA@EXAMPLE.COM',
      phone: '089900002222',
      ip: '203.0.113.62',
    })
    const oRinaPhone = await checkout({
      coupon: `AFF-${rina.code}`,
      email: 'other@example.com',
      phone: '+62 812-3456-7890',
      ip: '203.0.113.63',
    })
    const oRinaPhone62 = await checkout({
      coupon: `AFF-${rina.code}`,
      email: 'other2@example.com',
      phone: '6281234567890',
      ip: '203.0.113.66',
    })
    expect(oRinaEmail.status).toBe(oStranger.status)
    expect(oRinaPhone.status).toBe(oStranger.status)
    expect(oRinaPhone62.status).toBe(oStranger.status)
    expect(await orderAffRow(oStranger.body.number)).toMatchObject({ code: rina.code, no_commission_reason: null })
    expect(await orderAffRow(oRinaEmail.body.number)).toMatchObject({ code: rina.code, no_commission_reason: 'own_purchase' })
    expect(await orderAffRow(oRinaPhone.body.number)).toMatchObject({ code: rina.code, no_commission_reason: 'own_purchase' })
    expect(await orderAffRow(oRinaPhone62.body.number)).toMatchObject({ code: rina.code, no_commission_reason: 'own_purchase' })

    // Invoice and buyer email never mention affiliate (except typed coupon text), and match stranger's byte-for-field
    const invStranger = await (await call(`/api/shopkit/invoice/${oStranger.body.number}?s=${oStranger.body.secret}`)).json<StoreInvoice>()
    const invRinaEmail = await (await call(`/api/shopkit/invoice/${oRinaEmail.body.number}?s=${oRinaEmail.body.secret}`)).json<StoreInvoice>()
    const normalizeInv = (inv: StoreInvoice) => {
      const { number: _n, createdAt: _c, expiresAt: _e, email: _em, phone: _p, uniqueCode: _u, total: _t, amountDue: _ad, ...rest } = inv
      expect(_ad).toBe(_t)
      return rest
    }
    expect(normalizeInv(invRinaEmail)).toEqual(normalizeInv(invStranger))
    expect(JSON.stringify(invRinaEmail)).not.toMatch(/afiliasi|Pembelian sendiri|Rina Wati/i)
    expect(invRinaEmail.discounts[0]?.code).toBe(`AFF-${rina.code}`)
    const mails = await outbox()
    const mRina = mails.find((m) => m.ref.includes(oRinaEmail.body.number) && m.ref.includes('order_invoice'))
    expect(mRina?.text_body ?? '').not.toMatch(/afiliasi|Pembelian sendiri|Rina Wati/i)

    // Reseller follows countReseller switch
    const grp = await (await adminCall('resellers', 'POST', { name: 'Agen', notes: '' })).json<{ id: number }>()
    const resSu = await call('/api/shopkit/account/signup', {
      method: 'POST',
      body: { name: 'Agen 1', email: 'agen@example.com', password: 'Password123!', phone: '081311112222' },
    })
    const resCookie = resSu.headers.get('Set-Cookie')!.split(';')[0]!
    await inMain((sql) => sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE email = ?', grp.id, 'agen@example.com'))
    const oResOff = await checkout({
      cookie: resCookie,
      email: 'agen@example.com',
      phone: '081311112222',
      affiliateClicks: [{ code: rina.code, at: Date.now() }],
      ip: '203.0.113.64',
    })
    expect((await orderAffRow(oResOff.body.number))?.no_commission_reason).toBe('reseller')
    await saveAffSettings({ countReseller: true })
    const oResOn = await checkout({
      cookie: resCookie,
      email: 'agen@example.com',
      phone: '081311112222',
      affiliateClicks: [{ code: rina.code, at: Date.now() }],
      ip: '203.0.113.65',
    })
    expect((await orderAffRow(oResOn.body.number))?.no_commission_reason).toBeNull()

    // Admin detail visibility: affiliate.view required
    const fullOrd = await (await adminCall(`orders/${oRinaEmail.body.number}`)).json<AdminOrder>()
    expect(fullOrd.affiliate).toEqual({
      code: rina.code,
      name: 'Rina Wati',
      customerCode: expect.any(String),
      rate: 10,
      source: 'coupon',
      couponCode: `AFF-${rina.code}`,
      noCommissionReason: 'own_purchase',
    })
    // Staff without affiliate.view gets no `affiliate` key at all
    const staffCookie = await accountSession(admin, 'cs1', 'admin')
    const staffList = await (await adminCall('staff')).json<{ id: number; self: boolean }[]>()
    const staffId = staffList.find((m) => !m.self)!.id
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['order.view'] })).status).toBe(200)
    const limitedOrd = await (await adminCall(`orders/${oRinaEmail.body.number}`, 'GET', undefined, staffCookie)).json<Record<string, unknown>>()
    expect('affiliate' in limitedOrd).toBe(false)

    // With affiliate.view, staff sees the affiliate block
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['order.view', 'affiliate.view'] })).status).toBe(200)
    const affOrd = await (await adminCall(`orders/${oRinaEmail.body.number}`, 'GET', undefined, staffCookie)).json<AdminOrder>()
    expect(affOrd.affiliate?.code).toBe(rina.code)

    // Delete Rina's customer account: blocked by TC-63 while waiting commissions exist, allowed once refused
    const rinaCustCode = fullOrd.affiliate!.customerCode!
    expect((await adminCall(`customers/${rinaCustCode}`, 'DELETE')).status).toBe(409)
    const waitingOrderIds = await inMain((sql) =>
      sql.exec<{ order_id: number }>(
        "SELECT mc.order_id FROM shopkit_commissions mc JOIN shopkit_affiliates a ON a.id = mc.affiliate_id WHERE a.code = ? AND mc.state IN ('waiting_payment', 'pending', 'ready')",
        rina.code,
      ).toArray().map((r) => r.order_id),
    )
    for (const oid of waitingOrderIds) {
      expect((await adminCall(`commissions/${oid}/refuse`, 'POST', { reason: 'Uji hapus akun pelanggan' })).status).toBe(200)
    }
    expect((await adminCall(`customers/${rinaCustCode}`, 'DELETE')).status).toBe(200)
    const afterDel = await (await adminCall(`orders/${oRinaEmail.body.number}`)).json<AdminOrder>()
    expect(afterDel.affiliate?.name).toBeNull()
    expect(afterDel.affiliate?.code).toBe(rina.code)
  })
})

describe('16l: cost (Free Plan)', () => {
  const measureRows = <T,>(sql: SqlStorage, fn: () => T): { result: T; read: number; written: number } => {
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
      ;(sql as unknown as { exec: typeof orig }).exec = orig
    }
  }

  it('measures lifecycle with affiliates off (112/67), on without code (<= +2 read, +0 written), and on with code', async () => {
    const t0 = Date.parse('2027-02-10T03:00:00Z')
    const runLifecycle = (mode: 'off' | 'on-none' | 'on-link' | 'on-coupon') =>
      runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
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
        if (mode !== 'off') {
          putSetting(sql, 'shopkit.affiliate', true, 1)
          sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (2, 'C-AFF1', 'Rina', 'Mitra', 'rina@example.com', '081299990000', 0, 'login', ?, ?)", t0, t0)
          sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 2, 'RINA2027', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)
          if (mode === 'on-coupon') {
            sql.exec("INSERT INTO shopkit_discounts (id, public_id, name, type, value, code, stackable, active, affiliate, created_at, updated_at) VALUES (1, 'I-AFF01', 'Aff', 'amount', 5000, 'HEMAT', 1, 1, 1, ?, ?)", t0, t0)
          }
        }
        const c1 = measureRows(sql, () => createOrder(storage, {
          email: 'budi@example.com', name: 'Budi Uji', phone: '081234567890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
          dropshipper: null, note: '', newsletter: false,
          coupon: mode === 'on-coupon' ? 'HEMAT-RINA2027' : '',
          ...(mode === 'on-link' ? { affiliateClicks: [{ code: 'RINA2027', at: t0 }] } : {}),
          lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
          shipping: 'courier:1', payment: 'transfer', expectedTotal: mode === 'on-coupon' ? 55_000 : 60_000,
        }, 'ip:203.0.113.10', h, null, t0))
        if (!('created' in c1.result)) throw new Error('order failed: ' + JSON.stringify(c1.result))
        const { number, secret } = c1.result.created
        const total = sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', number).one().total
        const c2 = measureRows(sql, () => reportPayment(storage, number, secret, { transferDate: dayIn(t0, 'Asia/Jakarta'), accountId: 1, fromBank: 'BCA', fromName: 'Budi Uji', amount: total }, 'media/p.png', 'ip:203.0.113.10', null))
        const c3 = measureRows(sql, () => paymentAction(storage, 1, number, { action: 'paid' }, null))
        const c4 = measureRows(sql, () => shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'R1', items: null }, null))
        const c5 = measureRows(sql, () => shippingAction(storage, 1, number, { action: 'delivered' }, null))
        return { read: c1.read + c2.read + c3.read + c4.read + c5.read, written: c1.written + c2.written + c3.written + c4.written + c5.written }
      })

    const offCost = await runLifecycle('off')
    const onNoCode = await runLifecycle('on-none')
    const onWithLink = await runLifecycle('on-link')
    const onWithCoupon = await runLifecycle('on-coupon')
    console.log('AFF_16L_COSTS', JSON.stringify({ offCost, onNoCode, onWithLink, onWithCoupon }))

    expect(offCost).toEqual({ read: 113, written: 67 }) // +1 one-time cold boot check for shopkit_order_affiliates
    expect(onNoCode.written).toBe(67)
    expect(onNoCode.read).toBeLessThanOrEqual(112 + 2)
    expect(onWithLink.written).toBeGreaterThan(67)
    expect(onWithCoupon.written).toBeGreaterThan(67)
  })
})

describe('16l review N2: PO List checkout refuses affiliate coupons and skips link attribution', () => {
  it('refuses affiliate coupons on PO List (preview and checkout) without counting a use, and skips links', async () => {
    await saveAffSettings({ autoApprove: true })
    const rina = await signupAndJoin('Rina', 'rina@example.com', '081211111111', '1111111111')
    const disc = await makeDiscount({ name: 'Aff PO', code: 'HEMAT', value: 5_000, affiliate: true, maxUses: 1 })
    expect(disc.status).toBe(201)

    const gen = await (await adminCall('general')).json<GeneralSettings>()
    expect((await adminCall('general', 'PUT', { ...gen, poList: true })).status).toBe(200)
    const grp = await (await adminCall('resellers', 'POST', { name: 'PO Grup', notes: '' })).json<{ id: number }>()
    const now = Date.now()
    const poRes = await adminCall('po', 'POST', {
      name: 'PO Test',
      visibility: 'groups',
      groupIds: [grp.id],
      opensAt: now - 3_600_000,
      closesAt: now + 86_400_000,
      payFrom: dayOf(now + 2 * 86_400_000),
      payUntil: dayOf(now + 10 * 86_400_000),
      readyOn: null,
      reducePercent: 20,
      graceDays: 5,
      items: [{ productId: store.product.id, quota: 50, maxPerPartner: null }],
    })
    expect(poRes.status).toBe(201)
    const poCode = (await poRes.json<PoPeriod>()).code
    expect((await adminCall(`po/${poCode}/action`, 'POST', { action: 'publish' })).status).toBe(200)

    const buyerSu = await call('/api/shopkit/account/signup', {
      method: 'POST',
      body: { name: 'Partner', email: 'partner@example.com', password: 'Password123!', phone: '081399990000' },
    })
    const buyerCookie = buyerSu.headers.get('Set-Cookie')!.split(';')[0]!
    await inMain((sql) => sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE email = ?', grp.id, 'partner@example.com'))
    expect(
      (await call(`/api/shopkit/po/${poCode}/fill`, {
        method: 'POST',
        cookie: buyerCookie,
        body: { lines: [{ code: store.product.code, combo: [], from: 0, qty: 1 }] },
      })).status,
    ).toBe(200)
    // Move closes_at and pay_from to the past and run alarm so payment window is open
    await inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET closes_at = ?, pay_from = ? WHERE code = ?', now - 1_000, dayOf(now - 3_600_000), poCode) })
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect((await adminCall(`po/${poCode}/action`, 'POST', { action: 'pay', payUntil: dayOf(now + 10 * 86_400_000) })).status).toBe(200)

    // Preview refuses both combined and bare affiliate coupons on PO List
    for (const coupon of [`HEMAT-${rina.code}`, 'HEMAT']) {
      const pv = await call('/api/shopkit/checkout/preview', {
        method: 'POST',
        cookie: buyerCookie,
        body: {
          lines: [{ code: store.product.code, combo: [], qty: 1 }],
          district: BUYER.district,
          shipping: `courier:${store.courier.id}`,
          payment: 'transfer',
          coupon,
          email: 'partner@example.com',
          po: poCode,
        },
      })
      expect(pv.status).toBe(200)
      const body = await pv.json<CheckoutPreview>()
      expect(body.discounts.coupon?.error).toBe('Kupon afiliasi tidak berlaku untuk PO List.')
      expect(body.discounts.products).toBe(0)
    }

    // Checkout also refuses affiliate coupon on PO List
    const refused = await call('/api/shopkit/checkout', {
      method: 'POST',
      cookie: buyerCookie,
      ip: '203.0.113.80',
      body: {
        ...BUYER,
        email: 'partner@example.com',
        phone: '081399990000',
        lines: [{ code: store.product.code, combo: [], qty: 1 }],
        shipping: `courier:${store.courier.id}`,
        payment: 'transfer',
        expectedTotal: 55_000,
        coupon: `HEMAT-${rina.code}`,
        po: poCode,
      },
    })
    expect(refused.status).toBe(422)
    expect((await refused.json<{ errors: Record<string, string> }>()).errors.coupon).toBe('Kupon afiliasi tidak berlaku untuk PO List.')

    // With program off, PO List answers like an unknown coupon
    await saveAffSettings({ enabled: false })
    const pvOff = await call('/api/shopkit/checkout/preview', {
      method: 'POST',
      cookie: buyerCookie,
      body: {
        lines: [{ code: store.product.code, combo: [], qty: 1 }],
        district: BUYER.district,
        shipping: `courier:${store.courier.id}`,
        payment: 'transfer',
        coupon: `HEMAT-${rina.code}`,
        email: 'partner@example.com',
        po: poCode,
      },
    })
    expect((await pvOff.json<CheckoutPreview>()).discounts.coupon?.error).toBe('Kode kupon tidak ditemukan.')

    // Program back on: PO List checkout with affiliate link succeeds with NO affiliate row and 0 discount uses
    await saveAffSettings({ enabled: true, autoApprove: true })
    const okPo = await call('/api/shopkit/checkout', {
      method: 'POST',
      cookie: buyerCookie,
      ip: '203.0.113.81',
      body: {
        ...BUYER,
        email: 'partner@example.com',
        phone: '081399990000',
        lines: [{ code: store.product.code, combo: [], qty: 1 }],
        shipping: `courier:${store.courier.id}`,
        payment: 'transfer',
        expectedTotal: 60_000,
        coupon: '',
        po: poCode,
        affiliateClicks: [{ code: rina.code, at: now }],
      },
    })
    expect(okPo.status).toBe(201)
    expect(await orderAffRow((await okPo.json<OrderCreated>()).number)).toBeNull()
    const discUses = await inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_order_discounts').one().n)
    expect(discUses).toBe(0)
  })
})

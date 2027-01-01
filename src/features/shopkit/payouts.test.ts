// Paket B Stage 3 (16m Part 2): Affiliate payouts, optional Potongan pajak (Rp), Batalkan Pencairan,
// Home reminder, permissions & bank snapshot deletion, extended TC-31 across 2 months & year turn, and 500/5,000 cost.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { applyMigrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { commissionAmountOf, parsePayoutBatch } from './affiliate-contract'
import { effectiveBalanceOf } from './balance'
import {
  adjustCommission,
  commissionBalanceOf,
  listCommissions,
  runCommissionAlarm,
  settleCommission,
} from './commissions'
import type { OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import { paymentAction, shippingAction } from './order-admin'
import { createOrder } from './orders'
import {
  cancelPayout,
  createPayoutBatch,
  listPayoutCandidates,
  listPayouts,
  payableForAffiliate,
  payoutReminderCount,
} from './payouts'
import { inMain } from './po.sample'
import { dayIn } from './report'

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
  payoutMode: 'both' as const,
  signupOpen: true,
  autoApprove: true,
  terms: TERMS,
}

let admin = ''
let store: Awaited<ReturnType<typeof readyStore>>

const adminCall = (path: string, method = 'GET', body?: unknown, cookie = admin) =>
  call(`/api/admin/shopkit/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })

const saveAff = async (patch: Partial<typeof DEFAULT_AFF> = {}) => {
  const r = await adminCall('affiliate', 'PUT', { ...DEFAULT_AFF, ...patch })
  expect(r.status).toBe(200)
  return r.json()
}

const joinAff = async (name: string, email: string, phone: string, payoutMethod: 'bank' | 'balance' = 'bank', bankNumber = '1234567890') => {
  const su = await call('/api/shopkit/account/signup', {
    method: 'POST',
    body: { name, email, password: 'Password123!', phone },
  })
  expect(su.status).toBe(201)
  const cookie = su.headers.get('Set-Cookie')!.split(';')[0]!
  const j = await call('/api/shopkit/affiliate/join', {
    method: 'POST',
    cookie,
    body: {
      payoutMethod,
      bankName: payoutMethod === 'bank' ? 'BCA' : '',
      bankNumber: payoutMethod === 'bank' ? bankNumber : '',
      bankOwner: payoutMethod === 'bank' ? name : '',
      agreed: true,
      termsVersion: 1,
    },
  })
  expect(j.status).toBe(200)
  const data = await j.json<{ id: number; code: string }>()
  return { id: data.id, code: data.code, cookie }
}

const seenBank = (bankNumber = '1122334455', bankOwner = 'Rina W', bankName = 'BCA') => ({
  seenMethod: 'bank' as const,
  seenBankName: bankName,
  seenBankNumber: bankNumber,
  seenBankOwner: bankOwner,
})
const seenBalance = { seenMethod: 'balance' as const }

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

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  store = await readyStore(admin, 500)
  await adminCall('balance', 'PUT', { enabled: true, months: 12 })
})

describe('16m part 2: payable cutoff, Case C same-month refund, post-payout refund, tax & Saldo', () => {
  it('computes payable up to last day of last month (incl. Case C same-month refund, staff +/-, late alarm)', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      const dec10 = Date.parse('2026-12-10T03:00:00Z')
      const dec20 = Date.parse('2026-12-20T03:00:00Z')
      const jan03 = Date.parse('2027-01-03T03:00:00Z')
      const jan05 = Date.parse('2027-01-05T03:00:00Z')
      const jan10 = Date.parse('2027-01-10T03:00:00Z')
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      putSetting(sql, 'shopkit.affiliateMinPayout', 50_000, 1)
      putSetting(sql, 'shopkit.waitDays', 0, 1)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-RINA', 'Rina', 'W', 'rina@t.com', '0812', 0, 'login', ?, ?)", dec10, dec10)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA26', 'active', 'bank', 'BCA', '1122334455', 'Rina W', 1, ?, ?, ?)", dec10, dec10, dec10)

      const makeOrder = (id: number, subtotal: number, paidAt: number, delivAt: number) => {
        sql.exec(
          `INSERT INTO shopkit_orders (id, number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
           VALUES (?, ?, 's', 1, 'b@t.com', 'B', '0899', '', '', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, ?, 0, ?, 'paid', 'delivered', 'not_reduced', ?, ?, ?)`,
          id, `O-${id}`, subtotal, subtotal, paidAt, paidAt, delivAt,
        )
        sql.exec("INSERT INTO shopkit_order_affiliates (order_id, affiliate_id, rate, source, coupon_code, no_commission_reason, created_at) VALUES (?, 1, 10, 'link', NULL, NULL, ?)", id, paidAt)
        sql.exec("INSERT INTO shopkit_order_events (order_id, type, at) VALUES (?, 'delivered', ?)", id, delivAt)
        settleCommission(sql, id, delivAt)
      }

      // Order 1: ready 2026-12-10 -> +60_000 (payable in Jan)
      makeOrder(1, 600_000, dec10, dec10)
      // Order 2: ready 2026-12-20, alarm runs LATE on 2027-01-03 -> +20_000 (base_day = 2026-12-20, payable in Jan!)
      makeOrder(2, 200_000, dec20, dec20)
      sql.exec('DELETE FROM shopkit_commission_entries WHERE order_id = 2')
      sql.exec("UPDATE shopkit_commissions SET state = 'pending', ready_day = NULL, ready_at = ? WHERE order_id = 2", dec20)
      sql.exec('UPDATE shopkit_affiliate_balances SET total_balance = 60000, ready_unpaid = 60000, pending_amount = 20000 WHERE affiliate_id = 1')

      // Order 3: ready 2027-01-03 -> +30_000 (held back until Feb)
      makeOrder(3, 300_000, jan03, jan03)
      // Order 4: ready 2027-01-03 -> +15_000, then REFUNDED FULL on 2027-01-05 (Case C: must NOT lower Dec payout!)
      makeOrder(4, 150_000, jan03, jan03)
      sql.exec("UPDATE shopkit_orders SET payment_status = 'refunded', refund_amount = 150000 WHERE id = 4")
      settleCommission(sql, 4, jan05)

      // Staff plus +25_000 on 2027-01-05 (held back until Feb)
      expect('ok' in adjustCommission(sql, 1, 1, { delta: 25_000, reason: 'Bonus awal tahun', seenBalance: commissionBalanceOf(sql, 1).total }, jan05)).toBe(true)
      // Staff minus -10_000 on 2027-01-05 (lowers Jan payout immediately!)
      expect('ok' in adjustCommission(sql, 1, 1, { delta: -10_000, reason: 'Potong koreksi lama', seenBalance: commissionBalanceOf(sql, 1).total }, jan05)).toBe(true)

      // Payable as of 2027-01-10: settles late order 2 (+20k Dec) first -> Dec orders (60k + 20k) - staff minus (10k) = 70k!
      const pInfo = payableForAffiliate(storage.sql, 1, jan10, { settleDue: true, includeOrders: true })
      expect(pInfo.cutoffDay).toBe('2026-12-31')
      expect(pInfo.totalBalance).toBe(125_000) // 60+20+30+15-15+25-10
      expect(pInfo.payableAmount).toBe(70_000) // 60+20-10; Case C (order 4 +15-15=0) did NOT eat Dec!
      expect(pInfo.holdbackAmount).toBe(55_000) // order 3 (30k) + staff plus (25k)
      expect(pInfo.months).toEqual(['2026-12'])

      // Execute payout WITH optional tax deduction (gross 70k, tax 7k, net 63k)
      const batch = createPayoutBatch(storage, 1, {
        items: [{ affiliateId: 1, seenAmount: 70_000, taxAmount: 7_000, ...seenBank() }],
        paidDate: '2027-01-10',
        note: 'Transfer BCA Jan',
        idempotencyKey: 'pay-jan-1',
      }, jan10)
      expect(batch.results).toHaveLength(1)
      expect(batch.results[0]!).toMatchObject({ ok: true, grossAmount: 70_000, taxAmount: 7_000, netAmount: 63_000, method: 'bank' })
      // Commission ledger dropped by FULL gross (70k): 125k - 70k = 55k
      expect(commissionBalanceOf(sql, 1).total).toBe(55_000)
      // Orders 1 & 2 are now Dicairkan; order 3 stays Siap Dicairkan; order 4 is Batal
      const states = sql.exec<{ order_id: number; state: string; paid_payout_id: number | null }>('SELECT order_id, state, paid_payout_id FROM shopkit_commissions ORDER BY order_id').toArray()
      expect(states.map((s) => [s.order_id, s.state])).toEqual([[1, 'paid'], [2, 'paid'], [3, 'ready'], [4, 'cancelled']])

      // Case D: Refund order 1 (-20_000 commission) AFTER payout -> negative order_adjust with base_day = 2026-12-10 lowers Feb payout!
      sql.exec('UPDATE shopkit_orders SET refund_amount = 200000 WHERE id = 1')
      settleCommission(sql, 1, jan10 + 86_400_000)
      expect(commissionBalanceOf(sql, 1).total).toBe(35_000)
      const commList = listCommissions(sql, { state: 'paid', includeBuyer: false })
      const row1 = commList.items.find((i) => i.orderId === 1)!
      expect(row1.adjustedAfterPayout).toBe(true)

      // In February (cutoff 2027-01-31): payable = 55k (Jan order 3 + staff plus) - 20k (refund of order 1) = 35k!
      const febInfo = payableForAffiliate(sql, 1, Date.parse('2027-02-05T03:00:00Z'), { settleDue: false })
      expect(febInfo.payableAmount).toBe(35_000)
    })
  })

  it('enforces tax bounds, Pembayaran Minimal on gross, Saldo payout, idempotency, bulk isolation, and Batalkan Pencairan', async () => {
    const today = dayIn(Date.now(), 'Asia/Jakarta')
    // Future date rejected by validator
    expect('errors' in (parsePayoutBatch({ items: [{ affiliateId: 1, seenAmount: 50_000, taxAmount: 0, ...seenBank() }], paidDate: '2099-01-01', note: '', idempotencyKey: 'k-fut' }, today) ?? {})).toBe(true)
    // P1: missing seenMethod or bank fields rejected
    expect(parsePayoutBatch({ items: [{ affiliateId: 1, seenAmount: 50_000, taxAmount: 0 }], paidDate: today, note: '', idempotencyKey: 'k-noseen' }, today)).toBeNull()
    expect(parsePayoutBatch({ items: [{ affiliateId: 1, seenAmount: 50_000, taxAmount: 0, seenMethod: 'bank' }], paidDate: today, note: '', idempotencyKey: 'k-nobank' }, today)).toBeNull()

    await saveAff({ minPayout: 50_000, payoutMode: 'both' })
    const rina = await joinAff('Rina Bank', 'rina@example.com', '081211111111', 'bank', '9876543210')
    const budi = await joinAff('Budi Saldo', 'budi@example.com', '081222222222', 'balance')
    const citra = await joinAff('Citra Kecil', 'citra@example.com', '081233333333', 'bank', '5555666677')

    const lastMonthMs = Date.parse('2026-12-15T03:00:00Z')
    await inMain((sql) => {
      // Rina: +50_000 (meets minPayout 50k BEFORE tax! Even with tax 45k -> net 5k it MUST pass)
      expect('ok' in adjustCommission(sql, rina.id, 1, { delta: 50_000, reason: 'Komisi Desember Rina', seenBalance: 0 }, lastMonthMs)).toBe(true)
      // Budi: +60_000 (Saldo member)
      expect('ok' in adjustCommission(sql, budi.id, 1, { delta: 60_000, reason: 'Komisi Desember Budi', seenBalance: 0 }, lastMonthMs)).toBe(true)
      // Citra: +40_000 (below minPayout 50k)
      expect('ok' in adjustCommission(sql, citra.id, 1, { delta: 40_000, reason: 'Komisi Desember Citra', seenBalance: 0 }, lastMonthMs)).toBe(true)
    })

    // Stop Rina and switch program OFF: existing commissions can STILL be paid!
    expect((await adminCall(`affiliates/${rina.id}`, 'POST', { action: 'stop', reason: 'Program ditutup sementara' })).status).toBe(200)
    await saveAff({ enabled: false })

    // Invalid tax (>= gross) on Rina fails ONLY Rina; Budi succeeds; Citra below min fails; Saldo with tax fails!
    const bulkRes = await adminCall('affiliate-payouts', 'POST', {
      items: [
        { affiliateId: rina.id, seenAmount: 50_000, taxAmount: 50_000, ...seenBank('9876543210', 'Rina Bank') }, // invalid: tax == gross
        { affiliateId: budi.id, seenAmount: 60_000, taxAmount: 0, ...seenBalance }, // succeeds into Saldo
        { affiliateId: citra.id, seenAmount: 40_000, taxAmount: 0, ...seenBank('5555666677', 'Citra Kecil') }, // below min
      ],
      paidDate: today,
      note: 'Coba batch',
      idempotencyKey: 'batch-mix-1',
    })
    expect(bulkRes.status).toBe(200)
    const bulkData = await bulkRes.json<{ results: { affiliateId: number; ok: boolean; payoutId?: number; status?: number }[] }>()
    expect(bulkData.results.find((r) => r.affiliateId === rina.id)?.ok).toBe(false)
    expect(bulkData.results.find((r) => r.affiliateId === budi.id)?.ok).toBe(true)
    expect(bulkData.results.find((r) => r.affiliateId === citra.id)?.ok).toBe(false)
    const budiPayoutId = bulkData.results.find((r) => r.affiliateId === budi.id)!.payoutId!

    // Double click with same idempotencyKey does NOT pay Budi twice!
    const dupRes = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: budi.id, seenAmount: 60_000, taxAmount: 0, ...seenBalance }],
      paidDate: today,
      note: 'Ulang',
      idempotencyKey: 'batch-mix-1',
    })
    expect(dupRes.status).toBe(200)
    const budiCustId = await inMain((sql) => sql.exec<{ customer_id: number }>('SELECT customer_id FROM shopkit_affiliates WHERE id = ?', budi.id).one().customer_id)
    expect(await inMain((sql) => effectiveBalanceOf(sql, budiCustId, today))).toBe(60_000)

    // Rina succeeds with tax 45_000 (gross 50k >= min 50k, net 5k > 0)
    const rinaPay = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 50_000, taxAmount: 45_000, ...seenBank('9876543210', 'Rina Bank') }],
      paidDate: today,
      note: 'Transfer Rina',
      idempotencyKey: 'rina-pay-1',
    })
    expect(rinaPay.status).toBe(200)
    const rinaPayData = await rinaPay.json<{ results: { ok: boolean; payoutId: number; grossAmount: number; taxAmount: number; netAmount: number }[] }>()
    expect(rinaPayData.results[0]!).toMatchObject({ ok: true, grossAmount: 50_000, taxAmount: 45_000, netAmount: 5_000 })

    // Batalkan Pencairan on Rina returns FULL gross (50_000); second cancel returns 409
    const c1 = await adminCall(`affiliate-payouts/${rinaPayData.results[0]!.payoutId}/cancel`, 'POST', { reason: 'Salah rekening transfer' })
    expect(c1.status).toBe(200)
    const c2 = await adminCall(`affiliate-payouts/${rinaPayData.results[0]!.payoutId}/cancel`, 'POST', { reason: 'Coba batal dua kali' })
    expect(c2.status).toBe(409)
    expect(await inMain((sql) => commissionBalanceOf(sql, rina.id).total)).toBe(50_000)

    // P4: reusing the idempotency key after cancellation returns 409 (NOT ok!)
    const reuseCancelled = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 50_000, taxAmount: 0, ...seenBank('9876543210', 'Rina Bank') }],
      paidDate: today,
      note: 'Ulang setelah batal',
      idempotencyKey: 'rina-pay-1',
    })
    const reuseData = await reuseCancelled.json<{ results: { ok: boolean; status?: number }[] }>()
    expect(reuseData.results[0]).toMatchObject({ ok: false, status: 409 })

    // Saldo payout cancel refused once customer spends part of their balance!
    const budiCode = await inMain((sql) => sql.exec<{ code: string }>('SELECT code FROM shopkit_customers WHERE id = ?', budiCustId).one().code)
    expect((await adminCall(`customers/${budiCode}/balance`, 'POST', { direction: 'subtract', amount: 10_000, reason: 'Dipakai belanja', seen: 60_000 })).status).toBe(200)
    const cBudi = await adminCall(`affiliate-payouts/${budiPayoutId}/cancel`, 'POST', { reason: 'Coba batal saldo terpakai' })
    expect(cBudi.status).toBe(409)

    // Saldo member rejects tax > 0
    await inMain((sql) => adjustCommission(sql, budi.id, 1, { delta: 50_000, reason: 'Tambah komisi lagi', seenBalance: 0 }, lastMonthMs))
    const taxSaldo = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: budi.id, seenAmount: 50_000, taxAmount: 5_000, ...seenBalance }],
      paidDate: today,
      note: 'Pajak ke saldo harus ditolak',
      idempotencyKey: 'budi-tax-fail',
    })
    const taxSaldoData = await taxSaldo.json<{ results: { ok: boolean; status: number }[] }>()
    expect(taxSaldoData.results[0]).toMatchObject({ ok: false, status: 422 })
  })
})

describe('16m part 2: permissions, deletion erasing bank snapshot, and Home reminder', () => {
  it('restricts payouts to affiliate.payout, erases payout bank snapshot on customer delete, and gates Home reminder', async () => {
    await saveAff({ payoutDay: 28, minPayout: 10_000 })
    const rina = await joinAff('Rina Rahasia', 'rina-priv@example.com', '081244445555', 'bank', '7788990011')
    await inMain((sql) => adjustCommission(sql, rina.id, 1, { delta: 20_000, reason: 'Komisi bulan lalu', seenBalance: 0 }, Date.parse('2026-12-10T03:00:00Z')))
    const today = dayIn(Date.now(), 'Asia/Jakarta')
    const paid = await (await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 20_000, taxAmount: 2_000, ...seenBank('7788990011', 'Rina Rahasia') }],
      paidDate: today,
      note: 'Transfer ke Rina Rahasia',
      idempotencyKey: 'priv-pay-1',
    })).json<{ results: { ok: boolean; payoutId: number }[] }>()
    expect(paid.results[0]!.ok).toBe(true)

    // Staff with affiliate.manage (NO affiliate.payout) gets 403 on payout routes & sees NO Home payout reminder
    const mgrCookie = await accountSession(admin, 'affmgr', 'admin')
    const staffId = (await (await adminCall('staff')).json<{ id: number; self: boolean }[]>()).find((s) => !s.self)!.id
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['affiliate.manage'] })).status).toBe(200)
    expect((await adminCall('affiliate-payouts', 'GET', undefined, mgrCookie)).status).toBe(403)
    expect((await adminCall('affiliate-payouts/preview', 'GET', undefined, mgrCookie)).status).toBe(403)
    const homeMgr = await (await adminCall('home', 'GET', undefined, mgrCookie)).json<{ payoutsWaiting?: number | null }>()
    expect(homeMgr.payoutsWaiting).toBeUndefined()

    // Grant affiliate.payout -> can read full bank snapshot in payout history
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['affiliate.payout'] })).status).toBe(200)
    const pList = await (await adminCall('affiliate-payouts', 'GET', undefined, mgrCookie)).json<{ items: { bankNumber: string | null; bankOwner: string | null; grossAmount: number; taxAmount: number; netAmount: number }[] }>()
    expect(pList.items[0]).toMatchObject({ bankNumber: '7788990011', bankOwner: 'Rina Rahasia', grossAmount: 20_000, taxAmount: 2_000, netAmount: 18_000 })

    // Delete Rina's customer account -> erases bank snapshot AND note/cancel_reason in shopkit_affiliate_payouts (P5), keeps amounts intact!
    const rinaCustCode = await inMain((sql) => sql.exec<{ code: string }>('SELECT c.code FROM shopkit_customers c JOIN shopkit_affiliates a ON a.customer_id = c.id WHERE a.id = ?', rina.id).one().code)
    expect((await adminCall(`customers/${rinaCustCode}`, 'DELETE')).status).toBe(200)
    const pAfter = await (await adminCall('affiliate-payouts', 'GET')).json<{ items: { bankName: string | null; bankNumber: string | null; bankOwner: string | null; note: string; grossAmount: number; taxAmount: number; netAmount: number }[] }>()
    expect(pAfter.items[0]).toMatchObject({ bankName: null, bankNumber: null, bankOwner: null, note: '', grossAmount: 20_000, taxAmount: 2_000, netAmount: 18_000 })

    // P3: cancelling a bank payout after customer deletion is refused (409)
    const cancelDel = await adminCall(`affiliate-payouts/${paid.results[0]!.payoutId}/cancel`, 'POST', { reason: 'Coba batal setelah hapus' })
    expect(cancelDel.status).toBe(409)

    // P2: Home reminder counts ELIGIBLE AFFILIATES payable now (not this-month commissions, not below min, includes staff plus!)
    await inMain((sql) => {
      putSetting(sql, 'shopkit.affiliatePayoutDay', 31, 1)
      putSetting(sql, 'shopkit.affiliateMinPayout', 50_000, 1)
      // Ready commission in FEBRUARY (cannot be paid on 28 Feb!) -> reminder MUST be null
      sql.exec(`INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
        VALUES (99, 'O-99', 's', 'x@t.com', 'X', '089', '', '', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 500000, 0, 500000, 'paid', 'delivered', 'not_reduced', 1, 1, 1)`)
      sql.exec(`INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, ready_day, updated_at) VALUES (99, ${rina.id}, 10, 'link', 500000, 50000, 'ready', '2027-02-10', 1)`)
      expect(payoutReminderCount(sql, Date.parse('2027-02-28T03:00:00Z'))).toBeNull()

      // Add a staff plus from JANUARY of 50_000 for an active bank affiliate (with NO order rows!) -> counts 1!
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (50, 'C-REM', 'Dewi', 'R', 'dewi@t.com', '0812', 0, 'login', 1, 1)")
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, agreed_version, agreed_at, created_at, updated_at) VALUES (50, 50, 'DEWI50', 'active', 'bank', 'BCA', '123456', 'Dewi R', 1, 1, 1, 1)")
      adjustCommission(sql, 50, 1, { delta: 50_000, reason: 'Bonus Januari Dewi', seenBalance: 0 }, Date.parse('2027-01-10T03:00:00Z'))
      expect(payoutReminderCount(sql, Date.parse('2027-02-27T03:00:00Z'))).toBeNull()
      expect(payoutReminderCount(sql, Date.parse('2027-02-28T03:00:00Z'))).toBe(1)
      // Second call on same day hits WeakMap cache (only settings PK read, 0 commission/balance reads!)
      const cached = measureRows(sql, () => payoutReminderCount(sql, Date.parse('2027-02-28T03:00:00Z')))
      expect(cached.result).toBe(1)
      expect(cached.read).toBeLessThanOrEqual(2)
      // Invalidates immediately when commission balance changes
      adjustCommission(sql, 50, 1, { delta: -50_000, reason: 'Kosongkan komisi Dewi', seenBalance: 50_000 }, Date.parse('2027-01-11T03:00:00Z'))
      expect(payoutReminderCount(sql, Date.parse('2027-02-28T03:00:00Z'))).toBeNull()
      expect(payoutReminderCount(sql, Date.parse('2027-03-01T03:00:00Z'))).toBeNull()
      putSetting(sql, 'shopkit.affiliatePayoutDay', 0, 1)
      expect(payoutReminderCount(sql, Date.parse('2027-02-28T03:00:00Z'))).toBeNull()
    })
  })

  it('P1 & P6: refuses payout with 409 when method or bank account changed; returns store today in preview', async () => {
    await saveAff({ minPayout: 10_000, payoutMode: 'both' })
    const rina = await joinAff('Rina P1', 'rina-p1@example.com', '081255556666', 'bank', '11111111')
    await inMain((sql) => adjustCommission(sql, rina.id, 1, { delta: 20_000, reason: 'Komisi bulan lalu', seenBalance: 0 }, Date.parse('2026-12-10T03:00:00Z')))
    const today = dayIn(Date.now(), 'Asia/Jakarta')

    // Bank number changed since screen opened -> 409!
    const badBank = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 20_000, taxAmount: 0, ...seenBank('99999999', 'Rina P1') }],
      paidDate: today,
      note: 'Transfer lama',
      idempotencyKey: 'p1-bank-1',
    })
    const badBankData = await badBank.json<{ results: { ok: boolean; status: number; error: string }[] }>()
    expect(badBankData.results[0]).toMatchObject({ ok: false, status: 409, error: 'Cara pencairan atau rekeningnya baru saja berubah. Muat ulang halaman.' })

    // Method switched from bank to balance before submit -> 409!
    const badMethod = await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 20_000, taxAmount: 0, ...seenBalance }],
      paidDate: today,
      note: 'Saldo lama',
      idempotencyKey: 'p1-method-1',
    })
    const badMethodData = await badMethod.json<{ results: { ok: boolean; status: number; error: string }[] }>()
    expect(badMethodData.results[0]).toMatchObject({ ok: false, status: 409, error: 'Cara pencairan atau rekeningnya baru saja berubah. Muat ulang halaman.' })

    // P6: preview returns store's today (Asia/Jayapura vs Asia/Jakarta)
    await inMain((sql) => putSetting(sql, 'shopkit.timezone', 'Asia/Jayapura', 1))
    const jayapuraToday = dayIn(Date.now(), 'Asia/Jayapura')
    const prev = await (await adminCall('affiliate-payouts/preview')).json<{ today: string }>()
    expect(prev.today).toBe(jayapuraToday)
  })
})

describe('16m part 2: extended TC-31 across 2 months & year turn + 500/5,000 cost', () => {
  it('TC-31: randomized orders, refunds, payouts (bank+tax & Saldo), and cancellations keep own books exact', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      const t0 = Date.parse('2026-12-05T03:00:00Z')
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.bankTransfer', true, 1)
      putSetting(sql, 'shopkit.balance', true, 1)
      putSetting(sql, 'shopkit.balanceMonths', 12, 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      putSetting(sql, 'shopkit.affiliateMinPayout', 10_000, 1)
      putSetting(sql, 'shopkit.affiliatePayoutMode', 'both', 1)
      putSetting(sql, 'shopkit.waitDays', 2, 1)
      sql.exec("INSERT INTO shopkit_bank_accounts (id, bank, name, number, position) VALUES (1, 'BCA', 'Toko', '111', 0)")
      sql.exec("INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES ('35.78.01', 3, 'KP', '35.78', 'KP, Surabaya, Jatim', 'kp surabaya jatim')")
      sql.exec("INSERT INTO shopkit_postal_codes (district, code) VALUES ('35.78.01', '60221')")
      sql.exec("INSERT INTO shopkit_couriers (id, name, mode, note, hidden, position, created_at) VALUES (1, 'Kurir', 'checkout', '', 0, 0, ?)", t0)
      sql.exec("INSERT INTO shopkit_courier_rates (courier_id, region, kind, price, estimate, position) VALUES (1, '', 'flat', 10000, '1-2 hari', 0)")
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-PAY1', 'Kaos', 'kaos', 'D', 'public', 100000, 100000, 5000, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 100000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 5000)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 500)')
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-A1', 'Rina', 'B', 'rina@t.com', '08120001', 0, 'login', ?, ?), (2, 'C-A2', 'Budi', 'S', 'budi@t.com', '08120002', 0, 'login', ?, ?)", t0, t0, t0, t0)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA1', 'active', 'bank', 'BCA', '123456', 'Rina B', 1, ?, ?, ?), (2, 2, 'BUDI2', 'active', 'balance', NULL, NULL, NULL, 1, ?, ?, ?)", t0, t0, t0, t0, t0, t0)

      let seed = 987654
      const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
      const books: Record<number, { earned: number; paidOut: number; cancelled: number }> = {
        1: { earned: 0, paidOut: 0, cancelled: 0 },
        2: { earned: 0, paidOut: 0, cancelled: 0 },
      }
      const payoutIds: number[] = []
      const orders: { id: number; number: string; affId: number; rate: number }[] = []
      let now = t0

      for (let step = 0; step < 120; step++) {
        now += (1 + Math.floor(rng() * 3)) * 86_400_000
        const pick = rng()
        if (pick < 0.25 || orders.length === 0) {
          const affId = rng() < 0.5 ? 1 : 2
          const code = affId === 1 ? 'RINA1' : 'BUDI2'
          const rate = 10
          putSetting(sql, 'shopkit.affiliateRate', rate, 1)
          const res = createOrder(storage, {
            email: `b${step}@t.com`, name: 'Buyer', phone: `0899${String(step).padStart(7, '0')}`,
            district: '35.78.01', address: 'Jl. 1', postalCode: '60221', dropshipper: null, note: '', newsletter: false, coupon: '',
            affiliateClicks: [{ code, at: now }], lines: [{ code: 'P-PAY1', combo: [], qty: 2 }],
            shipping: 'courier:1', payment: 'transfer', expectedTotal: 210_000,
          }, `ip:203.0.113.${(step % 200) + 1}`, null, null, now)
          if (!('created' in res)) continue
          const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', res.created.number).one().id
          sql.exec("UPDATE shopkit_orders SET payment_status = 'paid', paid_at = ?, shipping_status = 'delivered' WHERE id = ?", now, id)
          sql.exec("INSERT INTO shopkit_order_events (order_id, type, at) VALUES (?, 'delivered', ?)", id, now)
          settleCommission(sql, id, now)
          orders.push({ id, number: res.created.number, affId, rate })
        } else if (pick < 0.45) {
          runCommissionAlarm(sql, now)
        } else if (pick < 0.62) {
          const o = orders[Math.floor(rng() * orders.length)]!
          const cur = sql.exec<{ total: number; refund_amount: number | null }>('SELECT total, refund_amount FROM shopkit_orders WHERE id = ?', o.id).one()
          const left = Math.max(0, cur.total - (cur.refund_amount ?? 0))
          if (left >= 50_000) {
            const amt = rng() < 0.35 ? left : 50_000
            sql.exec('UPDATE shopkit_orders SET payment_status = ?, refund_amount = ? WHERE id = ?', amt >= left ? 'refunded' : 'paid', (cur.refund_amount ?? 0) + amt, o.id)
            settleCommission(sql, o.id, now)
          }
        } else if (pick < 0.85) {
          const affId = rng() < 0.5 ? 1 : 2
          const info = payableForAffiliate(sql, affId, now, { settleDue: true })
          if (info.payableAmount >= 10_000) {
            const tax = affId === 1 && rng() < 0.5 ? Math.floor(info.payableAmount * 0.1) : 0
            const batch = createPayoutBatch(storage, 1, {
              items: [{
                affiliateId: affId,
                seenAmount: info.payableAmount,
                taxAmount: tax,
                ...(affId === 1 ? seenBank('123456', 'Rina B') : seenBalance),
              }],
              paidDate: dayIn(now, 'Asia/Jakarta'),
              note: `Pencairan step ${step}`,
              idempotencyKey: `tc31-pay-${step}`,
            }, now)
            const r = batch.results[0]!
            if (r.ok) {
              books[affId]!.paidOut += r.grossAmount
              payoutIds.push(r.payoutId)
            }
          }
        } else if (payoutIds.length > 0) {
          const pid = payoutIds[Math.floor(rng() * payoutIds.length)]!
          const pRow = sql.exec<{ affiliate_id: number; gross_amount: number; status: string }>('SELECT affiliate_id, gross_amount, status FROM shopkit_affiliate_payouts WHERE id = ?', pid).one()
          if (pRow.status === 'paid') {
            const c = cancelPayout(storage, 1, pid, `Batal acak step ${step}`, now)
            if ('ok' in c) books[pRow.affiliate_id]!.cancelled += pRow.gross_amount
          }
        }

        // Recompute earned from shopkit_commissions ready/order ledger independently per affiliate
        for (const affId of [1, 2]) {
          books[affId]!.earned = sql.exec<{ s: number }>(
            "SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries WHERE affiliate_id = ? AND kind IN ('order', 'order_adjust', 'staff')",
            affId,
          ).one().s
          const bal = commissionBalanceOf(sql, affId).total
          const expected = books[affId]!.earned - books[affId]!.paidOut + books[affId]!.cancelled
          expect(bal, `aff ${affId} step ${step}`).toBe(expected)
          const sumAll = sql.exec<{ s: number }>('SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries WHERE affiliate_id = ?', affId).one().s
          expect(sumAll, `ledger sum aff ${affId} step ${step}`).toBe(expected)
        }
      }
      expect(now).toBeGreaterThan(Date.parse('2027-02-01T00:00:00Z'))
    })
  }, 60_000)

  it('measures Pencairan tab read budget with 500 affiliates and 5,000 commissions', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      const now = Date.parse('2027-02-15T03:00:00Z')
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      putSetting(sql, 'shopkit.affiliateMinPayout', 50_000, 1)
      for (let a = 1; a <= 500; a++) {
        sql.exec(`INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (?, ?, 'Aff', ?, ?, '0812', 0, 'login', ?, ?)`, a, `C-${a}`, String(a), `a${a}@t.com`, now, now)
        sql.exec(`INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, bank_name, bank_number, bank_owner, agreed_version, agreed_at, created_at, updated_at) VALUES (?, ?, ?, 'active', 'bank', 'BCA', '1234567890', 'Owner', 1, ?, ?, ?)`, a, a, `AFF${a}`, now, now, now)
        sql.exec(`INSERT INTO shopkit_affiliate_balances (affiliate_id, total_balance, ready_unpaid, pending_amount, paid_total, updated_at) VALUES (?, 100000, 100000, 0, 0, ?)`, a, now)
      }
      for (let i = 1; i <= 5_000; i++) {
        const a = ((i - 1) % 500) + 1
        const isThisMonth = i > 4_000
        const day = isThisMonth ? '2027-02-05' : '2027-01-10'
        sql.exec(`INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, created_at, updated_at) VALUES (?, ?, 's', 'b@t.com', 'B', '089', '', '', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 100000, 0, 100000, 'paid', 'delivered', 'not_reduced', ?, ?)`, i, `O-${i}`, now, now)
        sql.exec(`INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, ready_day, updated_at) VALUES (?, ?, 10, 'link', 100000, 10000, 'ready', ?, ?)`, i, a, day, now)
        sql.exec(`INSERT INTO shopkit_commission_entries (affiliate_id, order_id, delta, after, kind, effective_day, base_day, reason, at) VALUES (?, ?, 10000, ?, 'order', ?, ?, 'Komisi', ?)`, a, i, Math.ceil(i / 500) * 10_000, day, day, now)
      }
      const res = measureRows(sql, () => listPayoutCandidates(sql, now))
      console.log('PAYOUT_500_5K_COST', JSON.stringify({ read: res.read, count: res.result.items.length, total: res.result.total }))
      expect(res.result.total).toBe(500)
      expect(res.read).toBeLessThan(3_500)
    })
  }, 60_000)
})

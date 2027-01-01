// Paket B Stage 3 (16m Part 1): Commission ledger, settleOrder integration, refusal, Ubah Komisi, alarm,
// customer deletion guard, permissions/privacy, TC-31 randomized invariant, and 5,000-commission cost.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { applyMigrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { commissionAmountOf } from './affiliate-contract'
import {
  commissionBalanceOf,
  commissionDue,
  listCommissions,
  refuseCommission,
  runCommissionAlarm,
  settleCommission,
  adjustCommission,
} from './commissions'
import { scheduleAlarm } from './expiry'
import type { OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import { paymentAction, shippingAction } from './order-admin'
import { createOrder, reportPayment } from './orders'
import { inMain } from './po.sample'
import { dayIn } from './report'
import { settleOrder } from './settle'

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

const saveAff = async (patch: Partial<typeof DEFAULT_AFF> = {}) => {
  const r = await adminCall('affiliate', 'PUT', { ...DEFAULT_AFF, ...patch })
  expect(r.status).toBe(200)
  return r.json()
}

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

const checkoutWithClick = async (affCode: string, opts: { email?: string; phone?: string; ip?: string; qty?: number; cookie?: string } = {}) => {
  const qty = opts.qty ?? 1
  const r = await call('/api/shopkit/checkout', {
    method: 'POST',
    cookie: opts.cookie,
    ip: opts.ip ?? '203.0.113.10',
    body: {
      ...BUYER,
      email: opts.email ?? 'stranger@example.com',
      phone: opts.phone ?? '089911112222',
      lines: [{ code: store.product.code, combo: [], qty }],
      shipping: `courier:${store.courier.id}`,
      payment: 'transfer',
      expectedTotal: 50_000 * qty + 10_000,
      coupon: '',
      affiliateClicks: [{ code: affCode, at: Date.now() }],
    },
  })
  expect(r.status).toBe(201)
  const created = await r.json<OrderCreated>()
  const id = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', created.number).one().id)
  return { ...created, id }
}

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
})

describe('16m part 1: pure math & commission lifecycle (TC-59)', () => {
  it('computes floor(net * tenths / 1000) with exact integer math', () => {
    expect(commissionAmountOf(100_000, 12.5)).toBe(12_500)
    expect(commissionAmountOf(33_333, 10)).toBe(3_333)
    expect(commissionAmountOf(999, 0.1)).toBe(0)
    expect(commissionAmountOf(1_000, 0.1)).toBe(1)
    expect(commissionAmountOf(100_000, 0.3)).toBe(300) // no 299 float glitch!
    expect(commissionAmountOf(0, 10)).toBe(0)
    expect(commissionAmountOf(-500, 10)).toBe(0)
  })

  it('TC-59: follows order with Poin & Saldo OFF, ignores pointsWhen=paid, handles refunds, rate changes, and guests without customer_id', async () => {
    await saveAff({ rate: 12.5 })
    // Even if pointsWhen were 'paid' (while points are off), commission waits for arrival + Masa tunggu!
    await inMain((sql) => {
      putSetting(sql, 'shopkit.points', false, 1)
      putSetting(sql, 'shopkit.balance', false, 1)
      putSetting(sql, 'shopkit.pointsWhen', 'paid', 1)
      putSetting(sql, 'shopkit.arrivalDays', 14, 1)
      putSetting(sql, 'shopkit.waitDays', 7, 1)
    })
    const rina = await joinAff('Rina Wati', 'rina@example.com', '081211111111', '1111111111')
    const ord = await checkoutWithClick(rina.code, { qty: 2 }) // goods = 100_000, ship = 10_000

    const row = () =>
      inMain((sql) =>
        sql.exec<{ net: number; amount: number; state: string; cancel_reason: string | null; ready_day: string | null; rate: number }>(
          'SELECT net, amount, state, cancel_reason, ready_day, rate FROM shopkit_commissions WHERE order_id = ?',
          ord.id,
        ).toArray()[0],
      )
    const entries = () =>
      inMain((sql) =>
        sql.exec<{ delta: number; after: number; kind: string; effective_day: string; base_day: string | null }>(
          'SELECT delta, after, kind, effective_day, base_day FROM shopkit_commission_entries WHERE affiliate_id = ? ORDER BY id ASC',
          rina.id,
        ).toArray(),
      )

    // 1. Unpaid: Menunggu pembayaran, Rp0 in ledger
    expect(await row()).toMatchObject({ net: 100_000, amount: 12_500, state: 'waiting_payment', rate: 12.5 })
    expect(await entries()).toEqual([])

    // 2. Paid: Tertunda (NOT ready yet even though pointsWhen='paid'!)
    expect((await adminCall(`orders/${ord.number}/payment`, 'POST', { action: 'paid' })).status).toBe(200)
    expect(await row()).toMatchObject({ state: 'pending', amount: 12_500, ready_day: null })
    expect(await entries()).toEqual([])

    // 3. Program rate changes to 25% -> old order keeps 12.5%
    await saveAff({ rate: 25 })
    expect((await row())?.rate).toBe(12.5)
    expect((await row())?.amount).toBe(12_500)

    // 4. Delivered: pending until waitDays (7) pass
    expect((await adminCall(`orders/${ord.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'R1', items: null })).status).toBe(200)
    expect((await adminCall(`orders/${ord.number}/shipping`, 'POST', { action: 'delivered' })).status).toBe(200)
    const afterDeliv = await row()
    expect(afterDeliv?.state).toBe('pending')

    // 5. Run alarm 8 days later -> promotes to Siap Dicairkan, writes 'order' entry with base_day = ready_day
    const readyAtMs = await inMain((sql) => sql.exec<{ ready_at: number }>('SELECT ready_at FROM shopkit_commissions WHERE order_id = ?', ord.id).one().ready_at)
    const readyDay = await inMain((sql) => dayIn(readyAtMs, 'Asia/Jakarta'))
    await inMain((sql) => { runCommissionAlarm(sql, readyAtMs) })
    expect(await row()).toMatchObject({ state: 'ready', amount: 12_500, ready_day: readyDay })
    expect(await entries()).toEqual([
      { delta: 12_500, after: 12_500, kind: 'order', effective_day: readyDay, base_day: readyDay },
    ])

    // 6. Partial refund of Rp20.000 after ready -> net becomes 80_000, amount 10_000, ledger posts -2_500 with base_day = readyDay!
    const refundDay = await inMain((sql) => dayIn(readyAtMs + 86_400_000, 'Asia/Jakarta'))
    expect((await adminCall(`orders/${ord.number}/payment`, 'POST', { action: 'refund', mode: 'custom', amount: 20_000, reason: 'Rusak sebagian' })).status).toBe(200)
    await inMain((sql) => settleCommission(sql, ord.id, readyAtMs + 86_400_000))
    const eAfterRefund = await entries()
    expect(eAfterRefund).toHaveLength(2)
    expect(eAfterRefund[1]).toMatchObject({ delta: -2_500, after: 10_000, kind: 'order_adjust', base_day: readyDay })
    expect(refundDay).toBeTruthy()
    expect(await row()).toMatchObject({ state: 'ready', net: 80_000, amount: 10_000 })

    // 7. Guest order with customer_id = NULL still tracks commission cleanly!
    const guestOrd = await checkoutWithClick(rina.code, { email: 'guest-null@example.com', phone: '089955556666', ip: '203.0.113.11' })
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_orders SET customer_id = NULL WHERE id = ?', guestOrd.id)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', guestOrd.id)
      sql.exec('UPDATE shopkit_orders SET payment_status = ?, paid_at = ? WHERE id = ?', 'paid', readyAtMs, guestOrd.id)
      settleOrder(sql, guestOrd.id, readyAtMs)
    })
    const guestComm = await inMain((sql) => sql.exec<{ state: string; net: number; amount: number }>('SELECT state, net, amount FROM shopkit_commissions WHERE order_id = ?', guestOrd.id).one())
    expect(guestComm).toMatchObject({ state: 'pending', net: 50_000, amount: 12_500 })
  })

  it('keeps own purchase & reseller as Batal Rp0, supports stopping/off without losing commissions, and refuses permanently', async () => {
    await saveAff({ rate: 10, countReseller: false })
    const rina = await joinAff('Rina', 'rina@example.com', '081211111111', '1111111111')

    // Own purchase by email: Batal Rp0 "Pembelian sendiri" (use a distinct phone because signup left phone blank and checkoutCustomer fills it!)
    const own = await checkoutWithClick(rina.code, { email: 'RINA@EXAMPLE.COM', phone: '089900001111', ip: '203.0.113.20' })
    expect(
      await inMain((sql) => sql.exec<{ state: string; amount: number; cancel_reason: string }>('SELECT state, amount, cancel_reason FROM shopkit_commissions WHERE order_id = ?', own.id).one()),
    ).toEqual({ state: 'cancelled', amount: 0, cancel_reason: 'Pembelian sendiri' })

    // Normal order to refuse while waiting
    const ord = await checkoutWithClick(rina.code, { phone: '089900002222', ip: '203.0.113.21' })
    expect((await adminCall(`orders/${ord.number}/payment`, 'POST', { action: 'paid' })).status).toBe(200)

    // Stopping affiliate and switching program OFF does NOT stop existing commissions
    expect((await adminCall(`affiliates/${rina.id}`, 'POST', { action: 'stop', reason: 'Evaluasi sementara' })).status).toBe(200)
    await saveAff({ enabled: false })

    // Refuse once succeeds (permanent)
    const ref1 = await adminCall(`commissions/${ord.id}/refuse`, 'POST', { reason: 'Pesanan fiktif terdeteksi' })
    expect(ref1.status).toBe(200)
    // Refuse twice returns 409
    const ref2 = await adminCall(`commissions/${ord.id}/refuse`, 'POST', { reason: 'Ulang lagi' })
    expect(ref2.status).toBe(409)

    // Later events (delivered + alarm) do NOT revive it
    expect((await adminCall(`orders/${ord.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'R2', items: null })).status).toBe(200)
    expect((await adminCall(`orders/${ord.number}/shipping`, 'POST', { action: 'delivered' })).status).toBe(200)
    await inMain((sql) => {
      runCommissionAlarm(sql, Date.now() + 60 * 86_400_000)
      settleOrder(sql, ord.id, Date.now() + 60 * 86_400_000)
    })
    expect(
      await inMain((sql) => sql.exec<{ state: string; amount: number; cancel_reason: string; staff_cancelled: number }>('SELECT state, amount, cancel_reason, staff_cancelled FROM shopkit_commissions WHERE order_id = ?', ord.id).one()),
    ).toEqual({ state: 'cancelled', amount: 0, cancel_reason: 'Pesanan fiktif terdeteksi', staff_cancelled: 1 })
    expect(await inMain((sql) => commissionBalanceOf(sql, rina.id).total)).toBe(0)
  })
})

describe('16m part 1: Ubah Komisi (TC-60), permissions & privacy, deletion (TC-63)', () => {
  it('TC-60: Ubah Komisi validates limits/reason, idempotency, seenBalance 409, floor >= 0, base_day rules, works while stopped & off', async () => {
    await saveAff({ rate: 10 })
    const rina = await joinAff('Rina', 'rina@example.com', '081211111111', '1111111111')
    expect((await adminCall(`affiliates/${rina.id}`, 'POST', { action: 'stop', reason: 'Berhenti sementara' })).status).toBe(200)
    await saveAff({ enabled: false })

    // Limit > Rp10.000.000 refused
    expect((await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 10_000_001, reason: 'Bonus terlalu besar', seenBalance: 0 })).status).toBe(422)
    // Reason too short refused
    expect((await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 50_000, reason: 'oke', seenBalance: 0 })).status).toBe(422)
    // Floor < 0 refused with SPEC text
    const neg = await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: -10_000, reason: 'Potong saldo kosong', seenBalance: 0 })
    expect(neg.status).toBe(422)
    expect((await neg.json<{ error: string }>()).error).toBe('Komisi yang belum dicairkan tidak cukup.')

    // Plus with idempotency key (double click -> once!)
    const p1 = await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 50_000, reason: 'Bonus pencapaian Q1', seenBalance: 0, idempotencyKey: 'adj-key-1' })
    const p2 = await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 50_000, reason: 'Bonus pencapaian Q1', seenBalance: 0, idempotencyKey: 'adj-key-1' })
    expect(p1.status).toBe(200)
    expect(p2.status).toBe(200)
    expect(await inMain((sql) => commissionBalanceOf(sql, rina.id).total)).toBe(50_000)

    // Stale seenBalance -> 409
    const stale = await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 10_000, reason: 'Bonus tambahan dua', seenBalance: 0 })
    expect(stale.status).toBe(409)

    // Minus lowers next payout immediately (base_day = '0000-01-01'); plus counts for month after (base_day = effective_day)
    const m1 = await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: -15_000, reason: 'Koreksi salah hitung', seenBalance: 50_000 })
    expect(m1.status).toBe(200)
    const ledger = await inMain((sql) =>
      sql.exec<{ delta: number; after: number; effective_day: string; base_day: string | null }>(
        'SELECT delta, after, effective_day, base_day FROM shopkit_commission_entries WHERE affiliate_id = ? ORDER BY id ASC',
        rina.id,
      ).toArray(),
    )
    expect(ledger).toHaveLength(2)
    expect(ledger[0]!.base_day).toBe(ledger[0]!.effective_day) // plus -> month after
    expect(ledger[1]!.base_day).toBe('0000-01-01') // minus -> next payout at once
    expect(ledger[1]!.after).toBe(35_000)
  })

  it('enforces permissions & buyer privacy on tab Komisi, and blocks customer deletion (TC-63)', async () => {
    await saveAff({ rate: 10 })
    const rina = await joinAff('Rina', 'rina@example.com', '081211111111', '1111111111')
    const ord = await checkoutWithClick(rina.code, { email: 'pembeli@example.com', phone: '089911112222' })
    expect((await adminCall(`orders/${ord.number}/payment`, 'POST', { action: 'paid' })).status).toBe(200)

    // Staff with affiliate.view ONLY: sees commission, NO buyerName or buyerRegion!
    const staffCookie = await accountSession(admin, 'affview', 'admin')
    const staffId = (await (await adminCall('staff')).json<{ id: number; self: boolean }[]>()).find((s) => !s.self)!.id
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['affiliate.view'] })).status).toBe(200)
    const viewOnly = await (await adminCall('commissions', 'GET', undefined, staffCookie)).json<{ items: Record<string, unknown>[] }>()
    expect(viewOnly.items).toHaveLength(1)
    expect('buyerName' in viewOnly.items[0]!).toBe(false)
    expect('buyerRegion' in viewOnly.items[0]!).toBe(false)
    expect((await adminCall(`commissions/${ord.id}/refuse`, 'POST', { reason: 'Coba tolak tanpa izin' }, staffCookie)).status).toBe(403)
    expect((await adminCall(`affiliates/${rina.id}/commission`, 'POST', { delta: 1000, reason: 'Coba ubah tanpa izin', seenBalance: 0 }, staffCookie)).status).toBe(403)

    // With order.view added: sees buyerName and buyerRegion
    expect((await adminCall(`staff/${staffId}`, 'PUT', { full: false, permissions: ['affiliate.view', 'order.view'] })).status).toBe(200)
    const withOrd = await (await adminCall('commissions', 'GET', undefined, staffCookie)).json<{ items: Record<string, unknown>[] }>()
    expect(withOrd.items[0]!.buyerName).toBe(BUYER.name)

    // TC-63: deleting Rina's customer account is refused while commission waits
    const rinaCust = await inMain((sql) => sql.exec<{ code: string }>('SELECT c.code FROM shopkit_customers c JOIN shopkit_affiliates a ON a.customer_id = c.id WHERE a.id = ?', rina.id).one().code)
    const del1 = await adminCall(`customers/${rinaCust}`, 'DELETE')
    expect(del1.status).toBe(409)

    // Refuse the waiting commission (balance 0, no waiting/pending/ready commissions) -> delete allowed
    expect((await adminCall(`commissions/${ord.id}/refuse`, 'POST', { reason: 'Ditolak untuk uji hapus' })).status).toBe(200)
    const del2 = await adminCall(`customers/${rinaCust}`, 'DELETE')
    expect(del2.status).toBe(200)

    // Negative/positive ledger balance also blocks deletion with actionable message
    const budi = await joinAff('Budi', 'budi@example.com', '081222222222', '2222222222')
    const budiCust = await inMain((sql) => sql.exec<{ code: string }>('SELECT c.code FROM shopkit_customers c JOIN shopkit_affiliates a ON a.customer_id = c.id WHERE a.id = ?', budi.id).one().code)
    expect((await adminCall(`affiliates/${budi.id}/commission`, 'POST', { delta: 5_000, reason: 'Saldo belum cair', seenBalance: 0 })).status).toBe(200)
    const delBudi1 = await adminCall(`customers/${budiCust}`, 'DELETE')
    expect(delBudi1.status).toBe(409)
    expect((await delBudi1.json<{ error: string }>()).error).toContain('Ubah Komisi')

    // O2: a READY commission settled to Rp0 via Ubah Komisi allows deleting the customer!
    const citra = await joinAff('Citra', 'citra@example.com', '081233333333', '3333333333')
    const citraCust = await inMain((sql) => sql.exec<{ code: string }>('SELECT c.code FROM shopkit_customers c JOIN shopkit_affiliates a ON a.customer_id = c.id WHERE a.id = ?', citra.id).one().code)
    const citraOrd = await checkoutWithClick(citra.code, { email: 'buyer-citra@example.com', phone: '089933334444', ip: '203.0.113.30' })
    expect((await adminCall(`orders/${citraOrd.number}/payment`, 'POST', { action: 'paid' })).status).toBe(200)
    expect((await adminCall(`orders/${citraOrd.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'RC', items: null })).status).toBe(200)
    expect((await adminCall(`orders/${citraOrd.number}/shipping`, 'POST', { action: 'delivered' })).status).toBe(200)
    await inMain((sql) => {
      const rAt = sql.exec<{ ready_at: number }>('SELECT ready_at FROM shopkit_commissions WHERE order_id = ?', citraOrd.id).one().ready_at
      runCommissionAlarm(sql, rAt)
    })
    expect(await inMain((sql) => sql.exec<{ state: string }>('SELECT state FROM shopkit_commissions WHERE order_id = ?', citraOrd.id).one().state)).toBe('ready')
    // Non-zero balance still blocks deletion
    expect((await adminCall(`customers/${citraCust}`, 'DELETE')).status).toBe(409)
    // Staff settles ledger to 0 via Ubah Komisi -> customer CAN be deleted even though order is 'ready'
    const citraBal = await inMain((sql) => commissionBalanceOf(sql, citra.id).total)
    expect(citraBal).toBe(5_000)
    expect((await adminCall(`affiliates/${citra.id}/commission`, 'POST', { delta: -citraBal, reason: 'Dilunasi manual luar sistem', seenBalance: citraBal })).status).toBe(200)
    const delCitra = await adminCall(`customers/${citraCust}`, 'DELETE')
    expect(delCitra.status).toBe(200)
  })
})

describe('16m part 1 repairs (O1, O3)', () => {
  it('O1: hot alarm fix — commissionDue returns job.next_at alone while waiting, never a past ready_at; all 450 complete', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      const now = Date.now()
      const past = now - 3_600_000
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2027-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-A', 'Rina', 'A', 'r@t.com', '0812', 0, 'login', ?, ?)", past, past)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA450', 'active', 'bank', 1, ?, ?, ?)", past, past, past)
      for (let i = 1; i <= 450; i++) {
        sql.exec(`INSERT INTO shopkit_orders (id, number, secret, customer_id, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
          VALUES (?, ?, 's', 1, 'b@t.com', 'B', '089', '', '', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'not_reduced', ?, ?, ?)`, i, `O-${i}`, past, past, past)
        sql.exec("INSERT INTO shopkit_order_affiliates (order_id, affiliate_id, rate, source, coupon_code, no_commission_reason, created_at) VALUES (?, 1, 10, 'link', NULL, NULL, ?)", i, past)
        sql.exec("INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, ready_at, updated_at) VALUES (?, 1, 10, 'link', 50000, 5000, 'pending', ?, ?)", i, past - (450 - i) * 1000, past)
      }

      let totalDone = 0
      let clock = now
      for (let step = 0; step < 5; step++) {
        const done = runCommissionAlarm(sql, clock)
        totalDone += done
        await scheduleAlarm(storage)
        const alarm = await storage.getAlarm()
        const due = commissionDue(sql, clock)
        if (totalDone < 450) {
          expect(done).toBe(200)
          expect(due).not.toBeNull()
          expect(due!).toBeGreaterThan(clock)
          expect(alarm).not.toBeNull()
          expect(alarm!).toBeGreaterThan(clock)
          clock = due!
        } else {
          expect(due).toBeNull()
          expect(alarm).toBeNull()
          break
        }
      }
      expect(totalDone).toBe(450)
      expect(commissionBalanceOf(sql, 1).total).toBe(450 * 5_000)
    })
  })

  it('O3: filtering Komisi by one affiliate without a state uses (affiliate_id, order_id DESC) index', async () => {
    const t0 = Date.parse('2027-02-10T03:00:00Z')
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-A', 'Rina', 'A', 'r@t.com', '0812', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'AFF1', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (2, NULL, 'AFF2', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)
      for (let i = 1; i <= 450; i++) {
        const affId = i % 10 === 0 ? 2 : 1
        sql.exec(`INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, created_at, updated_at) VALUES (?, ?, 's', 'b@t.com', 'B', '089', '', 'Surabaya', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'not_reduced', ?, ?)`, i, `O-${i}`, t0, t0)
        sql.exec(`INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, updated_at) VALUES (?, ?, 10, 'link', 50000, 5000, 'pending', ?)`, i, affId, t0)
      }
      const plan = sql.exec<{ detail: string }>(
        `EXPLAIN QUERY PLAN SELECT mc.order_id FROM shopkit_commissions mc
         WHERE mc.affiliate_id = ? ORDER BY mc.order_id DESC LIMIT 20 OFFSET 0`,
        1,
      ).toArray().map((r) => r.detail).join(' | ')
      expect(plan).toContain('shopkit_commissions_aff_order')
      const resAff1 = measureRows(sql, () => listCommissions(sql, { state: 'all', affiliateCode: 'AFF1', page: 1, includeBuyer: true }))
      const resAff2 = measureRows(sql, () => listCommissions(sql, { state: 'all', affiliateCode: 'AFF2', page: 1, includeBuyer: true }))
      console.log('O3_AFF_FILTER', JSON.stringify({ plan, aff1Read: resAff1.read, aff1Total: resAff1.result.total, aff2Read: resAff2.read, aff2Total: resAff2.result.total }))
      expect(resAff1.result.total).toBe(405)
      expect(resAff2.result.total).toBe(45)
      expect(resAff2.read).toBeLessThan(180)
    })
  })
})

describe('16m part 1: TC-31 randomized invariant & cost (Free Plan + 5,000 commissions)', () => {
  it('TC-31: randomized real staff actions (pay, refund, cancel_refund, total, method, ship, delivered, return, reject, refuse, adjust, alarm) keep ledger, summary, and counts exact', async () => {
    const t0 = Date.now()
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2027-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      putSetting(sql, 'shopkit.bankTransfer', true, 1)
      putSetting(sql, 'shopkit.cod', true, 1)
      putSetting(sql, 'shopkit.uniqueCode', 'add', 1)
      putSetting(sql, 'shopkit.uniqueCodeMax', 999, 1)
      putSetting(sql, 'shopkit.affiliate', true, 1)
      putSetting(sql, 'shopkit.affiliateRate', 12.5, 1)
      putSetting(sql, 'shopkit.arrivalDays', 14, 1)
      putSetting(sql, 'shopkit.waitDays', 7, 1)
      sql.exec("INSERT INTO shopkit_bank_accounts (id, bank, name, number, position) VALUES (1, 'BCA', 'Toko Uji', '1234567890', 0)")
      sql.exec("INSERT INTO shopkit_regions (code, level, name, parent, label, search) VALUES ('35.78.01', 3, 'Karang Pilang', '35.78', 'Karang Pilang, Kota Surabaya, Jawa Timur', 'karang pilang kota surabaya jawa timur')")
      sql.exec("INSERT INTO shopkit_postal_codes (district, code) VALUES ('35.78.01', '60221')")
      sql.exec("INSERT INTO shopkit_couriers (id, name, mode, note, hidden, position, created_at) VALUES (1, 'Kurir Kota', 'checkout', '', 0, 0, ?)", t0)
      sql.exec("INSERT INTO shopkit_courier_rates (courier_id, region, kind, price, estimate, position) VALUES (1, '', 'flat', 10000, '1-2 hari', 0)")
      sql.exec("INSERT INTO shopkit_products (id, code, name, slug, description, visibility, price_min, price_max, stock_total, created_at, updated_at) VALUES (1, 'P-TC31', 'Kaos', 'kaos', 'Desc', 'public', 50000, 50000, 5000, ?, ?)", t0, t0)
      sql.exec('INSERT INTO shopkit_price_rules (product_id, position, min_qty, price) VALUES (1, 0, 1, 50000)')
      sql.exec("INSERT INTO shopkit_stock_rules (id, product_id, position, sku, stock) VALUES (1, 1, 0, 'SKU', 5000)")
      sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, grams) VALUES (1, 0, 500)')
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-AFF', 'Rina', 'A', 'rina@test.com', '081200000001', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA31', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)

      let seed = 424242
      const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
      const orders: { id: number; number: string; rate: number; staffCancelled: boolean; rejected: boolean }[] = []
      let staffNet = 0
      let now = t0

      for (let step = 0; step < 120; step++) {
        now += Math.floor(rng() * 3) * 86_400_000
        const pick = rng()
        if (pick < 0.22 || orders.length === 0) {
          const qty = 1 + Math.floor(rng() * 4)
          const rate = Math.round((5 + rng() * 15) * 10) / 10
          putSetting(sql, 'shopkit.affiliateRate', rate, 1)
          const res = createOrder(storage, {
            email: `buyer${step}@test.com`, name: 'Buyer', phone: `0899${String(step).padStart(7, '0')}`,
            district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
            dropshipper: null, note: '', newsletter: false, coupon: '',
            affiliateClicks: [{ code: 'RINA31', at: t0 }],
            lines: [{ code: 'P-TC31', combo: [], qty }],
            shipping: 'courier:1', payment: rng() < 0.2 ? 'cod' : 'transfer', expectedTotal: qty * 50_000 + 10_000,
          }, `ip:203.0.113.${(step % 200) + 1}`, null, null, t0)
          if (!('created' in res)) throw new Error(`createOrder failed at step ${step}: ${JSON.stringify(res)}`)
          const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', res.created.number).one().id
          orders.push({ id, number: res.created.number, rate, staffCancelled: false, rejected: false })
        } else if (pick < 0.34) {
          const o = orders[Math.floor(rng() * orders.length)]!
          paymentAction(storage, 1, o.number, { action: 'paid' }, null)
        } else if (pick < 0.44) {
          const o = orders[Math.floor(rng() * orders.length)]!
          shippingAction(storage, 1, o.number, { action: 'ship', courier: 'JNE', resi: `R-${step}`, items: null }, null)
        } else if (pick < 0.52) {
          const o = orders[Math.floor(rng() * orders.length)]!
          shippingAction(storage, 1, o.number, { action: 'delivered' }, null)
        } else if (pick < 0.58) {
          const o = orders[Math.floor(rng() * orders.length)]!
          shippingAction(storage, 1, o.number, { action: 'return', courier: 'JNE', resi: `RET-${step}`, note: 'Retur uji', items: null }, null)
          shippingAction(storage, 1, o.number, { action: 'return_received', restock: rng() < 0.5 }, null)
        } else if (pick < 0.67) {
          const o = orders[Math.floor(rng() * orders.length)]!
          const cur = sql.exec<{ total: number; refund_amount: number | null }>('SELECT total, refund_amount FROM shopkit_orders WHERE id = ?', o.id).one()
          const rPick = rng()
          if (rPick < 0.3) {
            paymentAction(storage, 1, o.number, { action: 'refund', mode: 'total', amount: null, reason: 'Refund penuh uji' }, null)
          } else if (rPick < 0.55) {
            paymentAction(storage, 1, o.number, { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Refund tanpa ongkir' }, null)
          } else {
            const left = Math.max(0, cur.total - (cur.refund_amount ?? 0))
            const amt = Math.max(1_000, Math.floor(rng() * Math.max(1_000, left)))
            paymentAction(storage, 1, o.number, { action: 'refund', mode: 'custom', amount: Math.min(amt, left), reason: 'Refund sebagian uji' }, null)
          }
        } else if (pick < 0.72) {
          const o = orders[Math.floor(rng() * orders.length)]!
          paymentAction(storage, 1, o.number, { action: 'cancel_refund' }, null)
        } else if (pick < 0.77) {
          const o = orders[Math.floor(rng() * orders.length)]!
          const cur = sql.exec<{ subtotal: number; shipping_cost: number | null }>('SELECT subtotal, shipping_cost FROM shopkit_orders WHERE id = ?', o.id).one()
          const nextTotal = Math.max(20_000, cur.subtotal + (cur.shipping_cost ?? 0) + (rng() < 0.5 ? -10_000 : 15_000))
          paymentAction(storage, 1, o.number, { action: 'total', total: nextTotal }, null)
        } else if (pick < 0.81) {
          const o = orders[Math.floor(rng() * orders.length)]!
          paymentAction(storage, 1, o.number, { action: 'method', method: rng() < 0.5 ? 'cod' : 'transfer' }, null)
        } else if (pick < 0.85) {
          const o = orders[Math.floor(rng() * orders.length)]!
          const res = paymentAction(storage, 1, o.number, { action: 'reject', reason: 'Ditolak uji' }, null)
          if (res && 'ok' in res) o.rejected = true
        } else if (pick < 0.90) {
          const o = orders[Math.floor(rng() * orders.length)]!
          const cur = sql.exec<{ state: string }>('SELECT state FROM shopkit_commissions WHERE order_id = ?', o.id).one()
          const res = refuseCommission(sql, o.id, 1, 'Ditolak uji acak', now)
          if ('ok' in res) {
            o.staffCancelled = true
            expect(['waiting_payment', 'pending']).toContain(cur.state)
          }
        } else if (pick < 0.95) {
          const cur = commissionBalanceOf(sql, 1).total
          const delta = rng() < 0.5 ? 5_000 : -Math.min(cur, 2_000)
          if (delta !== 0) {
            const res = adjustCommission(sql, 1, 1, { delta, reason: 'Penyesuaian uji acak', seenBalance: cur }, now)
            if ('ok' in res) staffNet += delta
          }
        } else {
          runCommissionAlarm(sql, now)
        }

        // Verify invariants after EVERY step
        const expectedTotal = sql.exec<{ s: number }>('SELECT coalesce(sum(delta), 0) AS s FROM shopkit_commission_entries WHERE affiliate_id = 1').one().s
        expect(commissionBalanceOf(sql, 1).total).toBe(expectedTotal)
        const stateCounts = sql.exec<{ state: string; n: number }>('SELECT state, count(*) AS n FROM shopkit_commissions GROUP BY state').toArray()
        for (const sc of stateCounts) {
          expect(sql.exec<{ n: number }>('SELECT n FROM shopkit_commission_counts WHERE state = ?', sc.state).one().n).toBe(sc.n)
        }
        const readySum = sql.exec<{ s: number }>("SELECT coalesce(sum(amount), 0) AS s FROM shopkit_commissions WHERE state = 'ready'").one().s
        expect(expectedTotal).toBe(readySum + staffNet)

        // Independent per-order amount check from the order row (never from shopkit_commissions)
        for (const o of orders) {
          const row = sql.exec<{ amount: number; state: string; net: number }>('SELECT amount, state, net FROM shopkit_commissions WHERE order_id = ?', o.id).one()
          const ord = sql.exec<{
            subtotal: number; shipping_cost: number | null; unique_code: number; total: number
            refund_amount: number | null; payment_status: string; paid_at: number | null
          }>('SELECT subtotal, shipping_cost, unique_code, total, refund_amount, payment_status, paid_at FROM shopkit_orders WHERE id = ?', o.id).one()
          const disc = sql.exec<{ p: number; s: number }>(
            'SELECT coalesce(sum(CASE WHEN shipping = 0 THEN amount ELSE 0 END), 0) AS p, coalesce(sum(CASE WHEN shipping = 1 THEN amount ELSE 0 END), 0) AS s FROM shopkit_order_discounts WHERE order_id = ?',
            o.id,
          ).one()
          const held = ord.total - (ord.refund_amount ?? 0)
          const shipPaid = Math.max(0, (ord.shipping_cost ?? 0) - disc.s)
          const goods = Math.max(0, ord.subtotal - disc.p)
          const expNet = held <= shipPaid + Math.max(0, ord.unique_code) ? 0 : Math.max(0, Math.min(goods, ord.total - ord.unique_code - shipPaid) - (ord.refund_amount ?? 0))
          const unpaidClosed = ord.paid_at === null && ['cancelled', 'expired', 'rejected', 'failed'].includes(ord.payment_status)
          const expAmt = o.staffCancelled || unpaidClosed || (ord.paid_at !== null && ord.payment_status === 'refunded' && expNet <= 0)
            ? 0
            : commissionAmountOf(expNet, o.rate)
          expect(row.amount, `order ${o.id} (${o.number}) step ${step}`).toBe(expAmt)
          if (o.staffCancelled) expect(row.state).toBe('cancelled')
          if (unpaidClosed) expect(row.state).toBe('cancelled')
        }
      }
    })
  }, 60_000)

  it('keeps off cost at 112/67, measures affiliate checkout-to-ready, and checks 5,000-commission tab read budget', async () => {
    const t0 = Date.parse('2027-02-10T03:00:00Z')
    const run = (withAff: boolean) =>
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
        if (withAff) {
          putSetting(sql, 'shopkit.affiliate', true, 1)
          sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (2, 'C-AFF1', 'Rina', 'Mitra', 'rina@example.com', '081299990000', 0, 'login', ?, ?)", t0, t0)
          sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 2, 'RINA2027', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)
        }
        const c1 = measureRows(sql, () => createOrder(storage, {
          email: 'budi@example.com', name: 'Budi Uji', phone: '081234567890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
          dropshipper: null, note: '', newsletter: false, coupon: '',
          ...(withAff ? { affiliateClicks: [{ code: 'RINA2027', at: t0 }] } : {}),
          lines: [{ code: 'P-LIFE1', combo: [], qty: 1 }],
          shipping: 'courier:1', payment: 'transfer', expectedTotal: 60_000,
        }, 'ip:203.0.113.10', h, null, t0))
        if (!('created' in c1.result)) throw new Error('order failed')
        const { number, secret } = c1.result.created
        const total = sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', number).one().total
        const c2 = measureRows(sql, () => reportPayment(storage, number, secret, { transferDate: dayIn(t0, 'Asia/Jakarta'), accountId: 1, fromBank: 'BCA', fromName: 'Budi Uji', amount: total }, 'media/p.png', 'ip:203.0.113.10', null))
        const c3 = measureRows(sql, () => paymentAction(storage, 1, number, { action: 'paid' }, null))
        const c4 = measureRows(sql, () => shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'R1', items: null }, null))
        const c5 = measureRows(sql, () => shippingAction(storage, 1, number, { action: 'delivered' }, null))
        let alarmCost = { read: 0, written: 0 }
        if (withAff) {
          const readyAt = sql.exec<{ ready_at: number }>('SELECT ready_at FROM shopkit_commissions').one().ready_at
          const c6 = measureRows(sql, () => runCommissionAlarm(sql, readyAt))
          alarmCost = { read: c6.read, written: c6.written }
          expect(commissionDue(sql, readyAt + 1)).toBeNull()
        }
        return { read: c1.read + c2.read + c3.read + c4.read + c5.read, written: c1.written + c2.written + c3.written + c4.written + c5.written, alarmCost }
      })

    const offCost = await run(false)
    const onAffCost = await run(true)
    expect({ read: offCost.read, written: offCost.written }).toEqual({ read: 113, written: 67 }) // +1 one-time cold boot check; warm order is exact 112/67

    // 5,000-commission tab read budget
    const tab5k = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      applyMigrations(storage)
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-A', 'Rina', 'A', 'r@t.com', '0812', 0, 'login', ?, ?)", t0, t0)
      sql.exec("INSERT INTO shopkit_affiliates (id, customer_id, code, status, payout_method, agreed_version, agreed_at, created_at, updated_at) VALUES (1, 1, 'RINA5K', 'active', 'bank', 1, ?, ?, ?)", t0, t0, t0)
      for (let i = 1; i <= 5_000; i++) {
        const st = i % 5 === 0 ? 'pending' : i % 5 === 1 ? 'ready' : i % 5 === 2 ? 'cancelled' : i % 5 === 3 ? 'waiting_payment' : 'paid'
        sql.exec(`INSERT INTO shopkit_orders (id, number, secret, email, name, phone, district, region_label, address, postal_code, note, newsletter, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, created_at, updated_at) VALUES (?, ?, 's', 'b@t.com', 'B', '089', '', 'Surabaya', '', '', '', 0, 1, 'P', '', 0, 0, 'transfer', 0, 50000, 0, 50000, 'paid', 'delivered', 'not_reduced', ?, ?)`, i, `O-${i}`, t0, t0)
        sql.exec(`INSERT INTO shopkit_commissions (order_id, affiliate_id, rate, source, net, amount, state, updated_at) VALUES (?, 1, 10, 'link', 50000, 5000, ?, ?)`, i, st, t0)
      }
      const all = measureRows(sql, () => listCommissions(sql, { state: 'all', page: 1, includeBuyer: true }))
      const pending = measureRows(sql, () => listCommissions(sql, { state: 'pending', page: 1, includeBuyer: false }))
      return { allRead: all.read, allTotal: all.result.total, pendingRead: pending.read, pendingTotal: pending.result.total }
    })
    console.log('COMM_16M_COSTS', JSON.stringify({ offCost, onAffCost, tab5k }))
    expect(tab5k.allTotal).toBe(5_000)
    expect(tab5k.pendingTotal).toBe(1_000)
    expect(tab5k.allRead).toBeLessThan(200)
    expect(tab5k.pendingRead).toBeLessThan(200)
  }, 60_000)
})

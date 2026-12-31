// Paket B Stage 2 (16g): Paying with customer balance.
// Proves dueOf/effectivePaymentMethod TS+SQL parity, TC-43 (race, idempotency, seenBalance, off, staff session),
// TC-44 (partial with kode unik add/subtract, COD, Duitku), TC-45 (full balance payment, digital, preorder),
// TC-46 (every order end returns once), TC-47 (late payment reclaim & never-drop money), 16i guards,
// TC-31 random simulation, and exact row costs (off / on unused / on used).
import { describe, expect, it, vi } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { call } from '../../../tests/helpers'
import { adjustBalance, balanceOverview, balanceSettings, reconcileBalances, runBalanceAlarm, saveBalanceSettings } from './balance'
import { expireDue } from './expiry'
import { balanceOf, postBalance } from './ledger'
import { applyTransaction, startOnline } from './online'
import { listOrders, getAdminOrder, paymentAction, editOrder, refundPreview, shippingAction } from './order-admin'
import { BUYER, productInput, readyStore } from './order.sample'
import { cancelOrder, checkoutPreview, createOrder, storeInvoice } from './orders'
import { dueOf, effectivePaymentMethod, ORDER_DUE_SQL, ORDER_METHOD_SQL } from './payment'
import { inMain, poShop } from './po.sample'
import { dayIn } from './report'
import { savePointSettings } from './points'
import { deleteCustomer } from './customers'

const ORIGIN = 'https://toko.example'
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

async function makeCustomerSession(customerId: number, staffId: number | null = null, now = Date.now()) {
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)',
      hash, customerId, now, now + 86_400_000 * 365, staffId,
    )
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

async function setupBalanceShop(stock = 10) {
  const s = await poShop()
  const store = await readyStore(s.admin, stock)
  // Enable COD & Duitku sandbox keys too.
  await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: s.admin, body: {
    bankTransfer: true, instructions: '', uniqueCode: 'add', uniqueCodeMax: 500,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }],
    cod: true, codNote: 'Siapkan uang pas.', online: true,
  } })
  const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
  const sitiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id)
  const budiSess = await makeCustomerSession(budiId)
  const sitiSess = await makeCustomerSession(sitiId)
  const staffSess = await makeCustomerSession(budiId, 1)
  await inMain((sql) => {
    putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
    putSetting(sql, 'shopkit.duitkuMode', 'sandbox', null)
    putSetting(sql, 'shopkit.duitkuMerchantCode', 'D12345', null)
    sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('shopkit.duitkuApiKey', 'enc:test', 0) ON CONFLICT (key) DO UPDATE SET value = 'enc:test'")
    saveBalanceSettings(sql, 1, true, 12, ORIGIN)
  })
  return { ...s, ...store, budiId, sitiId, budiSess, sitiSess, staffSess }
}

describe('Paket B 16g: Paying with customer balance', () => {
  it('dueOf and effectivePaymentMethod TS helpers match their SQL twins on every combination', async () => {
    await poShop()
    await inMain((sql) => {
      const cases: { total: number | null; used: number; method: 'transfer' | 'online' | 'cod'; full: number }[] = [
        { total: null, used: 0, method: 'transfer', full: 0 },
        { total: null, used: 10_000, method: 'cod', full: 0 },
        { total: 60_000, used: 0, method: 'transfer', full: 0 },
        { total: 60_000, used: 20_000, method: 'online', full: 0 },
        { total: 60_000, used: 60_000, method: 'transfer', full: 1 },
        { total: 60_000, used: 80_000, method: 'cod', full: 1 },
        { total: 0, used: 0, method: 'online', full: 0 },
      ]
      for (const [idx, c] of cases.entries()) {
        sql.exec(
          `INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
             shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
             payment_status, shipping_status, stock_status, balance_used, balance_state, balance_full, created_at, updated_at)
           VALUES (?, 's', 'a@b.com', 'A', '0812', '35.78.01', 'R', 'Jl', '60111',
             'K', '', 10000, 100, ?, 0, 50000, 0, ?, 'unpaid', 'unshipped', 'not_reduced', ?, ?, ?, 1, 1)`,
          `PAR-${idx}`, c.method, c.total, c.used, c.used > 0 ? 'held' : 'none', c.full,
        )
        const row = sql.exec<{ due: number | null; meth: string }>(
          `SELECT ${ORDER_DUE_SQL} AS due, ${ORDER_METHOD_SQL} AS meth FROM shopkit_orders o WHERE o.number = ?`,
          `PAR-${idx}`,
        ).one()
        expect(row.due).toBe(dueOf(c.total, c.used))
        expect(row.meth).toBe(effectivePaymentMethod(c.method, c.full))
      }
    })
  })

  it('TC-43: races, idempotency key, stale seenBalance, balance off, staff session, and manual shipping', async () => {
    const s = await setupBalanceShop(5)
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 100_000, reason: 'Saldo awal', seen: 0 }, ORIGIN)
    })

    // Staff "Login Sebagai Pelanggan" cannot see or use balance.
    const staffPreview = await inMain((sql) => checkoutPreview(sql, [{ code: s.product.code, combo: [], qty: 1 }], '35.78.01', s.staffSess.hash, {
      shipping: `courier:${s.courier.id}`, payment: 'balance', coupon: '', email: s.budi.email,
    }))
    expect('cart' in staffPreview && staffPreview.balance).toBeNull()
    const staffTry = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, coupon: '', seenBalance: 100_000,
    }, 'ip-1', s.staffSess.hash))
    expect(staffTry).toMatchObject({ conflict: { error: 'Saldo tidak bisa dipakai lewat Login Sebagai Pelanggan.' } })

    // Stale seenBalance writes NOTHING (no order, stock, coupon, or number).
    const beforeOrders = await inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_orders').one().n)
    const stale = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, coupon: '', seenBalance: 90_000,
    }, 'ip-1', s.budiSess.hash))
    expect(stale).toMatchObject({ conflict: { error: 'Saldomu baru saja berubah. Muat ulang halaman checkout.' } })
    expect(await inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_orders').one().n)).toBe(beforeOrders)

    // Two checkouts for Rp60.000 each with Rp100.000 balance: exactly one succeeds.
    const [r1, r2] = await Promise.all([
      call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.10', cookie: s.budiSess.cookie, body: {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, seenBalance: 100_000, checkoutKey: 'key-race-1',
      } }),
      call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.11', cookie: s.budiSess.cookie, body: {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, seenBalance: 100_000, checkoutKey: 'key-race-2',
      } }),
    ])
    expect([r1.status, r2.status].sort()).toEqual([201, 409])
    const created = (r1.status === 201 ? await r1.json() : await r2.json()) as { number: string; secret: string; url: string }
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(40_000)

    // Stock reduced exactly once (5 -> 4).
    const stock = await inMain((sql) => sql.exec<{ stock: number }>(
      'SELECT r.stock FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.code = ? LIMIT 1',
      s.product.code,
    ).one().stock)
    expect(stock).toBe(4)

    // Retry with the same checkoutKey returns the same order without taking balance again.
    const winnerKey = r1.status === 201 ? 'key-race-1' : 'key-race-2'
    const retry = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.12', cookie: s.budiSess.cookie, body: {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, seenBalance: 100_000, checkoutKey: winnerKey,
    } })
    expect(retry.status).toBe(201)
    expect(await retry.json()).toEqual(created)
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(40_000)

    // Manual shipping ("Dihitung oleh Staf") refuses balance.
    const manualRes = await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: s.admin, body: {
      name: 'Hitung Staf', mode: 'staff', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 0, estimate: '' }],
    } })
    expect(manualRes.status).toBe(201)
    const manual = await manualRes.json<{ id: number }>()
    const manualTry = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${manual.id}`, payment: 'transfer', expectedTotal: 50_000, coupon: '', useBalance: true, seenBalance: 40_000,
    }, 'ip-2', s.budiSess.hash))
    expect(manualTry).toMatchObject({ errors: { payment: 'Saldo belum bisa dipakai kalau ongkir dihitung staf.' } })

    // Switching Saldo Pelanggan off refuses checkout with balance.
    await inMain((sql) => saveBalanceSettings(sql, 1, false))
    const offTry = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 40_000,
    }, 'ip-3', s.budiSess.hash))
    expect(offTry).toMatchObject({ conflict: { error: 'Saldo Pelanggan sedang dimatikan.' } })
    expect(await inMain((sql) => reconcileBalances(sql).ok)).toBe(true)
  })

  it('TC-44: partial balance applies kode unik on Sisa bayar, blocks online < Rp10k, matches invoice/admin/Duitku, and respects allowPartial', async () => {
    const s = await setupBalanceShop(10)
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 55_000, reason: 'Kredit sebagian', seen: 0 }, ORIGIN)
    })

    // Online remainder Rp60.000 - Rp55.000 = Rp5.000 < Rp10.000: refused!
    const lowOnline = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 55_000,
    }, 'ip-o1', s.budiSess.hash))
    expect(lowOnline).toMatchObject({ errors: { payment: 'Sisa yang dibayar online minimal Rp10.000. Pilih metode lain, atau jangan pakai saldo.' } })

    // allowPartial = false refuses partial checkout.
    await inMain((sql) => saveBalanceSettings(sql, 1, true, 12, ORIGIN, Date.now(), false))
    const noPartial = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 55_000,
    }, 'ip-p1', s.budiSess.hash))
    expect(noPartial).toMatchObject({ errors: { payment: 'Pembayaran sebagian dengan saldo sedang tidak diizinkan.' } })
    await inMain((sql) => saveBalanceSettings(sql, 1, true, 12, ORIGIN, Date.now(), true))

    // Transfer with kode unik 'add': total = 60.000 + code, dueOf = 5.000 + code.
    const tr = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.20', cookie: s.budiSess.cookie, body: {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, useBalance: true, seenBalance: 55_000,
    } })
    expect(tr.status).toBe(201)
    const created = await tr.json<{ number: string; secret: string }>()
    const inv = await inMain((sql) => storeInvoice(sql, created.number, created.secret)!)
    const adm = await inMain((sql) => getAdminOrder(sql, created.number)!)
    expect(inv.balanceUsed).toBe(55_000)
    expect(inv.uniqueCode).toBeGreaterThan(0)
    expect(inv.total).toBe(60_000 + inv.uniqueCode)
    expect(inv.amountDue).toBe(5_000 + inv.uniqueCode)
    expect(adm.amountDue).toBe(inv.amountDue)

    const html = await (await call(`/invoice/${created.number}?s=${created.secret}`)).text()
    expect(html).toContain('Sisa yang harus ditransfer')
    expect(html).toContain('Saldo dipakai')
    expect(html).toContain('Sisa bayar')

    // 16i guards: refund, total, method, and editOrder are refused while balance is held.
    await inMain((sql, storage) => {
      const blocked = 'Order yang memakai saldo belum bisa diubah atau direfund di versi ini.'
      expect(paymentAction(storage, 1, created.number, { action: 'total', total: 70_000 })).toEqual({ status: 409, error: blocked })
      expect(paymentAction(storage, 1, created.number, { action: 'method', method: 'cod' })).toEqual({ status: 409, error: blocked })
      expect(editOrder(storage, 1, created.number, {
        items: [{ position: 0, qty: 1, price: 60_000 }], name: 'Budi', phone: '081234567890', email: s.budi.email,
        pickup: false, district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        shippingName: 'Kurir Kota', shippingCost: 10_000, shippingEstimate: '', dropshipper: null,
      })).toEqual({ status: 409, error: blocked })
      expect(paymentAction(storage, 1, created.number, { action: 'paid' })).toEqual({ ok: true })
      expect(paymentAction(storage, 1, created.number, { action: 'refund', mode: 'total', amount: null, reason: 'Coba refund' })).toEqual({ status: 409, error: blocked })
    })

    // Online payment with remainder >= Rp10.000: Duitku receives exact Sisa bayar.
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.siti.code, { direction: 'add', amount: 25_000, reason: 'Saldo Siti', seen: 0 }, ORIGIN)
    })
    const on = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 25_000,
    }, 'ip-siti', s.sitiSess.hash))
    expect('created' in on).toBe(true)
    if (!('created' in on)) return
    const onInv = await inMain((sql) => storeInvoice(sql, on.created.number, on.created.secret)!)
    expect(onInv.total).toBe(60_000)
    expect(onInv.balanceUsed).toBe(25_000)
    expect(onInv.amountDue).toBe(35_000)
  })

  it('TC-45: full balance pays immediately (paid, no kode unik, no expiry, digital ready, list filter finds balance)', async () => {
    const s = await setupBalanceShop(10)
    // Digital product too.
    const dig = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: s.admin, body: productInput(5, {
      name: 'Ebook', trackStock: false, digital: true, digitalNote: 'Terima kasih', digitalFiles: [{ kind: 'link', name: 'Unduh', url: 'https://example.com/file' }], weightRules: [{ opts: [], grams: 0 }],
      priceRules: [{ opts: [], minQty: 1, price: 30_000, compareAt: null, cost: null }],
    }) })).json<{ code: string }>()

    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 100_000, reason: 'Hadiah penuh', seen: 0 }, ORIGIN)
    })
    const res = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.30', cookie: s.budiSess.cookie, body: {
      ...BUYER, email: s.budi.email, lines: [{ code: dig.code, combo: [], qty: 1 }],
      shipping: 'digital', payment: 'balance', expectedTotal: 30_000, seenBalance: 100_000,
    } })
    expect(res.status).toBe(201)
    const created = await res.json<{ number: string; secret: string }>()
    const inv = await inMain((sql) => storeInvoice(sql, created.number, created.secret)!)
    expect(inv.paymentStatus).toBe('paid')
    expect(inv.paymentMethod).toBe('balance')
    expect(inv.balanceFull).toBe(true)
    expect(inv.balanceUsed).toBe(30_000)
    expect(inv.amountDue).toBe(0)
    expect(inv.uniqueCode).toBe(0)
    expect(inv.expiresAt).toBeNull()
    expect(inv.digital?.ready).toBe(true)
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(70_000)

    const listed = await inMain((sql) => listOrders(sql, '?method=balance'))
    expect(listed.items.map((i) => i.number)).toEqual([created.number])
    expect(listed.items[0]!.payment_method).toBe('balance')
  })

  it('TC-46: every order end returns held balance exactly once (cancel, reject, staff expire, alarm expire, COD return) and blocks deleteCustomer', async () => {
    const s = await setupBalanceShop(20)
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 200_000, reason: 'Modal uji', seen: 0 }, ORIGIN)
    })

    const makePartial = async (payment: 'transfer' | 'cod', ip: string) => {
      const bal = await inMain((sql) => balanceOf(sql, s.budiId))
      const res = await call('/api/shopkit/checkout', { method: 'POST', ip, cookie: s.budiSess.cookie, body: {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment, expectedTotal: 60_000, useBalance: true, seenBalance: Math.min(bal, 10_000),
      } })
      const body = await res.json<{ number: string; secret: string }>()
      expect(res.status, JSON.stringify(body)).toBe(201)
      return body
    }

    // Seed Budi with 10k before each end so every order is partial (10k balance + 50k cash/transfer).
    const resetTo10k = async () => inMain((sql) => {
      const cur = balanceOf(sql, s.budiId)
      if (cur !== 10_000) postBalance(sql, { customerId: s.budiId, delta: 10_000 - cur, kind: 'staff', reason: 'Reset', at: Date.now() })
    })

    // 1. Customer cancel
    await resetTo10k()
    const o1 = await makePartial('transfer', '203.0.113.41')
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(0)
    // Deleting customer while holding balance order is refused!
    expect(await inMain((sql) => deleteCustomer(sql, s.budi.code))).toMatchObject({
      status: 409,
      error: `Pelanggan ini masih punya pesanan (#${o1.number}) yang memakai saldo. Selesaikan dulu.`,
    })
    await inMain((_sql, storage) => {
      expect(cancelOrder(storage, o1.number, o1.secret, 'ip-c1')).toEqual({ ok: true })
    })
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(10_000)

    // 2. Staff reject
    const o2 = await makePartial('transfer', '203.0.113.42')
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, o2.number, { action: 'reject', reason: 'Stok habis' })).toEqual({ ok: true })
    })
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(10_000)

    // 3. Staff expire
    const o3 = await makePartial('transfer', '203.0.113.43')
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, o3.number, { action: 'expire' })).toEqual({ ok: true })
    })
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(10_000)

    // 4. Alarm expire
    const o4 = await makePartial('transfer', '203.0.113.44')
    await inMain((sql, storage) => {
      const now = Date.now()
      sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', now - 1_000, o4.number)
      expect(expireDue(storage, now)).toBe(1)
      expect(expireDue(storage, now + 1_000)).toBe(0) // second pass returns nothing twice
    })
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(10_000)

    // 5. Unpaid COD order returned (return_received)
    const o5 = await makePartial('cod', '203.0.113.45')
    await inMain((_sql, storage) => {
      expect(shippingAction(storage, 1, o5.number, { action: 'ship', courier: 'JNE', resi: 'R1', items: [{ position: 0, qty: 1 }] })).toEqual({ ok: true })
      expect(shippingAction(storage, 1, o5.number, { action: 'return', courier: 'JNE', resi: 'RET1', note: 'Ditolak di pintu', items: [{ position: 0, qty: 1 }] })).toEqual({ ok: true })
      expect(balanceOf(storage.sql, s.budiId)).toBe(0) // not yet received
      expect(shippingAction(storage, 1, o5.number, { action: 'return_received', restock: true })).toEqual({ ok: true })
    })
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(10_000)
    expect(await inMain((sql) => reconcileBalances(sql).ok)).toBe(true)
  })

  it('TC-47: late payment re-takes returned balance when available, else refuses staff or moves online payment to refund_requested', async () => {
    const s = await setupBalanceShop(10)
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Saldo awal', seen: 0 }, ORIGIN)
    })

    // Order A expires (20k returns), staff marks paid while 20k is still there -> re-takes 20k!
    const a = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-a', s.budiSess.hash))
    expect('created' in a).toBe(true)
    if (!('created' in a)) return
    await inMain((sql, storage) => {
      paymentAction(storage, 1, a.created.number, { action: 'expire' })
      expect(balanceOf(sql, s.budiId)).toBe(20_000)
      expect(paymentAction(storage, 1, a.created.number, { action: 'paid' })).toEqual({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(0)
      expect(getAdminOrder(sql, a.created.number)?.balanceState).toBe('held')
    })

    // Order B expires, balance is spent elsewhere, staff Tandai Terbayar is refused!
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Saldo B', seen: 0 }, ORIGIN)
    })
    const b = await inMain((sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-b', s.budiSess.hash))
    expect('created' in b).toBe(true)
    if (!('created' in b)) return
    await inMain((sql, storage) => {
      paymentAction(storage, 1, b.created.number, { action: 'expire' })
      // Spend the returned 20k via staff minus.
      adjustBalance(storage, 1, s.budi.code, { direction: 'subtract', amount: 20_000, reason: 'Terpakai', seen: 20_000 }, ORIGIN)
      expect(paymentAction(storage, 1, b.created.number, { action: 'paid' })).toEqual({
        status: 409,
        error: 'Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi.',
      })
      // Now Duitku reports the buyer paid Rp40.000 online: MUST become refund_requested, never dropped!
      const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', b.created.number).one().id
      const pid = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, 'MO-B', 40000, 9999999999999, 1) RETURNING id",
        oid,
      ).one().id
      applyTransaction(storage, pid, { ok: true, state: 'paid', amount: 40_000, reference: 'REF-B' })
      const ord = getAdminOrder(sql, b.created.number)!
      expect(ord.paymentStatus).toBe('refund_requested')
      expect(ord.refundReason).toBe('Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi.')
      expect(ord.paidAt).not.toBeNull()
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('TC-31: random balance order lifecycle preserves ledger, totals, and per-order money+balance=total invariants', async () => {
    const s = await setupBalanceShop(500)
    const next = rng(20270101)
    let now = atWib('2027-01-01T10:00:00')
    const customers = [
      { id: s.budiId, code: s.budi.code, email: s.budi.email, hash: s.budiSess.hash },
      { id: s.sitiId, code: s.siti.code, email: s.siti.email, hash: s.sitiSess.hash },
    ]
    const openOrders: { number: string; secret: string; customerIdx: number }[] = []

    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, now, true)
      for (let step = 0; step < 120; step++) {
        now += Math.floor(next() * 3) * 86_400_000
        const roll = next()
        if (roll < 0.25) {
          const c = customers[Math.floor(next() * customers.length)]!
          postBalance(sql, { customerId: c.id, delta: (1 + Math.floor(next() * 4)) * 20_000, kind: 'staff', reason: `Top ${step}`, at: now })
        } else if (roll < 0.35) {
          runBalanceAlarm(sql, now)
        } else if (roll < 0.70) {
          const ci = Math.floor(next() * customers.length)
          const c = customers[ci]!
          const today = dayIn(now, 'Asia/Jakarta')
          const avail = sql.exec<{ amount: number; valid_until: string | null }>(
            'SELECT amount, valid_until FROM shopkit_customer_balances WHERE customer_id = ?', c.id,
          ).toArray()[0]
          const usable = avail && (!avail.valid_until || today <= avail.valid_until) ? avail.amount : 0
          const mode = next()
          const payment = usable >= 60_000 && mode < 0.4 ? 'balance' : mode < 0.7 ? 'transfer' : 'cod'
          const useBalance = payment !== 'balance' && usable > 0 && usable < 60_000 && next() < 0.8
          const res = createOrder(storage, {
            ...BUYER, email: c.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
            shipping: `courier:${s.courier.id}`, payment, expectedTotal: 60_000, coupon: '',
            ...(payment === 'balance' || useBalance ? { useBalance, seenBalance: usable } : {}),
          }, `ip-rnd-${step}`, c.hash, null, now)
          if ('created' in res) openOrders.push({ ...res.created, customerIdx: ci })
        } else if (openOrders.length > 0) {
          const pick = openOrders[Math.floor(next() * openOrders.length)]!
          const act = next()
          if (act < 0.25) cancelOrder(storage, pick.number, pick.secret, `ip-c-${step}`)
          else if (act < 0.5) paymentAction(storage, 1, pick.number, { action: 'reject', reason: 'Batal acak' })
          else if (act < 0.75) paymentAction(storage, 1, pick.number, { action: 'expire' })
          else paymentAction(storage, 1, pick.number, { action: 'paid' })
        }

        // Check invariants every step.
        expect(reconcileBalances(sql).ok).toBe(true)
        const orders = sql.exec<{ total: number | null; balance_used: number; balance_state: string; balance_full: number }>(
          'SELECT total, balance_used, balance_state, balance_full FROM shopkit_orders',
        ).toArray()
        for (const o of orders) {
          if (o.balance_used === 0) expect(o.balance_state).toBe('none')
          if (o.balance_full === 1) expect(o.balance_used).toBe(o.total)
          if (o.total !== null) expect(dueOf(o.total, o.balance_used)! + o.balance_used).toBe(o.total)
        }
      }
    })
  })

  it('measures checkout row cost with balance off, on without use, and on with use', async () => {
    const s = await setupBalanceShop(20)
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Bench', seen: 0 }, ORIGIN)
    })

    // 1. Off
    await inMain((sql) => saveBalanceSettings(sql, 1, false))
    const off = await inMain((sql, storage) => measureRows(sql, () => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-m1', s.budiSess.hash)))

    // 2. On, without use
    await inMain((sql) => saveBalanceSettings(sql, 1, true))
    const onUnused = await inMain((sql, storage) => measureRows(sql, () => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-m2', s.budiSess.hash)))

    // 3. On, with partial balance
    const onUsed = await inMain((sql, storage) => measureRows(sql, () => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
      useBalance: true, seenBalance: 20_000, checkoutKey: 'bench-key-1',
    }, 'ip-m3', s.budiSess.hash)))

    expect('created' in off.result && 'created' in onUnused.result && 'created' in onUsed.result).toBe(true)
    console.log('ORDER_BALANCE_CHECKOUT_COST:', JSON.stringify({
      off: { read: off.read, written: off.written },
      onUnused: { read: onUnused.read, written: onUnused.written },
      onUsed: { read: onUsed.read, written: onUsed.written },
    }))
  })

  it('G1: late online payment after balance returned caps refund, refundPreview, refund_item, turnover, and points at money received', async () => {
    const s = await setupBalanceShop(20)
    await inMain((_sql, storage) => {
      // Enable points (Rp10.000 per point, paid immediately) so we verify points too.
      const today = dayIn(Date.now(), 'Asia/Jakarta')
      const res = savePointSettings(storage, 1, {
        enabled: true, for: 'all',
        per: 10_000, when: 'paid', arrivalDays: 7, waitDays: 0,
        yearly: false, until: '01-31', from: today,
      }, Date.now(), ORIGIN)
      expect(res).toEqual({ ok: true })
    })

    const placePartialOnline = async (email: string, hash: string, ip: string, bal: number, extra: { lines?: { code: string; combo: number[]; qty: number }[]; expectedTotal?: number; po?: string } = {}) => {
      const res = await inMain((sql, storage) => {
        const cId = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE email = ?', email).one().id
        const cur = balanceOf(sql, cId)
        if (cur !== bal) postBalance(sql, { customerId: cId, delta: bal - cur, kind: 'staff', reason: 'Set G1', at: Date.now() })
        return createOrder(storage, {
          ...BUYER, email, lines: extra.lines ?? [{ code: s.product.code, combo: [], qty: 1 }],
          shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: extra.expectedTotal ?? 60_000, coupon: '',
          useBalance: true, seenBalance: bal, ...(extra.po ? { po: extra.po } : {}),
        }, ip, hash)
      })
      expect('created' in res).toBe(true)
      if (!('created' in res)) throw new Error('expected created')
      return res.created
    }

    const lateOnlinePay = async (number: string, amount: number, mo: string) => inMain((sql, storage) => {
      const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
      const pid = sql.exec<{ id: number }>(
        "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, ?, ?, 9999999999999, 1) RETURNING id",
        oid, mo, amount,
      ).one().id
      applyTransaction(storage, pid, { ok: true, state: 'paid', amount, reference: `REF-${mo}` })
    })

    // Way 1: cancelled (total 60k = 20k balance + 40k online, goods 50k + shipping 10k)
    const oCancel = await placePartialOnline(s.budi.email, s.budiSess.hash, 'ip-g1-1', 20_000)
    await inMain((_sql, storage) => { expect(cancelOrder(storage, oCancel.number, oCancel.secret, 'ip-g1-1')).toEqual({ ok: true }) })
    await lateOnlinePay(oCancel.number, 40_000, 'MO-G1-CANCEL')

    // Way 2: rejected
    const oReject = await placePartialOnline(s.budi.email, s.budiSess.hash, 'ip-g1-2', 20_000)
    await inMain((_sql, storage) => { expect(paymentAction(storage, 1, oReject.number, { action: 'reject', reason: 'Batal uji' })).toEqual({ ok: true }) })
    await lateOnlinePay(oReject.number, 40_000, 'MO-G1-REJECT')

    // Way 3: expired and returned balance spent
    const oExpSpent = await placePartialOnline(s.budi.email, s.budiSess.hash, 'ip-g1-3', 20_000)
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, oExpSpent.number, { action: 'expire' })).toEqual({ ok: true })
      const cur = balanceOf(sql, s.budiId)
      postBalance(sql, { customerId: s.budiId, delta: -cur, kind: 'staff', reason: 'Terpakai', at: Date.now() })
    })
    await lateOnlinePay(oExpSpent.number, 40_000, 'MO-G1-EXPSPENT')

    // Way 4: expired PO without room (another order takes the partner's committed qty)
    const p = await s.period()
    await p.fill(s.budi, [1, 1])
    await p.open(10)
    const oPoNoRoom = await placePartialOnline(s.budi.email, s.budiSess.hash, 'ip-g1-4', 20_000, {
      lines: [{ code: s.a.code, combo: [], qty: 1 }, { code: s.b.code, combo: [], qty: 1 }],
      expectedTotal: 70_000, po: p.code,
    })
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, oPoNoRoom.number, { action: 'expire' })).toEqual({ ok: true })
    })
    // Take the PO commitment with a replacement order so poHasRoom is false on the expired one.
    await s.pay(p, s.budi, [1, 1])
    await lateOnlinePay(oPoNoRoom.number, 50_000, 'MO-G1-PONOROOM')

    // Check refund limits & preview across all four ways in.
    for (const [label, ord, maxRefund, minusShip] of [
      ['cancelled', oCancel, 40_000, 30_000],
      ['rejected', oReject, 40_000, 30_000],
      ['expired+spent', oExpSpent, 40_000, 30_000],
      ['expired PO no room', oPoNoRoom, 50_000, 40_000],
    ] as const) {
      await inMain((sql, storage) => {
        expect(getAdminOrder(sql, ord.number)?.paymentStatus, label).toBe('refund_requested')
        expect(getAdminOrder(sql, ord.number)?.balanceState, label).toBe('returned')
        // custom above money received is refused
        expect(paymentAction(storage, 1, ord.number, { action: 'refund', mode: 'custom', amount: maxRefund + 1, reason: 'Lebih' }), label)
          .toEqual({ errors: { amount: `Nilai refund maksimal Rp${(maxRefund / 1000).toFixed(3)}.` } })
        expect(refundPreview(sql, ord.number, { mode: 'custom', amount: maxRefund + 1 }), label)
          .toEqual({ errors: { amount: `Nilai refund maksimal Rp${(maxRefund / 1000).toFixed(3)}.` } })
      })
      // Verify 'total' refunds at most maxRefund (not full order total), and 'minus_shipping' refunds maxRefund - shipping.
      if (label === 'cancelled') {
        await inMain((sql, storage) => {
          expect(paymentAction(storage, 1, ord.number, { action: 'refund', mode: 'total', amount: null, reason: 'Refund total' })).toEqual({ ok: true })
          const refunded = sql.exec<{ refund_amount: number }>('SELECT refund_amount FROM shopkit_orders WHERE number = ?', ord.number).one().refund_amount
          expect(refunded).toBe(maxRefund)
          const t = sql.exec<{ net: number }>('SELECT t.net FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.number = ?', ord.number).one()
          expect(t.net).toBe(0)
        })
      } else if (label === 'rejected') {
        await inMain((sql, storage) => {
          expect(paymentAction(storage, 1, ord.number, { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Minus ongkir' })).toEqual({ ok: true })
          const refunded = sql.exec<{ refund_amount: number }>('SELECT refund_amount FROM shopkit_orders WHERE number = ?', ord.number).one().refund_amount
          expect(refunded).toBe(minusShip)
        })
      } else {
        // reject_refund on expired+spent and expired PO no room: turnover & points must count only money received minus shipping.
        await inMain((sql, storage) => {
          expect(paymentAction(storage, 1, ord.number, { action: 'reject_refund', reason: 'Tetap proses' })).toEqual({ ok: true })
          const t = sql.exec<{ net: number }>('SELECT t.net FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.number = ?', ord.number).one()
          expect(t.net, label).toBe(minusShip)
          // Full refund preview on that order must also cap at minusShip points lost (3 pts or 4 pts, not 5 or 6).
          const prev = refundPreview(sql, ord.number, { mode: 'total' })
          expect(prev && !('error' in prev) && !('errors' in prev) ? prev.pointsLost : -1, label).toBe(minusShip / 10_000)
        })
      }
    }

    // Also verify refund_item cap on a PO order with balance_state = 'returned' (expired + spent, poHasRoom = true).
    const p2 = await s.period()
    await p2.fill(s.siti, [1, 1])
    await p2.open(10)
    // Subtotal 60k (item 0 = 40k, item 1 = 20k) + shipping 10k = 70k; balance 40k + online 30k.
    const oPoItem = await placePartialOnline(s.siti.email, s.sitiSess.hash, 'ip-g1-item', 40_000, {
      lines: [{ code: s.a.code, combo: [], qty: 1 }, { code: s.b.code, combo: [], qty: 1 }],
      expectedTotal: 70_000, po: p2.code,
    })
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, oPoItem.number, { action: 'expire' })).toEqual({ ok: true })
      const cur = balanceOf(sql, s.sitiId)
      postBalance(sql, { customerId: s.sitiId, delta: -cur, kind: 'staff', reason: 'Terpakai Siti', at: Date.now() })
    })
    await lateOnlinePay(oPoItem.number, 30_000, 'MO-G1-POITEM')
    await inMain((sql, storage) => {
      // Item 0 costs 40k, but only 30k online cash was received!
      expect(paymentAction(storage, 1, oPoItem.number, { action: 'refund_item', position: 0, amount: 30_001, reason: 'Lebih' }))
        .toEqual({ errors: { amount: 'Nilai refund maksimal Rp30.000.' } })
      expect(refundPreview(sql, oPoItem.number, { position: 0, amount: 30_001 }))
        .toEqual({ errors: { amount: 'Nilai refund maksimal Rp30.000.' } })
      expect(paymentAction(storage, 1, oPoItem.number, { action: 'refund_item', position: 0, amount: 30_000, reason: 'Pas uang diterima' }))
        .toEqual({ ok: true })
    })
  })

  it('G2: full balance payment matches transfer markPaid for every reduceStockOn setting', async () => {
    const s = await setupBalanceShop(50)
    await inMain((_sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 500_000, reason: 'Saldo G2', seen: 0 }, ORIGIN)
    })
    for (const mode of ['checkout', 'buyer_confirm', 'paid', 'shipment'] as const) {
      const startStock = await inMain((sql) => {
        putSetting(sql, 'shopkit.reduceStockOn', mode, null)
        return sql.exec<{ stock: number }>(
          'SELECT r.stock FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.code = ? LIMIT 1', s.product.code,
        ).one().stock
      })

      // Transfer order marked paid by staff.
      const tr = await inMain((_sql, storage) => createOrder(storage, {
        ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
      }, `ip-g2-tr-${mode}`, s.sitiSess.hash))
      expect('created' in tr).toBe(true)
      if (!('created' in tr)) return
      await inMain((_sql, storage) => { expect(paymentAction(storage, 1, tr.created.number, { action: 'paid' })).toEqual({ ok: true }) })
      const stockAfterTransfer = await inMain((sql) => sql.exec<{ stock: number }>(
        'SELECT r.stock FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.code = ? LIMIT 1', s.product.code,
      ).one().stock)
      const trStatus = await inMain((sql) => getAdminOrder(sql, tr.created.number)!.stockStatus)

      // Full balance order.
      const budiBal = await inMain((sql) => balanceOf(sql, s.budiId))
      const bal = await inMain((_sql, storage) => createOrder(storage, {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, coupon: '', seenBalance: budiBal,
      }, `ip-g2-bal-${mode}`, s.budiSess.hash))
      expect('created' in bal).toBe(true)
      if (!('created' in bal)) return
      const balStatus = await inMain((sql) => getAdminOrder(sql, bal.created.number)!.stockStatus)
      const stockAfterBalance = await inMain((sql) => sql.exec<{ stock: number }>(
        'SELECT r.stock FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.code = ? LIMIT 1', s.product.code,
      ).one().stock)

      expect(balStatus, mode).toBe(trStatus)
      if (mode === 'shipment') {
        expect(balStatus, mode).toBe('not_reduced')
        expect(stockAfterTransfer, mode).toBe(startStock)
        expect(stockAfterBalance, mode).toBe(startStock)
        // Ship once: stock decreases by exactly 1.
        await inMain((_sql, storage) => {
          expect(shippingAction(storage, 1, bal.created.number, { action: 'ship', courier: 'JNE', resi: 'G2-RESI', items: null })).toEqual({ ok: true })
        })
        const stockAfterShip = await inMain((sql) => sql.exec<{ stock: number }>(
          'SELECT r.stock FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.code = ? LIMIT 1', s.product.code,
        ).one().stock)
        expect(stockAfterShip, mode).toBe(startStock - 1)
      } else {
        expect(balStatus, mode).toBe('reduced')
        expect(stockAfterTransfer, mode).toBe(startStock - 1)
        expect(stockAfterBalance, mode).toBe(startStock - 2)
      }
    }
  })

  it('G3: full balance payment queues both order_paid (buyer) and staff_new_order (staff) mentioning Saldo without asking to pay', async () => {
    const s = await setupBalanceShop(10)
    await inMain((sql, storage) => {
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
      sql.exec("UPDATE users SET profile_email = 'staf@toko.example' WHERE id = 1")
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 100_000, reason: 'Saldo G3', seen: 0 }, ORIGIN)
    })

    const res = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.88', cookie: s.budiSess.cookie, body: {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, seenBalance: 100_000,
    } })
    expect(res.status).toBe(201)
    const created = await res.json<{ number: string }>()

    const mails = await inMain((sql) => sql.exec<{ to_address: string; ref: string; subject: string; text_body: string }>(
      'SELECT to_address, ref, subject, text_body FROM mail_outbox WHERE ref LIKE ? ORDER BY id',
      `shopkit:order:${created.number}:%`,
    ).toArray())
    expect(mails.map((m) => [m.to_address, m.ref])).toEqual([
      [s.budi.email, `shopkit:order:${created.number}:order_paid`],
      ['staf@toko.example', `shopkit:order:${created.number}:staff_new_order`],
    ])
    const buyerMail = mails[0]!
    const staffMail = mails[1]!
    expect(buyerMail.text_body).not.toMatch(/belum dibayar|bayar atau konfirmasi|menunggu pembayaran/i)
    expect(staffMail.text_body).toContain('Pembayaran: Saldo')
  })
})

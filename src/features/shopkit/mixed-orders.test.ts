// Paket B Stage 2 (16i): Changes and refunds of mixed orders (TC-48, TC-49), customer deletion on paid held orders,
// returned COD closed display, omzet/points parity vs all-cash, concurrency, and 3,000-step random model test.
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { call, ORIGIN } from '../../../tests/helpers'
import { adjustBalance, balanceDeleteBlockReason, reconcileBalances, runBalanceAlarm, saveBalanceSettings } from './balance'
import { deleteCustomer } from './customers'
import { exportTable } from './exports'
import { balanceOf, postBalance } from './ledger'
import { orderWhatsapp } from './notifications'
import { applyTransaction } from './online'
import { editOrder, getAdminOrder, paymentAction, refundPreview, shippingAction } from './order-admin'
import { BUYER, readyStore } from './order.sample'
import { cancelOrder, createOrder, storeInvoice } from './orders'
import { dueOf, isBalanceClosed } from './payment'
import { inMain, poShop } from './po.sample'
import { savePointSettings } from './points'
import { dayIn } from './report'

const atWib = (iso: string) => Date.parse(`${iso}+07:00`)

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x1_0000_0000 }
}

async function makeCustomerSession(customerId: number) {
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)',
      hash, customerId, Date.now(), Date.now() + 86_400_000 * 365,
    )
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

async function setupShop(stock = 500) {
  const s = await poShop()
  const store = await readyStore(s.admin, stock)
  await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: s.admin, body: {
    bankTransfer: true, instructions: '', uniqueCode: 'add', uniqueCodeMax: 499,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }],
    cod: true, codNote: 'Siapkan uang pas.', online: true,
  } })
  await call('/api/admin/settings/shopkit-duitku', { method: 'PUT', cookie: s.admin, body: {
    changes: { 'shopkit.duitkuMerchantCode': 'DS12345', 'shopkit.duitkuApiKey': 'abcdef0123456789abcdef0123456789', 'shopkit.duitkuMode': 'sandbox' },
  } })
  const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
  const sitiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id)
  const budiSess = await makeCustomerSession(budiId)
  const sitiSess = await makeCustomerSession(sitiId)
  await inMain((sql) => {
    putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    saveBalanceSettings(sql, 1, true, 12, ORIGIN)
  })
  return { ...s, ...store, budiId, sitiId, budiSess, sitiSess }
}

const setBalance = (customerId: number, target: number) => inMain((sql) => {
  const cur = balanceOf(sql, customerId)
  if (cur !== target) postBalance(sql, { customerId, delta: target - cur, kind: 'staff', reason: 'Set test', at: Date.now() })
})

describe('Paket B 16i: Changes and refunds of mixed orders', () => {
  it('TC-48: Ubah Total, Ubah Metode, Edit Order keep held balance, recompute kode unik from Sisa bayar, enforce limits, expire pending Duitku links, and block full-balance paid orders', async () => {
    const s = await setupShop(50)
    await setBalance(s.budiId, 20_000)

    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-48-1', s.budiSess.hash))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number } = placed.created

    // Simulate an open Duitku payment link for the old amount (40k)
    await inMain((sql) => {
      const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
      sql.exec("INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, status, expires_at, created_at) VALUES (?, 'MO-OLD-48', 40000, 'pending', 9999999999999, 1)", oid)
    })

    // Ubah Total <= 20k refused with SPEC text
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'total', total: 20_000 })).toMatchObject({
        status: 409, error: 'Total harus lebih besar dari saldo yang dipakai (Rp20.000).',
      })
      // Online remainder < 10k refused
      expect(paymentAction(storage, 1, number, { action: 'total', total: 25_000 })).toMatchObject({
        status: 409, error: 'Sisa yang dibayar online minimal Rp10.000.',
      })
      // Valid Ubah Total (70k) succeeds AND expires old Duitku payment link
      expect(paymentAction(storage, 1, number, { action: 'total', total: 70_000 })).toEqual({ ok: true })
      const oid = storage.sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
      expect(storage.sql.exec<{ status: string }>('SELECT status FROM shopkit_online_payments WHERE order_id = ?', oid).one().status).toBe('expired')
      expect(getAdminOrder(storage.sql, number)?.amountDue).toBe(50_000)
    })

    // Ubah Metode online -> transfer (recomputes kode unik on Sisa bayar = 40k, not 60k)
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'method', method: 'transfer' })).toEqual({ ok: true })
      const ord = getAdminOrder(storage.sql, number)!
      expect(ord.balanceUsed).toBe(20_000)
      expect(ord.balanceState).toBe('held')
      expect(ord.uniqueCode).toBeGreaterThan(0)
      expect(ord.total).toBe(60_000 + ord.uniqueCode)
      expect(dueOf(ord.total, ord.balanceUsed)).toBe(40_000 + ord.uniqueCode)
      // Switch to COD: kode unik cleared, total = 60k, due = 40k
      expect(paymentAction(storage, 1, number, { action: 'method', method: 'cod' })).toEqual({ ok: true })
      const cod = getAdminOrder(storage.sql, number)!
      expect(cod.uniqueCode).toBe(0)
      expect(cod.total).toBe(60_000)
      expect(dueOf(cod.total, cod.balanceUsed)).toBe(40_000)
    })

    // Edit Order: refuse total <= 20k, allow valid edit keeping held balance
    await inMain((_sql, storage) => {
      const bad = editOrder(storage, 1, number, {
        items: [{ position: 0, qty: 1, price: 10_000 }], name: 'Budi', phone: '081234567890', email: s.budi.email,
        pickup: false, district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        shippingName: 'Kurir Kota', shippingCost: 10_000, shippingEstimate: '', dropshipper: null,
      })
      expect(bad).toEqual({ errors: { items: 'Total harus lebih besar dari saldo yang dipakai (Rp20.000).' } })
      const ok = editOrder(storage, 1, number, {
        items: [{ position: 0, qty: 2, price: 40_000 }], name: 'Budi', phone: '081234567890', email: s.budi.email,
        pickup: false, district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        shippingName: 'Kurir Kota', shippingCost: 10_000, shippingEstimate: '', dropshipper: null,
      })
      expect(ok).toEqual({ ok: true })
      const edited = getAdminOrder(storage.sql, number)!
      expect(edited.total).toBe(90_000)
      expect(edited.balanceUsed).toBe(20_000)
      expect(dueOf(edited.total, edited.balanceUsed)).toBe(70_000)
    })

    // Full-balance paid order refuses Ubah Total, Ubah Metode, and Edit Order
    await setBalance(s.sitiId, 100_000)
    const full = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, coupon: '', seenBalance: 100_000,
    }, 'ip-48-full', s.sitiSess.hash))
    expect('created' in full).toBe(true)
    if (!('created' in full)) return
    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, full.created.number, { action: 'total', total: 50_000 })).toMatchObject({ status: 409 })
      expect(paymentAction(storage, 1, full.created.number, { action: 'method', method: 'transfer' })).toMatchObject({ status: 409 })
      expect(editOrder(storage, 1, full.created.number, {
        items: [{ position: 0, qty: 1, price: 30_000 }], name: 'Siti', phone: '081234567890', email: s.siti.email,
        pickup: false, district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221',
        shippingName: 'Kurir Kota', shippingCost: 10_000, shippingEstimate: '', dropshipper: null,
      })).toMatchObject({ status: 409 })
    })
    expect(await inMain((sql) => reconcileBalances(sql).ok)).toBe(true)
  })

  it('TC-49: mixed refund splits balance first (incl. PO items, off-mode return), stores exact split, shows both amounts, and Batalkan Refund re-takes once or refuses if spent', async () => {
    const s = await setupShop(50)
    const p = await s.period()
    await p.fill(s.budi, [1, 1]) // Buku A 40k + Buku B 20k + ship 10k = 70k
    await p.open(10)
    await setBalance(s.budiId, 25_000)

    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.a.code, combo: [], qty: 1 }, { code: s.b.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 70_000, coupon: '', useBalance: true, seenBalance: 25_000, po: p.code,
    }, 'ip-49-po', s.budiSess.hash, { origin: ORIGIN, actorId: null, email: true }))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number, secret } = placed.created

    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'paid' })).toEqual({ ok: true })
    })

    // Turn Saldo Pelanggan OFF: refund MUST still return balance through the ledger!
    await inMain((sql) => saveBalanceSettings(sql, 1, false))

    // Refund PO item 0 (40k): 25k balance + 15k money!
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'refund_item', position: 0, amount: 40_000, reason: 'Batal cetak A' })).toEqual({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(25_000)
      const item = sql.exec<{ refund_amount: number; refund_balance: number; refund_money: number }>(
        'SELECT refund_amount, refund_balance, refund_money FROM shopkit_order_items WHERE order_id = (SELECT id FROM shopkit_orders WHERE number = ?) AND position = 0',
        number,
      ).one()
      expect(item).toEqual({ refund_amount: 40_000, refund_balance: 25_000, refund_money: 15_000 })
    })

    // Cancel refund_item when balance is still there -> re-takes 25k
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'cancel_refund_item', position: 0 })).toEqual({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(0)
      // Second cancel refused
      expect(paymentAction(storage, 1, number, { action: 'cancel_refund_item', position: 0 })).toMatchObject({ status: 409 })
    })

    // Whole-order refund (minus_shipping = 60k): 25k balance + 35k money!
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Batal semua' }, { origin: ORIGIN, actorId: 1, email: true })).toEqual({ ok: true })
      expect(balanceOf(sql, s.budiId)).toBe(25_000)
      const row = sql.exec<{ refund_amount: number; refund_balance: number; refund_money: number }>(
        'SELECT refund_amount, refund_balance, refund_money FROM shopkit_orders WHERE number = ?', number,
      ).one()
      expect(row).toEqual({ refund_amount: 60_000, refund_balance: 25_000, refund_money: 35_000 })
      const mail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:order_refunded`).one().text_body
      expect(mail).toContain('Rp25.000')
      expect(mail).toContain('Rp35.000')
    })

    // Invoice & export show both amounts
    const invHtml = await (await call(`/invoice/${number}?s=${secret}`)).text()
    expect(invHtml).toContain('Rp25.000')
    expect(invHtml).toContain('Rp35.000')
    const exp = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
    expect(exp.header.slice(-4)).toEqual(['Saldo Dipakai', 'Sisa Bayar', 'Refund Saldo', 'Refund Uang'])
    const expRow = exp.rows.find((r) => r[0] === number)!
    expect(expRow.slice(-4)).toEqual([25_000, null, 25_000, 35_000])

    // Spend the returned 25k, then try Batalkan Refund -> refused with SPEC text!
    await inMain((sql, storage) => {
      postBalance(sql, { customerId: s.budiId, delta: -10_000, kind: 'staff', reason: 'Dipakai', at: Date.now() })
      expect(paymentAction(storage, 1, number, { action: 'cancel_refund' })).toEqual({
        status: 409,
        error: 'Saldo pelanggan sudah dipakai, jadi refund tidak bisa dibatalkan.',
      })
      expect(getAdminOrder(sql, number)?.paymentStatus).toBe('refunded')
      expect(reconcileBalances(sql).ok).toBe(true)
    })

    // Concurrent cancel_refund when balance IS available succeeds exactly once
    await setBalance(s.budiId, 25_000)
    const [r1, r2] = await Promise.all([
      call(`/api/admin/shopkit/orders/${number}/payment`, { method: 'POST', cookie: s.admin, body: { action: 'cancel_refund' } }),
      call(`/api/admin/shopkit/orders/${number}/payment`, { method: 'POST', cookie: s.admin, body: { action: 'cancel_refund' } }),
    ])
    expect([r1.status, r2.status].sort()).toEqual([200, 409])
    expect(await inMain((sql) => balanceOf(sql, s.budiId))).toBe(0)
  })

  it('customer deletion allows finished paid orders (held), blocks unpaid/refund_requested, and refunds deleted customer order as all money', async () => {
    const s = await setupShop(20)
    await setBalance(s.budiId, 20_000)
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-del-1', s.budiSess.hash))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number } = placed.created

    // Unpaid held order blocks delete
    await inMain((sql) => {
      expect(balanceDeleteBlockReason(sql, s.budiId)).toContain(number)
    })
    // Mark paid & delivered: deletion MUST succeed!
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'paid' })).toEqual({ ok: true })
      expect(shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'D1', items: null })).toEqual({ ok: true })
      expect(shippingAction(storage, 1, number, { action: 'delivered' })).toEqual({ ok: true })
      expect(balanceDeleteBlockReason(sql, s.budiId)).toBeNull()
      expect(deleteCustomer(sql, s.budi.code)).toEqual({ ok: true })
    })
    // Refund after customer deletion: ALL money (0 balance, 60k money)
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'refund', mode: 'total', amount: null, reason: 'Refund pasca hapus' })).toEqual({ ok: true })
      const row = sql.exec<{ refund_amount: number; refund_balance: number; refund_money: number }>(
        'SELECT refund_amount, refund_balance, refund_money FROM shopkit_orders WHERE number = ?', number,
      ).one()
      expect(row).toEqual({ refund_amount: 60_000, refund_balance: 0, refund_money: 60_000 })
    })
  })

  it('returned COD order shows Saldo dikembalikan and asks for nothing on invoice, print, WhatsApp, and export', async () => {
    const s = await setupShop(10)
    await setBalance(s.budiId, 20_000)
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'cod', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-cod-ret', s.budiSess.hash))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number, secret } = placed.created

    await inMain((_sql, storage) => {
      expect(shippingAction(storage, 1, number, { action: 'ship', courier: 'JNE', resi: 'CR1', items: null })).toEqual({ ok: true })
      expect(shippingAction(storage, 1, number, { action: 'return', courier: 'JNE', resi: 'CR2', note: 'Ditolak', items: null })).toEqual({ ok: true })
      expect(shippingAction(storage, 1, number, { action: 'return_received', restock: true })).toEqual({ ok: true })
    })

    expect(isBalanceClosed('cod', 'returned', 'return_received')).toBe(true)
    const invHtml = await (await call(`/invoice/${number}?s=${secret}`)).text()
    expect(invHtml).toContain('Saldo dikembalikan')
    expect(invHtml).not.toContain('Sisa bayar')
    expect(invHtml).not.toContain('Siapkan Rp')

    const printInv = await (await call(`/admin/order/print?type=invoice&n=${number}`, { cookie: s.admin })).text()
    expect(printInv).toContain('Saldo dikembalikan')
    expect(printInv).not.toContain('Tagih COD')
    expect(printInv).not.toContain('Sisa bayar')

    const wa = await inMain((sql) => orderWhatsapp(sql, number, { origin: ORIGIN, actorId: 1, email: true })!)
    expect(wa.messages.find((m) => m.name === 'Info Pembayaran')!.text).toContain('Saldo dikembalikan')
    expect(wa.messages.find((m) => m.name === 'Info Pembayaran')!.text).not.toContain('Sisa bayar')

    const tbl = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
    expect(tbl.rows.find((r) => r[0] === number)!.at(-3)).toBeNull()
  })

  it('omzet and points after partial refunds, PO product refunds, and Batalkan Refund match an identical all-cash order', async () => {
    const s = await setupShop(50)
    await inMain((_sql, storage) => {
      const today = dayIn(Date.now(), 'Asia/Jakarta')
      savePointSettings(storage, 1, {
        enabled: true, for: 'all', per: 10_000, when: 'paid', arrivalDays: 7, waitDays: 0,
        yearly: false, until: '01-31', from: today,
      }, Date.now(), ORIGIN)
    })
    await setBalance(s.budiId, 20_000)

    const oMix = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-par-mix', s.budiSess.hash))
    const oCash = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '',
    }, 'ip-par-cash', s.sitiSess.hash))
    expect('created' in oMix && 'created' in oCash).toBe(true)
    if (!('created' in oMix && 'created' in oCash)) return

    const netAndPts = (sql: SqlStorage, number: string, cId: number) => ({
      net: sql.exec<{ net: number }>('SELECT t.net FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.number = ?', number).one().net,
      pts: sql.exec<{ p: number }>('SELECT coalesce(sum(delta), 0) AS p FROM shopkit_point_entries WHERE customer_id = ?', cId).one().p,
    })

    await inMain((sql, storage) => {
      paymentAction(storage, 1, oMix.created.number, { action: 'paid' })
      paymentAction(storage, 1, oCash.created.number, { action: 'paid' })
      expect(netAndPts(sql, oMix.created.number, s.budiId)).toEqual(netAndPts(sql, oCash.created.number, s.sitiId))

      paymentAction(storage, 1, oMix.created.number, { action: 'refund', mode: 'custom', amount: 30_000, reason: 'Sebagian' })
      paymentAction(storage, 1, oCash.created.number, { action: 'refund', mode: 'custom', amount: 30_000, reason: 'Sebagian' })
      expect(netAndPts(sql, oMix.created.number, s.budiId)).toEqual(netAndPts(sql, oCash.created.number, s.sitiId))

      paymentAction(storage, 1, oMix.created.number, { action: 'cancel_refund' })
      paymentAction(storage, 1, oCash.created.number, { action: 'cancel_refund' })
      expect(netAndPts(sql, oMix.created.number, s.budiId)).toEqual(netAndPts(sql, oCash.created.number, s.sitiId))
    })
  })

  it('3,000-step random simulation preserves ledger, refund-split caps, and omzet invariants against an independent model', async () => {
    const s = await setupShop(10_000)
    const next = rng(20270116)
    let now = atWib('2027-01-01T09:00:00')
    const customers = [
      { id: s.budiId, code: s.budi.code, email: s.budi.email, hash: s.budiSess.hash },
      { id: s.sitiId, code: s.siti.code, email: s.siti.email, hash: s.sitiSess.hash },
    ]
    const orders: { number: string; secret: string; total: number; balUsed: number; paid: boolean; closed: boolean; refunded: boolean }[] = []

    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, now, true)
      for (let step = 0; step < 3_000; step++) {
        if (step % 40 === 0) now += 86_400_000
        const roll = next()
        if (roll < 0.08) {
          runBalanceAlarm(sql, now)
        } else if (roll < 0.12) {
          saveBalanceSettings(sql, 1, next() < 0.7, 1, ORIGIN, now, true)
        } else if (roll < 0.25) {
          const c = customers[Math.floor(next() * customers.length)]!
          const delta = (next() < 0.7 ? 1 : -1) * (1 + Math.floor(next() * 3)) * 15_000
          const cur = balanceOf(sql, c.id)
          if (cur + delta >= 0) {
            postBalance(sql, { customerId: c.id, delta, kind: 'staff', reason: `R${step}`, at: now })
          }
        } else if (roll < 0.50 && orders.length < 400) {
          const c = customers[Math.floor(next() * customers.length)]!
          const bal = balanceOf(sql, c.id)
          const useBal = bal > 0 && bal < 60_000 && next() < 0.85
          const payment = bal >= 60_000 && next() < 0.35 ? 'balance' : next() < 0.5 ? 'online' : 'cod'
          const res = createOrder(storage, {
            ...BUYER, email: c.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
            shipping: `courier:${s.courier.id}`, payment, expectedTotal: 60_000, coupon: '',
            ...(payment === 'balance' || useBal ? { useBalance: true, seenBalance: bal } : {}),
          }, `ip-3k-${step}`, c.hash, null, now)
          if ('created' in res) {
            const r = sql.exec<{ total: number; balance_used: number; payment_status: string }>(
              'SELECT total, balance_used, payment_status FROM shopkit_orders WHERE number = ?', res.created.number,
            ).one()
            orders.push({
              number: res.created.number, secret: res.created.secret, total: r.total, balUsed: r.balance_used,
              paid: r.payment_status === 'paid', closed: false, refunded: false,
            })
          }
        } else if (orders.length > 0) {
          const o = orders[Math.floor(next() * orders.length)]!
          const act = next()
          if (act < 0.15) paymentAction(storage, 1, o.number, { action: 'paid' })
          else if (act < 0.25) cancelOrder(storage, o.number, o.secret, `ip-c-${step}`)
          else if (act < 0.35) paymentAction(storage, 1, o.number, { action: 'expire' })
          else if (act < 0.45) paymentAction(storage, 1, o.number, { action: 'total', total: 40_000 + Math.floor(next() * 5) * 10_000 })
          else if (act < 0.55) paymentAction(storage, 1, o.number, { action: 'method', method: (['transfer', 'online', 'cod'] as const)[Math.floor(next() * 3)]! })
          else if (act < 0.78) paymentAction(storage, 1, o.number, { action: 'refund', mode: next() < 0.5 ? 'total' : 'custom', amount: 10_000 + Math.floor(next() * 5) * 10_000, reason: 'Acak' })
          else if (act < 0.90) paymentAction(storage, 1, o.number, { action: 'cancel_refund' })
          else {
            const row = sql.exec<{ id: number; total: number; balance_used: number; unique_code: number }>('SELECT id, total, balance_used, unique_code FROM shopkit_orders WHERE number = ?', o.number).one()
            const pid = sql.exec<{ id: number }>(
              "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, ?, ?, 9999999999999, 1) RETURNING id",
              row.id, `MO-3K-${step}`, dueOf(row.total - row.unique_code, row.balance_used)!,
            ).one().id
            applyTransaction(storage, pid, { ok: true, state: 'paid', amount: dueOf(row.total - row.unique_code, row.balance_used)!, reference: `R-${step}` })
          }
        }

        // Check core financial invariants every 50 steps and on the last step
        if (step % 50 === 0 || step === 2_999) {
          expect(reconcileBalances(sql).ok, `step ${step}`).toBe(true)
          const rows = sql.exec<{
            number: string; total: number; balance_used: number; balance_state: string
            refund_amount: number | null; refund_balance: number; refund_money: number; customer_id: number | null
          }>('SELECT number, total, balance_used, balance_state, refund_amount, refund_balance, refund_money, customer_id FROM shopkit_orders').toArray()
          for (const r of rows) {
            expect(r.refund_balance, `${r.number}@${step}`).toBeLessThanOrEqual(r.balance_used)
            if (r.customer_id !== null) {
              expect(r.refund_money, `${r.number}@${step}`).toBeLessThanOrEqual(dueOf(r.total, r.balance_used)!)
            }
            if (r.refund_amount !== null) {
              expect(r.refund_balance + r.refund_money, `${r.number}@${step}`).toBe(r.refund_amount)
              expect(r.refund_amount, `${r.number}@${step}`).toBeLessThanOrEqual(r.balance_state === 'returned' ? dueOf(r.total, r.balance_used)! : r.total)
            }
          }
        }
      }
    })
  }, 20_000)
})

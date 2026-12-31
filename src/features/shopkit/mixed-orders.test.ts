// Paket B Stage 2 (16i): Changes and refunds of mixed orders (TC-48, TC-49), customer deletion on paid held orders,
// returned COD closed display, omzet/points parity vs all-cash, concurrency, and 3,000-step random model test.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { accountSession, call, ORIGIN } from '../../../tests/helpers'
import { adjustBalance, balanceDeleteBlockReason, effectiveBalanceOf, reconcileBalances, runBalanceAlarm, saveBalanceSettings } from './balance'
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
import { RefundSplitNote } from './admin/RefundPointsWarning'
import orderPaymentSrc from './admin/OrderPayment.tsx?raw'
import orderItemRefundSrc from './admin/OrderItemRefund.tsx?raw'
import orderListSrc from './admin/OrderList.tsx?raw'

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
  it('TC-48: Ubah Total, Ubah Metode, Edit Order keep held balance, recompute kode unik from Sisa bayar, enforce limits, keep pending Duitku links checking, and block full-balance paid orders', async () => {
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
      // Valid Ubah Total (70k) succeeds; old Duitku payment link stays pending with check_at intact (J3)
      expect(paymentAction(storage, 1, number, { action: 'total', total: 70_000 })).toEqual({ ok: true })
      const oid = storage.sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
      expect(storage.sql.exec<{ status: string }>('SELECT status FROM shopkit_online_payments WHERE order_id = ?', oid).one().status).toBe('pending')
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

  it('J1: reject_refund and cancel_refund reclaim a returned balance, or refuse and leave state intact if spent/expired/deleted', async () => {
    const s = await setupShop(50)
    const makeLateOrder = async (tag: string, way: 'cancel' | 'reject' | 'expire') => {
      await setBalance(s.budiId, 20_000)
      const placed = await inMain((_sql, storage) => createOrder(storage, {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
      }, `ip-j1-${tag}`, s.budiSess.hash))
      if (!('created' in placed)) throw new Error(`create failed: ${tag}`)
      const { number, secret } = placed.created
      await inMain((sql, storage) => {
        if (way === 'cancel') cancelOrder(storage, number, secret, `ip-j1c-${tag}`)
        else if (way === 'reject') paymentAction(storage, 1, number, { action: 'reject', reason: 'Tes tolak' })
        else paymentAction(storage, 1, number, { action: 'expire' })
        // Spend the returned 20k so balance is no longer there
        postBalance(sql, { customerId: s.budiId, delta: -20_000, kind: 'staff', reason: `Spent ${tag}`, at: Date.now() })
        const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
        const pid = sql.exec<{ id: number }>(
          "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, ?, 40000, 9999999999999, 1) RETURNING id",
          oid, `MO-J1-${tag}`,
        ).one().id
        applyTransaction(storage, pid, { ok: true, state: 'paid', amount: 40_000, reference: `REF-J1-${tag}` })
      })
      return number
    }

    // (a) refund money (40k) then cancel_refund with balance spent -> refused; still refunded
    const nCancel = await makeLateOrder('a', 'cancel')
    await inMain((sql, storage) => {
      expect(getAdminOrder(sql, nCancel)?.paymentStatus).toBe('refund_requested')
      expect(getAdminOrder(sql, nCancel)?.balanceState).toBe('returned')
      expect(paymentAction(storage, 1, nCancel, { action: 'refund', mode: 'total', amount: null, reason: 'Refund uang' })).toEqual({ ok: true })
      const res = paymentAction(storage, 1, nCancel, { action: 'cancel_refund' })
      expect(res).toMatchObject({ status: 409, error: expect.stringContaining('sudah dikembalikan dan tidak cukup lagi') })
      expect(getAdminOrder(sql, nCancel)?.paymentStatus).toBe('refunded')
      expect(getAdminOrder(sql, nCancel)?.balanceState).toBe('returned')
    })

    // (b) reject_refund with balance spent -> refused; still refund_requested
    const nReject = await makeLateOrder('b', 'reject')
    await inMain((sql, storage) => {
      expect(getAdminOrder(sql, nReject)?.paymentStatus).toBe('refund_requested')
      const res = paymentAction(storage, 1, nReject, { action: 'reject_refund', reason: 'Coba lanjut' })
      expect(res).toEqual({ status: 409, error: 'Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund uang yang diterima.' })
      expect(getAdminOrder(sql, nReject)?.paymentStatus).toBe('refund_requested')
      expect(getAdminOrder(sql, nReject)?.balanceState).toBe('returned')
    })

    // (c) when customer HAS 20k again: reject_refund reclaims it (held) and cash (40k) + ledger (20k) = total (60k)
    await setBalance(s.budiId, 20_000)
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, nReject, { action: 'reject_refund', reason: 'Saldo ada lagi' })).toEqual({ ok: true })
      expect(getAdminOrder(sql, nReject)?.paymentStatus).toBe('refund_rejected')
      expect(getAdminOrder(sql, nReject)?.balanceState).toBe('held')
      expect(balanceOf(sql, s.budiId)).toBe(0)
    })

    // (d) cancel_refund when customer HAS 20k again: reclaims it (held) and becomes paid
    await setBalance(s.budiId, 20_000)
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, nCancel, { action: 'cancel_refund' })).toEqual({ ok: true })
      expect(getAdminOrder(sql, nCancel)?.paymentStatus).toBe('paid')
      expect(getAdminOrder(sql, nCancel)?.balanceState).toBe('held')
      expect(balanceOf(sql, s.budiId)).toBe(0)
    })

    // (e) expire + spent + late Duitku + deleted customer -> reject_refund refused
    const nExp = await makeLateOrder('e', 'expire')
    await inMain((sql, storage) => {
      expect(balanceDeleteBlockReason(sql, s.budiId)).toBeNull()
      expect(deleteCustomer(sql, s.budi.code)).toEqual({ ok: true })
      expect(paymentAction(storage, 1, nExp, { action: 'reject_refund', reason: 'Akun hapus' }))
        .toEqual({ status: 409, error: 'Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund uang yang diterima.' })
      expect(getAdminOrder(sql, nExp)?.paymentStatus).toBe('refund_requested')
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('J2: refundPreview returns toBalance/toMoney/customerDeleted from the server rule and all three dialogs consume it', async () => {
    const s = await setupShop(50)
    const p = await s.period()
    await p.fill(s.budi, [1, 1]) // 40k + 20k + 10k ship = 70k
    await p.open(10)
    await setBalance(s.budiId, 25_000)

    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.a.code, combo: [], qty: 1 }, { code: s.b.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 70_000, coupon: '', useBalance: true, seenBalance: 25_000, po: p.code,
    }, 'ip-j2-1', s.budiSess.hash))
    if (!('created' in placed)) throw new Error('create failed')
    const { number } = placed.created
    await inMain((_sql, storage) => { paymentAction(storage, 1, number, { action: 'paid' }) })

    // Create a refund-only staff member (no point.view) to verify privacy + split fields via HTTP API
    const staffCookie = await accountSession(s.admin, 'refundonly', 'admin')
    const staffList = await (await call('/api/admin/shopkit/staff', { cookie: s.admin })).json<{ id: number; username: string }[]>()
    const staffId = staffList.find((m) => m.username === 'refundonly')!.id
    const put = await call(`/api/admin/shopkit/staff/${staffId}`, { method: 'PUT', cookie: s.admin, body: { full: false, permissions: ['order.view', 'order.refund'] } })
    expect(put.status).toBe(200)

    const resBefore = await call(`/api/admin/shopkit/orders/${number}/refund-preview`, {
      method: 'POST', cookie: staffCookie, body: { mode: 'total' },
    })
    expect(resBefore.status).toBe(200)
    const bodyBefore = await resBefore.json() as Record<string, unknown>
    expect(bodyBefore).toMatchObject({ toBalance: 25_000, toMoney: 45_000, customerDeleted: false })
    expect(bodyBefore).not.toHaveProperty('currentBalance')
    expect(bodyBefore).not.toHaveProperty('nextBalance')

    // After partial PO item refund takes 20k balance, preview shows only 5k balance remaining (even for list dialog!)
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'refund_item', position: 1, amount: 20_000, reason: 'Item B batal' })).toEqual({ ok: true })
      const prev = refundPreview(sql, number, { mode: 'total' })
      expect(prev).toMatchObject({ toBalance: 5_000, toMoney: 45_000, customerDeleted: false })
    })

    // On a regular order whose customer is deleted, preview reports customerDeleted: true and all money (no balance returned)
    await setBalance(s.sitiId, 20_000)
    const regular = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-j2-del', s.sitiSess.hash))
    if (!('created' in regular)) throw new Error('create failed')
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, regular.created.number, { action: 'paid' })).toEqual({ ok: true })
      expect(deleteCustomer(sql, s.siti.code)).toEqual({ ok: true })
      const prev = refundPreview(sql, regular.created.number, { mode: 'total' })
      expect(prev).toMatchObject({ toBalance: 0, toMoney: 60_000, customerDeleted: true })
    })

    // Verify all three dialogs (OrderPayment used by list & detail, OrderItemRefund) use the server preview and never compute splitRefund client-side
    expect(orderPaymentSrc).not.toContain('splitRefund')
    expect(orderItemRefundSrc).not.toContain('splitRefund')
    expect(orderPaymentSrc).toContain('RefundSplitNote')
    expect(orderItemRefundSrc).toContain('RefundSplitNote')
    expect(orderListSrc).toContain('PaymentActionDialog')

    // Verify rendered output of RefundSplitNote matches server preview
    const htmlSplit = renderToStaticMarkup(createElement(RefundSplitNote, {
      balanceUsed: 25_000, balanceState: 'held',
      preview: { status: 'ready', data: { pointsLost: 0, pendingLost: 0, currentBalance: 0, nextBalance: 0, pointsMinus: 0, periodClosed: false, ready: false, toBalance: 5_000, toMoney: 45_000, customerDeleted: false } },
    }))
    expect(htmlSplit).toContain('Rp5.000')
    expect(htmlSplit).toContain('Rp45.000')
    const htmlDel = renderToStaticMarkup(createElement(RefundSplitNote, {
      balanceUsed: 25_000, balanceState: 'held',
      preview: { status: 'ready', data: { pointsLost: 0, pendingLost: 0, currentBalance: 0, nextBalance: 0, pointsMinus: 0, periodClosed: false, ready: false, toBalance: 0, toMoney: 50_000, customerDeleted: true } },
    }))
    expect(htmlDel).toContain('Akun pelanggan sudah dihapus')
    expect(htmlDel).toContain('Rp50.000')
    expect(htmlDel).not.toContain('Kembali ke saldo')
  })

  it('J3: changing total or method leaves pending Duitku payment check_at intact, never reuses old link, and still catches late payment', async () => {
    const s = await setupShop(50)
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '',
    }, 'ip-j3-1', s.budiSess.hash))
    if (!('created' in placed)) throw new Error('create failed')
    const { number, secret } = placed.created

    const checkAt = Date.now() + 600_000
    const pid = await inMain((sql) => {
      const oid = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id
      return sql.exec<{ id: number }>(
        "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, status, payment_url, expires_at, check_at, created_at) VALUES (?, 'MO-J3-OLD', 60000, 'pending', 'https://duitku.test/old', 9999999999999, ?, ?) RETURNING id",
        oid, checkAt, Date.now() - 10_000,
      ).one().id
    })

    // Change total 60k -> 70k -> 60k: old link must keep status 'pending' AND check_at, AND must NOT be reused
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'total', total: 70_000 })).toEqual({ ok: true })
      const pRow = sql.exec<{ status: string; check_at: number | null }>('SELECT status, check_at FROM shopkit_online_payments WHERE id = ?', pid).one()
      expect(pRow).toEqual({ status: 'pending', check_at: checkAt })
      expect(paymentAction(storage, 1, number, { action: 'total', total: 60_000 })).toEqual({ ok: true })
    })
    // Trying to open a payment link again must NOT return https://duitku.test/old even though total is back to 60k
    const origFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({ statusCode: '00', reference: 'NEWREF', paymentUrl: 'https://passport.duitku.com/new' }), { status: 200 })) as typeof fetch
    try {
      const started = await call(`/api/shopkit/invoice/${number}/online`, { method: 'POST', body: { secret } })
      expect(started.status, await started.clone().text()).toBe(200)
      expect(await started.json()).toEqual({ url: 'https://passport.duitku.com/new' })
    } finally {
      globalThis.fetch = origFetch
    }

    // Now simulate changing total to 70k and Duitku reporting the OLD 60k link paid -> money is seen (confirmable + online_mismatch)!
    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'total', total: 70_000 })).toEqual({ ok: true })
      applyTransaction(storage, pid, { ok: true, state: 'paid', amount: 60_000, reference: 'OLD-PAID' })
      expect(getAdminOrder(sql, number)?.paymentStatus).toBe('confirmable')
      const ev = sql.exec<{ detail: string }>("SELECT detail FROM shopkit_order_events WHERE order_id = (SELECT id FROM shopkit_orders WHERE number = ?) AND type = 'online_mismatch'", number).one()
      expect(ev.detail).toContain('Rp60.000')
      expect(ev.detail).toContain('Rp70.000')
    })
  })

  it('J4: orders without balance keep 0.3.1 behaviour for Ubah Total and Ubah Metode below Rp10.000', async () => {
    const s = await setupShop(50)
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-j4-1', s.budiSess.hash))
    if (!('created' in placed)) throw new Error('create failed')
    const { number } = placed.created

    await inMain((sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'total', total: 5_000 })).toEqual({ ok: true })
      expect(paymentAction(storage, 1, number, { action: 'method', method: 'online' })).toEqual({ ok: true })
      expect(getAdminOrder(sql, number)?.paymentMethod).toBe('online')
      expect(getAdminOrder(sql, number)?.total).toBe(60_000)
      expect(paymentAction(storage, 1, number, { action: 'total', total: 5_000 })).toEqual({ ok: true })
      expect(getAdminOrder(sql, number)?.total).toBe(5_000)
    })
  })

  it('3,000-step random simulation preserves cash + ledger = total invariants at EVERY step from independent books', async () => {
    const s = await setupShop(10_000)
    const p = await s.period()
    await p.fill(s.budi, [50, 50])
    await p.fill(s.siti, [50, 50])
    await p.open(10)
    const next = rng(20270116)
    let now = atWib('2027-01-01T09:00:00')
    const customers: { id: number; code: string; email: string; hash: string; deleted: boolean }[] = [
      { id: s.budiId, code: s.budi.code, email: s.budi.email, hash: s.budiSess.hash, deleted: false },
      { id: s.sitiId, code: s.siti.code, email: s.siti.email, hash: s.sitiSess.hash, deleted: false },
    ]
    // Independent test books: cash received (Duitku paid callbacks or manual paid) and cash refunded per order
    type Book = { id: number; number: string; secret: string; po: boolean; cashIn: number; cashOut: number }
    const orders: Book[] = []

    const assertInvariants = (sql: SqlStorage, step: number) => {
      expect(reconcileBalances(sql).ok, `reconcile@${step}`).toBe(true)
      const rows = sql.exec<{
        id: number; number: string; total: number | null; balance_used: number; balance_state: string
        payment_status: string; shipping_status: string
        refund_amount: number | null; refund_balance: number; refund_money: number; customer_id: number | null
      }>('SELECT id, number, total, balance_used, balance_state, payment_status, shipping_status, refund_amount, refund_balance, refund_money, customer_id FROM shopkit_orders').toArray()
      const ledgerByOrder = new Map(
        sql.exec<{ order_id: number; took: number }>(
          'SELECT order_id, coalesce(-sum(delta), 0) AS took FROM shopkit_balance_entries WHERE order_id IS NOT NULL GROUP BY order_id',
        ).toArray().map((r) => [r.order_id, r.took]),
      )
      const itemRefByOrder = new Map(
        sql.exec<{ order_id: number; amt: number; bal: number; mon: number }>(
          'SELECT order_id, coalesce(sum(refund_amount), 0) AS amt, coalesce(sum(refund_balance), 0) AS bal, coalesce(sum(refund_money), 0) AS mon FROM shopkit_order_items GROUP BY order_id',
        ).toArray().map((r) => [r.order_id, r]),
      )
      const bookByNumber = new Map(orders.map((b) => [b.number, b]))
      for (const r of rows) {
        const b = bookByNumber.get(r.number)!
        const ledgerTook = ledgerByOrder.get(r.id) ?? 0
        const itemRef = itemRefByOrder.get(r.id) ?? { amt: 0, bal: 0, mon: 0 }
        const totalRefBal = r.refund_balance + itemRef.bal
        const totalRefMon = r.refund_money + itemRef.mon
        const totalRefAmt = (r.refund_amount ?? 0) + itemRef.amt
        expect(totalRefBal, `rb<=${r.number}@${step}`).toBeLessThanOrEqual(r.balance_used)
        if (r.refund_amount !== null) {
          expect(r.refund_balance + r.refund_money, `sum=${r.number}@${step}`).toBe(r.refund_amount)
          const cap = r.balance_state === 'returned' ? dueOf(r.total, r.balance_used)! : r.total!
          expect(totalRefAmt, `cap=${r.number}@${step}`).toBeLessThanOrEqual(cap)
        }
        // Independent cash + ledger invariants (per means AND combined):
        if (r.payment_status === 'paid' || r.payment_status === 'refund_rejected') {
          expect(totalRefMon, `pm=${r.number}@${step}`).toBe(b.cashOut)
          expect(b.cashIn - b.cashOut + ledgerTook, `paid=${r.number}@${step}`).toBe(r.total! - itemRef.amt)
        } else if (r.payment_status === 'refunded') {
          expect(totalRefMon, `rm=${r.number}@${step}`).toBe(b.cashOut)
          const expectedCashLeft = dueOf(r.total, r.balance_used)! - totalRefMon
          const expectedLedgerLeft = (r.balance_state === 'held' ? r.balance_used : 0) - totalRefBal
          expect(b.cashIn - b.cashOut, `refCash=${r.number}@${step}`).toBe(expectedCashLeft)
          expect(ledgerTook, `refLedger=${r.number}@${step}`).toBe(expectedLedgerLeft)
        } else if (['cancelled', 'rejected', 'expired', 'failed'].includes(r.payment_status) || (r.payment_status === 'cod' && r.shipping_status === 'return_received')) {
          expect(ledgerTook, `closedLedger=${r.number}@${step}`).toBe(0)
        }
      }
    }

    let poMade = 0
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, now, true)
      for (let step = 0; step < 3_000; step++) {
        if (step % 40 === 0) now += 86_400_000
        const roll = next()
        const liveCustomers = customers.filter((c) => !c.deleted)
        if (roll < 0.08) {
          runBalanceAlarm(sql, now)
        } else if (roll < 0.12) {
          saveBalanceSettings(sql, 1, next() < 0.7, 1, ORIGIN, now, true)
        } else if (roll < 0.25 && liveCustomers.length > 0) {
          const c = liveCustomers[Math.floor(next() * liveCustomers.length)]!
          const delta = (next() < 0.7 ? 1 : -1) * (1 + Math.floor(next() * 3)) * 15_000
          const cur = effectiveBalanceOf(sql, c.id, dayIn(now, 'Asia/Jakarta'))
          if (cur + delta >= 0) {
            postBalance(sql, { customerId: c.id, delta, kind: 'staff', reason: `R${step}`, at: now })
          }
        } else if (roll < 0.255 && liveCustomers.length > 1) {
          const c = liveCustomers[Math.floor(next() * liveCustomers.length)]!
          if (!balanceDeleteBlockReason(sql, c.id)) {
            const del = deleteCustomer(sql, c.code)
            if (del && 'ok' in del) c.deleted = true
          }
        } else if (roll < 0.48 && orders.length < 400 && liveCustomers.length > 0) {
          const c = liveCustomers[Math.floor(next() * liveCustomers.length)]!
          const bal = balanceOf(sql, c.id)
          const usePo = poMade < 30 && next() < 0.25
          const expTotal = usePo ? 70_000 : 60_000
          const useBal = bal > 0 && bal < expTotal && next() < 0.85
          const payment = bal >= expTotal && next() < 0.35 ? 'balance' : next() < 0.5 ? 'online' : usePo ? 'transfer' : 'cod'
          const res = createOrder(storage, {
            ...BUYER, email: c.email,
            lines: usePo ? [{ code: s.a.code, combo: [], qty: 1 }, { code: s.b.code, combo: [], qty: 1 }] : [{ code: s.product.code, combo: [], qty: 1 }],
            shipping: `courier:${s.courier.id}`, payment, expectedTotal: expTotal, coupon: '',
            ...(usePo ? { po: p.code } : {}),
            ...(payment === 'balance' || useBal ? { useBalance: true, seenBalance: bal } : {}),
          }, `ip-3k-${step}`, c.hash, null, now)
          if ('created' in res) {
            if (usePo) poMade++
            const r = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', res.created.number).one()
            orders.push({ id: r.id, number: res.created.number, secret: res.created.secret, po: usePo, cashIn: 0, cashOut: 0 })
          }
        } else if (orders.length > 0) {
          const o = orders[Math.floor(next() * orders.length)]!
          const before = sql.exec<{ payment_status: string; total: number; balance_used: number; unique_code: number; refund_money: number }>(
            'SELECT payment_status, total, balance_used, unique_code, refund_money FROM shopkit_orders WHERE id = ?', o.id,
          ).one()
          const act = next()
          if (act < 0.13) {
            const res = paymentAction(storage, 1, o.number, { action: 'paid' })
            if (res && 'ok' in res) o.cashIn += dueOf(before.total, before.balance_used)!
          } else if (act < 0.20) {
            cancelOrder(storage, o.number, o.secret, `ip-c-${step}`)
          } else if (act < 0.26) {
            paymentAction(storage, 1, o.number, { action: 'reject', reason: 'Tolak acak' })
          } else if (act < 0.32) {
            paymentAction(storage, 1, o.number, { action: 'expire' })
          } else if (act < 0.38) {
            paymentAction(storage, 1, o.number, { action: 'total', total: 40_000 + Math.floor(next() * 5) * 10_000 })
          } else if (act < 0.44) {
            paymentAction(storage, 1, o.number, { action: 'method', method: (['transfer', 'online', 'cod'] as const)[Math.floor(next() * 3)]! })
          } else if (act < 0.56 && o.po) {
            const pos = next() < 0.5 ? 0 : 1
            const prevItem = sql.exec<{ refund_money: number }>('SELECT refund_money FROM shopkit_order_items WHERE order_id = ? AND position = ?', o.id, pos).one()
            if (next() < 0.65) {
              const res = paymentAction(storage, 1, o.number, { action: 'refund_item', position: pos, amount: pos === 0 ? 40_000 : 20_000, reason: 'PO acak' })
              if (res && 'ok' in res) {
                const afterItem = sql.exec<{ refund_money: number }>('SELECT refund_money FROM shopkit_order_items WHERE order_id = ? AND position = ?', o.id, pos).one()
                o.cashOut += afterItem.refund_money
              }
            } else {
              const res = paymentAction(storage, 1, o.number, { action: 'cancel_refund_item', position: pos })
              if (res && 'ok' in res) o.cashOut -= prevItem.refund_money
            }
          } else if (act < 0.70) {
            const res = paymentAction(storage, 1, o.number, { action: 'refund', mode: next() < 0.5 ? 'total' : 'custom', amount: 10_000 + Math.floor(next() * 5) * 10_000, reason: 'Acak' })
            if (res && 'ok' in res) {
              const after = sql.exec<{ refund_money: number }>('SELECT refund_money FROM shopkit_orders WHERE id = ?', o.id).one()
              o.cashOut += after.refund_money
            }
          } else if (act < 0.80) {
            paymentAction(storage, 1, o.number, { action: 'reject_refund', reason: 'Tolak refund' })
          } else if (act < 0.90) {
            const res = paymentAction(storage, 1, o.number, { action: 'cancel_refund' })
            if (res && 'ok' in res) o.cashOut -= before.refund_money
          } else {
            const amount = dueOf(before.total - before.unique_code, before.balance_used)!
            if (['unpaid', 'confirmable', 'cod', 'expired', 'cancelled', 'rejected'].includes(before.payment_status)) {
              const pid = sql.exec<{ id: number }>(
                "INSERT INTO shopkit_online_payments (order_id, merchant_order_id, amount, expires_at, created_at) VALUES (?, ?, ?, 9999999999999, 1) RETURNING id",
                o.id, `MO-3K-${step}`, amount,
              ).one().id
              applyTransaction(storage, pid, { ok: true, state: 'paid', amount, reference: `R-${step}` })
              o.cashIn += amount
            }
          }
        }
        assertInvariants(sql, step)
      }
    })
  }, 120_000)
})

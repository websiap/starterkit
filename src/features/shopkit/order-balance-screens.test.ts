// Paket B Stage 2 (16h): Sisa bayar on every screen, print, email, WhatsApp, report, Home, export,
// and browser-found fixes (event labels, closed invoice, /akun/saldo duplicate+link, typo, footer year timezone).
import { describe, expect, it, vi } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { call, ORIGIN } from '../../../tests/helpers'
import { adjustBalance, balanceOverview, saveBalanceSettings, storeBalance } from './balance'
import { exportTable } from './exports'
import { orderWhatsapp, saveEmailTemplate, saveWhatsappTemplate } from './notifications'
import { ORDER_EVENT_LABELS, type AdminOrder, type StoreInvoice } from './order'
import { getAdminOrder, listOrders, paymentAction } from './order-admin'
import { BUYER, productInput, readyStore } from './order.sample'
import { cancelOrder, checkoutPreview, createOrder, storeInvoice } from './orders'
import { dueOf } from './payment'
import { inMain, poShop } from './po.sample'
import { addDays, dayIn, dayStart } from './report'
import { homeFigures, salesReport } from './reports'
import { orderVariables, renderOrderTemplate, renderTemplate } from './templates'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { queueOrderMail } from './notifications'
import { BalancePage } from './site/BalancePage'
import settingsDecl from './settings'
import balanceSettingsSrc from './admin/BalanceSettings.tsx?raw'

const SOURCES = import.meta.glob('./**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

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

async function setupShop(stock = 50) {
  const s = await poShop()
  const store = await readyStore(s.admin, stock)
  await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: s.admin, body: {
    bankTransfer: true, instructions: '', uniqueCode: 'add', uniqueCodeMax: 500,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }],
    cod: true, codNote: 'Siapkan uang pas.', online: true,
  } })
  const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
  const sitiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id)
  const budiSess = await makeCustomerSession(budiId)
  const sitiSess = await makeCustomerSession(sitiId)
  await call('/api/admin/settings/shopkit-duitku', { method: 'PUT', cookie: s.admin, body: {
    changes: { 'shopkit.duitkuMerchantCode': 'DS12345', 'shopkit.duitkuApiKey': 'abcdef0123456789abcdef0123456789', 'shopkit.duitkuMode': 'sandbox' },
  } })
  await inMain((sql) => {
    putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    sql.exec("UPDATE users SET profile_email = 'staf@toko.example' WHERE id = 1")
    saveBalanceSettings(sql, 1, true, 12, ORIGIN)
  })
  return { ...s, ...store, budiId, sitiId, budiSess, sitiSess }
}

const rupiahText = (n: number) => `Rp${n.toLocaleString('id-ID')}`

describe('Paket B 16h: Sisa bayar on every screen & fixes', () => {
  it('5a: every literal event type inserted into shopkit_order_events has a label in ORDER_EVENT_LABELS', () => {
    const found = new Set<string>(['balance_returned', 'balance_reclaimed', 'stock_reduced', 'stock_restored'])
    for (const [path, src] of Object.entries(SOURCES)) {
      if (path.endsWith('.test.ts') || path.includes('migrations')) continue
      // Direct SQL literal VALUES (?, 'event_name', ...)
      for (const m of src.matchAll(/INSERT INTO shopkit_order_events[\s\S]{0,120}?VALUES\s*\(\s*[^,]+,\s*'([a-z_]+)'/g)) {
        found.add(m[1]!)
      }
      // Inline log('event_name', ...)
      if (src.includes('INSERT INTO shopkit_order_events')) {
        for (const m of src.matchAll(/\blog\([^,)]*,\s*'([a-z_]+)'/g)) {
          found.add(m[1]!)
        }
        for (const m of src.matchAll(/\blog\('([a-z_]+)'/g)) {
          found.add(m[1]!)
        }
      }
    }
    const missing = [...found].filter((t) => !ORDER_EVENT_LABELS[t])
    expect(missing).toEqual([])
    expect(ORDER_EVENT_LABELS.balance_returned).toBe('Saldo dikembalikan')
    expect(ORDER_EVENT_LABELS.balance_reclaimed).toBe('Saldo dipakai ulang')
  })

  it('5d: uses "Izinkan" (never "Ijinkan") in settings and BalanceSettings', () => {
    expect(settingsDecl.settings['shopkit.balancePartial'].label).toContain('Izinkan')
    expect(settingsDecl.settings['shopkit.balancePartial'].label).not.toContain('Ijinkan')
    expect(balanceSettingsSrc).toContain('Izinkan')
    expect(balanceSettingsSrc).not.toContain('Ijinkan')
  })

  it('5e: storefront footer year follows the shop time zone (Asia/Jakarta is already 2027 at 2026-12-31T18:00Z)', async () => {
    await setupShop(10)
    vi.useFakeTimers()
    try {
      vi.setSystemTime(Date.parse('2026-12-31T18:00:00Z'))
      const res = await call('/')
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('© 2027')
      expect(html).not.toContain('© 2026')
    } finally {
      vi.useRealTimers()
    }
  })

  it('5b & 5c: closed returned-balance orders hide Sisa bayar on invoice/print/export, and /akun/saldo shows no duplicate text with a link', async () => {
    const s = await setupShop(10)
    await inMain((_sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Saldo awal', seen: 0 }, ORIGIN)
    })
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-5bc', s.budiSess.hash))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number, secret } = placed.created

    // 5c: /akun/saldo renders Pembayaran pesanan ONCE with a clickable link to the invoice
    const balView = await inMain((sql) => storeBalance(sql, s.budiSess.hash, 1)!)
    const entry = balView.history.items.find((h) => h.orderNumber === number)!
    expect(entry.orderUrl).toBe(`/invoice/${number}?s=${secret}`)
    const balHtml = renderToStaticMarkup(createElement(BalancePage, { initial: balView }))
    expect(balHtml).toContain(`href="/invoice/${number}?s=${secret}"`)
    expect(balHtml.match(/Pembayaran pesanan/g)?.length).toBe(1)

    // Cancel, reject, and expire orders with returned balance: ALL 3 hide Sisa bayar and show Saldo dikembalikan
    const makeAndEnd = async (end: 'cancel' | 'reject' | 'expire', ip: string) => {
      const o = await inMain((_sql, storage) => {
        const cur = storage.sql.exec<{ amount: number }>('SELECT coalesce((SELECT amount FROM shopkit_customer_balances WHERE customer_id = ?), 0) AS amount', s.budiId).one().amount
        if (cur !== 20_000) adjustBalance(storage, 1, s.budi.code, { direction: cur < 20_000 ? 'add' : 'subtract', amount: Math.abs(20_000 - cur), reason: 'Set 20k', seen: cur }, ORIGIN)
        return createOrder(storage, {
          ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
          shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
        }, ip, s.budiSess.hash)
      })
      if (!('created' in o)) throw new Error('expected created')
      await inMain((_sql, storage) => {
        if (end === 'cancel') expect(cancelOrder(storage, o.created.number, o.created.secret, ip)).toEqual({ ok: true })
        else if (end === 'reject') expect(paymentAction(storage, 1, o.created.number, { action: 'reject', reason: 'Stok habis' })).toEqual({ ok: true })
        else expect(paymentAction(storage, 1, o.created.number, { action: 'expire' })).toEqual({ ok: true })
      })
      return o.created
    }

    await inMain((_sql, storage) => {
      expect(cancelOrder(storage, number, secret, 'ip-5bc')).toEqual({ ok: true })
    })
    const rejected = await makeAndEnd('reject', 'ip-5b-rej')
    const expired = await makeAndEnd('expire', 'ip-5b-exp')

    for (const [label, ord] of [['cancelled', { number, secret }], ['rejected', rejected], ['expired', expired]] as const) {
      const invHtml = await (await call(`/invoice/${ord.number}?s=${ord.secret}`)).text()
      expect(invHtml, label).toContain('Saldo dikembalikan')
      expect(invHtml, label).not.toContain('Sisa bayar')

      const printInv = await (await call(`/admin/order/print?type=invoice&n=${ord.number}`, { cookie: s.admin })).text()
      expect(printInv, label).toContain('Saldo dikembalikan')
      expect(printInv, label).not.toContain('Sisa bayar')
      const printThermal = await (await call(`/admin/order/print?type=thermal&n=${ord.number}`, { cookie: s.admin })).text()
      expect(printThermal, label).toContain('Saldo dikembalikan')
      expect(printThermal, label).not.toContain('Sisa bayar')

      const tbl = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
      expect(tbl.header.slice(-4), label).toEqual(['Saldo Dipakai', 'Sisa Bayar', 'Refund Saldo', 'Refund Uang'])
      const row = tbl.rows.find((r) => r[0] === ord.number)!
      expect(row.at(-4), label).toBe(20_000)
      expect(row.at(-3), label).toBeNull()
    }
  })

  it('TC-44: Sisa bayar agrees across checkout, invoice, confirmation default, admin detail, print (incl. COD slip), emails (default & shop-edited), WhatsApp (default & shop-edited), and export', async () => {
    const s = await setupShop(30)
    // Add custom email & WhatsApp templates to verify shop-edited behavior
    await inMain((sql) => {
      saveEmailTemplate(sql, 'order_unpaid', {
        subject: 'Belum bayar #{{ order_id }}',
        body: 'Hai {{ customer_name }}, tolong transfer {{ order_price }} ya.',
        enabled: true,
      })
      saveWhatsappTemplate(sql, { name: 'Custom WA', body: 'Halo {{ customer_name }}, total pesanan {{ order_price }}. Segera bayar!' }, null)
      saveWhatsappTemplate(sql, { name: 'Custom Opt-In', body: 'Bayar {{ amount_due }} (total {{ order_price }}, saldo {{ balance_used }})' }, null)
    })

    const modes = [
      { label: 'transfer-add', uniqueCode: 'add' as const, payment: 'transfer' as const },
      { label: 'transfer-subtract', uniqueCode: 'subtract' as const, payment: 'transfer' as const },
      { label: 'online', uniqueCode: 'off' as const, payment: 'online' as const },
      { label: 'cod', uniqueCode: 'off' as const, payment: 'cod' as const },
    ]

    for (const [i, m] of modes.entries()) {
      await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: s.admin, body: {
        bankTransfer: true, instructions: '', uniqueCode: m.uniqueCode, uniqueCodeMax: 499,
        accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }],
        cod: true, codNote: 'Siapkan uang pas.', online: true,
      } })
      const bal = await inMain((sql, storage) => {
        const cur = sql.exec<{ amount: number }>('SELECT coalesce((SELECT amount FROM shopkit_customer_balances WHERE customer_id = ?), 0) AS amount', s.budiId).one().amount
        if (cur !== 20_000) adjustBalance(storage, 1, s.budi.code, { direction: cur < 20_000 ? 'add' : 'subtract', amount: Math.abs(20_000 - cur), reason: 'Set 20k', seen: cur }, ORIGIN)
        return 20_000
      })
      const prev = await inMain((sql) => checkoutPreview(sql, [{ code: s.product.code, combo: [], qty: 1 }], '35.78.01', s.budiSess.hash, {
        shipping: `courier:${s.courier.id}`, payment: m.payment, coupon: '', email: s.budi.email, useBalance: true,
      }))
      expect('balance' in prev && prev.balance?.due, m.label).toBe(40_000)

      const placed = await inMain((_sql, storage) => createOrder(storage, {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: m.payment, expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: bal,
      }, `ip-tc44-${i}`, s.budiSess.hash, { origin: ORIGIN, actorId: null, email: true }))
      expect('created' in placed, m.label).toBe(true)
      if (!('created' in placed)) return
      const { number, secret } = placed.created

      const inv = await inMain((sql) => storeInvoice(sql, number, secret)!)
      const adm = await inMain((sql) => getAdminOrder(sql, number)!)
      const due = dueOf(inv.total, inv.balanceUsed ?? 0)!
      expect(due, m.label).toBe(adm.amountDue)
      expect(inv.total! - inv.balanceUsed!, m.label).toBe(due)

      // Invoice HTML + confirmation island seed (default form amount = due)
      const invHtml = await (await call(`/invoice/${number}?s=${secret}`)).text()
      expect(invHtml, m.label).toContain(rupiahText(due))
      expect(invHtml, m.label).toContain('Saldo dipakai')
      const dataMatch = invHtml.match(/<script id="shopkit-data" type="application\/json">([^<]+)<\/script>/)
      const island = JSON.parse(dataMatch![1]!) as { invoice: { total: number } }
      expect(island.invoice.total, m.label).toBe(due)

      // Print invoice, thermal, and COD packing slip
      const printInv = await (await call(`/admin/order/print?type=invoice&n=${number}`, { cookie: s.admin })).text()
      const printThermal = await (await call(`/admin/order/print?type=thermal&n=${number}`, { cookie: s.admin })).text()
      const printSlip = await (await call(`/admin/order/print?type=slip&n=${number}`, { cookie: s.admin })).text()
      expect(printInv, m.label).toContain(rupiahText(due))
      expect(printThermal, m.label).toContain(rupiahText(due))
      if (m.payment === 'cod') {
        expect(printSlip, m.label).not.toContain('COD — Tagih')
        expect(printSlip, m.label).not.toContain(rupiahText(due))
        expect(printSlip, m.label).not.toContain(rupiahText(inv.total!))
      } else {
        expect(printSlip, m.label).not.toContain(rupiahText(inv.total!))
      }

      // Default order_invoice email has Saldo dipakai & Sisa bayar
      const mail = await inMain((sql) => sql.exec<{ text_body: string }>(
        'SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:order_invoice`,
      ).one().text_body)
      expect(mail, m.label).toContain(`Saldo dipakai: ${rupiahText(20_000)}`)
      expect(mail, m.label).toContain(`Sisa bayar: ${rupiahText(due)}`)

      // Shop-edited order_unpaid email (uses {{ order_price }} only) still includes Sisa bayar
      const vars = orderVariables(adm, { origin: ORIGIN, timeZone: 'Asia/Jakarta', staffName: 'Staf' })
      expect(vars.order_price, m.label).toBe(rupiahText(adm.total!))
      expect(vars.balance_used, m.label).toBe(rupiahText(20_000))
      expect(vars.amount_due, m.label).toBe(rupiahText(due))
      const editedUnpaid = renderOrderTemplate('Hai {{ customer_name }}, tolong transfer {{ order_price }} ya.', vars, adm, 'order_unpaid')
      expect(editedUnpaid, m.label).toBe(`Hai ${adm.buyer.name}, tolong transfer ${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)}) ya.`)

      // Queue real order_expiring, order_unpaid (shop-edited), and staff_payment_report emails
      await inMain((sql) => {
        const n = { origin: ORIGIN, actorId: null, email: true }
        queueOrderMail(sql, 'order_expiring', number, n)
        queueOrderMail(sql, 'order_unpaid', number, n)
        queueOrderMail(sql, 'staff_payment_report', number, n)
        const expiringMail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:order_expiring`).one().text_body
        const unpaidMail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:order_unpaid`).one().text_body
        const staffReportMail = sql.exec<{ text_body: string }>('SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:staff_payment_report`).one().text_body
        expect(expiringMail, m.label).toContain(`${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)})`)
        expect(unpaidMail, m.label).toContain(`${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)})`)
        expect(staffReportMail, m.label).toContain(`${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)})`)
      })

      // Duitku request payload carries exact Sisa bayar (40.000), never full total (60.000)
      if (m.payment === 'online') {
        let sentAmount: number | null = null
        const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
          if (typeof init?.body === 'string') {
            const parsed = JSON.parse(init.body) as { paymentAmount?: number }
            sentAmount = parsed.paymentAmount ?? null
          }
          return Response.json({ reference: 'REF-TC44', paymentUrl: 'https://sandbox.duitku.com/pay/1', statusCode: '00' })
        })
        try {
          const out = await call(`/api/shopkit/invoice/${number}/online`, { method: 'POST', ip: '203.0.113.99', body: { secret } })
          expect(out.status, m.label).toBe(200)
          expect(sentAmount, m.label).toBe(due)
        } finally {
          spy.mockRestore()
        }
      }

      // WhatsApp default Info Pembayaran + shop-edited + opt-in {{ amount_due }}
      const wa = await inMain((sql) => orderWhatsapp(sql, number, { origin: ORIGIN, actorId: 1, email: true })!)
      const infoPay = wa.messages.find((x) => x.name === 'Info Pembayaran')!.text
      const customWa = wa.messages.find((x) => x.name === 'Custom WA')!.text
      const optInWa = wa.messages.find((x) => x.name === 'Custom Opt-In')!.text
      expect(infoPay, m.label).toContain(`sebesar ${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)})`)
      expect(customWa, m.label).toContain(`total pesanan ${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo dipakai ${rupiahText(20_000)})`)
      expect(optInWa, m.label).toBe(`Bayar ${rupiahText(due)} (total ${rupiahText(adm.total!)}, saldo ${rupiahText(20_000)})`)
    }
  })

  it('TC-50: salesReport and homeFigures match hand sums across mixed payment/balance orders, and balance-off stays 0.3.1-identical', async () => {
    const s = await setupShop(100)
    const today = dayIn(Date.now(), 'Asia/Jakarta')
    const start = dayStart(today, 'Asia/Jakarta')

    // Balance off export parity: exact 27 columns of 0.3.1
    await inMain((sql) => saveBalanceSettings(sql, 1, false))
    const offExport = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
    expect(offExport.header).toHaveLength(27)
    expect(offExport.header).not.toContain('Saldo Dipakai')
    expect(offExport.header).not.toContain('Sisa Bayar')

    // Enable balance and create a mixed set of orders
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 300_000, reason: 'TC-50', seen: 0 }, ORIGIN)
    })

    // 1. Transfer full cash (60k + code)
    const o1 = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.siti.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '',
    }, 'ip-50-1', s.sitiSess.hash))
    // 2. Partial balance (25k balance + 35k online)
    await inMain((_sql, storage) => {
      const cur = storage.sql.exec<{ amount: number }>('SELECT amount FROM shopkit_customer_balances WHERE customer_id = ?', s.budiId).one().amount
      adjustBalance(storage, 1, s.budi.code, { direction: cur < 25_000 ? 'add' : 'subtract', amount: Math.abs(25_000 - cur), reason: 'Set 25k', seen: cur }, ORIGIN)
    })
    const o2 = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 25_000,
    }, 'ip-50-2', s.budiSess.hash))
    // 3. Full balance (60k)
    await inMain((_sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 100_000, reason: 'Set 100k', seen: 0 }, ORIGIN)
    })
    const o3 = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'balance', expectedTotal: 60_000, coupon: '', seenBalance: 100_000,
    }, 'ip-50-3', s.budiSess.hash))
    // 4. Cancelled partial balance (20k returned -> must NOT be counted in sales OR balanceUsed)
    const o4 = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'online', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 40_000,
    }, 'ip-50-4', s.budiSess.hash))
    if ('created' in o4) {
      await inMain((_sql, storage) => cancelOrder(storage, o4.created.number, o4.created.secret, 'ip-50-4'))
    }
    expect('created' in o1 && 'created' in o2 && 'created' in o3 && 'created' in o4).toBe(true)
    if (!('created' in o1 && 'created' in o2 && 'created' in o3)) return

    const total1 = await inMain((sql) => sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', o1.created.number).one().total)
    const expectedTotal = total1 + 60_000 + 60_000
    const expectedBalance = 25_000 + 60_000

    const rep = await inMain((sql) => salesReport(sql, {
      from: today, to: today, data: 'total', payment: 'valid', shipping: 'all', method: 'all', product: null, label: null,
    }))
    expect(rep.totals.orders).toBe(3)
    expect(rep.totals.total).toBe(expectedTotal)
    expect(rep.totals.products).toBe(150_000)
    expect(rep.totals.balanceUsed).toBe(expectedBalance)

    // Filter by method=balance finds ONLY the full-balance order
    const balOnly = await inMain((sql) => salesReport(sql, {
      from: today, to: today, data: 'total', payment: 'valid', shipping: 'all', method: 'balance', product: null, label: null,
    }))
    expect(balOnly.totals.orders).toBe(1)
    expect(balOnly.totals.total).toBe(60_000)
    expect(balOnly.totals.balanceUsed).toBe(60_000)

    const home = await inMain((sql) => homeFigures(sql, start + 1_000))
    expect(home.today.orders).toBe(3)
    expect(home.today.total).toBe(expectedTotal)
    expect(home.today.balanceUsed).toBe(expectedBalance)

    // On-balance CSV export includes Saldo Dipakai & Sisa Bayar at the END, and full balance shows Metode 'Saldo'
    const onExport = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
    expect(onExport.header.slice(-4)).toEqual(['Saldo Dipakai', 'Sisa Bayar', 'Refund Saldo', 'Refund Uang'])
    const row3 = onExport.rows.find((r) => r[0] === o3.created.number)!
    expect(row3[4]).toBe('Saldo')
    expect(row3.at(-4)).toBe(60_000)
    expect(row3.at(-3)).toBe(0)

    // Random mix of 30 orders across payment methods, partial/full balance, and closed statuses
    await inMain((sql, storage) => {
      let seed = 20270102
      const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x1_0000_0000 }
      const endStatuses = ['unpaid', 'paid', 'cod', 'cancelled', 'expired', 'rejected', 'refunded'] as const
      for (let i = 0; i < 30; i++) {
        const pay = (['transfer', 'online', 'cod'] as const)[Math.floor(next() * 3)]!
        const balMode = next()
        const total = 50_000 + Math.floor(next() * 5) * 10_000
        const balUsed = balMode < 0.35 ? 0 : balMode < 0.75 ? 10_000 + Math.floor(next() * 2) * 10_000 : total
        const balFull = balUsed === total ? 1 : 0
        const status = balFull ? (next() < 0.85 ? 'paid' : 'refunded') : endStatuses[Math.floor(next() * endStatuses.length)]!
        const balState = balUsed === 0 ? 'none' : ['cancelled', 'expired', 'rejected', 'refunded'].includes(status) ? 'returned' : 'held'
        const oid = sql.exec<{ id: number }>(
          `INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
             shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
             payment_status, shipping_status, stock_status, balance_used, balance_state, balance_full, created_at, updated_at)
           VALUES (?, 's', 'r@b.com', 'R', '0812', '35.78.01', 'A, B, Jawa Timur', 'Jl', '60111',
             'K', '', 10000, 100, ?, 0, ?, 0, ?, ?, 'unshipped', 'not_reduced', ?, ?, ?, ?, ?) RETURNING id`,
          `RND50-${i}`, pay, total - 10_000, total, status, balUsed, balState, balFull, start + 1_000 + i, start + 1_000 + i,
        ).one().id
        sql.exec(
          `INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, image, price, grams, qty, digital)
           VALUES (?, 0, NULL, 'P-RND', 'Uji', '', '[]', '', NULL, ?, 100, 1, 0)`,
          oid, total - 10_000,
        )
      }

      const validRows = sql.exec<{ total: number; subtotal: number; bal: number }>(
        `SELECT total, subtotal, CASE WHEN balance_state = 'held' THEN balance_used ELSE 0 END AS bal
         FROM shopkit_orders WHERE created_at >= ? AND payment_status NOT IN ('failed', 'rejected', 'cancelled', 'expired', 'refunded')`,
        start,
      ).toArray()
      const sumTotal = validRows.reduce((a, r) => a + r.total, 0)
      const sumProducts = validRows.reduce((a, r) => a + r.subtotal, 0)
      const sumBal = validRows.reduce((a, r) => a + r.bal, 0)

      const repAll = salesReport(sql, {
        from: today, to: today, data: 'total', payment: 'valid', shipping: 'all', method: 'all', product: null, label: null,
      })
      expect(repAll.totals.orders).toBe(validRows.length)
      expect(repAll.totals.total).toBe(sumTotal)
      expect(repAll.totals.products).toBe(sumProducts)
      expect(repAll.totals.balanceUsed).toBe(sumBal)

      const homeAll = homeFigures(sql, start + 5_000)
      expect(homeAll.today.orders).toBe(validRows.length)
      expect(homeAll.today.total).toBe(sumTotal)
      expect(homeAll.today.balanceUsed).toBe(sumBal)
    })

    // Measure row costs on this store (report/home/list)
    const costs = await inMain((sql) => ({
      report: measureRows(sql, () => salesReport(sql, { from: addDays(today, -29), to: today, data: 'products', payment: 'valid', shipping: 'all', method: 'all', product: null, label: null })),
      home: measureRows(sql, () => homeFigures(sql, start + 1_000)),
      list: measureRows(sql, () => listOrders(sql, '?page=1&size=20')),
    }))
    console.log('16H_COSTS:', JSON.stringify({
      report: { read: costs.report.read },
      home: { read: costs.home.read },
      list: { read: costs.list.read },
    }))
  })

  it('H1: paid/refund_requested/refund_rejected never show Sisa bayar across invoice, email, WA, print, export, and all statuses x balance cases', async () => {
    const s = await setupShop(30)
    await inMain((_sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'H1', seen: 0 }, ORIGIN)
    })
    // Part-balance transfer order marked PAID
    const placed = await inMain((_sql, storage) => createOrder(storage, {
      ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
      shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
    }, 'ip-h1-1', s.budiSess.hash, { origin: ORIGIN, actorId: null, email: true }))
    expect('created' in placed).toBe(true)
    if (!('created' in placed)) return
    const { number, secret } = placed.created
    const total = await inMain((sql) => sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', number).one().total)
    const cashPaid = total - 20_000

    await inMain((_sql, storage) => {
      expect(paymentAction(storage, 1, number, { action: 'paid' }, { origin: ORIGIN, actorId: 1, email: true })).toEqual({ ok: true })
    })

    // order_paid email must NOT say "Sisa bayar", must show split
    const paidMail = await inMain((sql) => sql.exec<{ text_body: string }>(
      'SELECT text_body FROM mail_outbox WHERE ref = ?', `shopkit:order:${number}:order_paid`,
    ).one().text_body)
    expect(paidMail).not.toContain('Sisa bayar')
    expect(paidMail).toContain(`Saldo dipakai: ${rupiahText(20_000)}`)
    expect(paidMail).toContain(`Dibayar lewat Transfer Bank: ${rupiahText(cashPaid)}`)

    // Invoice HTML, printed invoice, thermal: NO "Sisa bayar", shows payment split
    const invHtml = await (await call(`/invoice/${number}?s=${secret}`)).text()
    expect(invHtml).not.toContain('Sisa bayar')
    expect(invHtml).toContain('Saldo dipakai')
    expect(invHtml).toContain('Dibayar lewat Transfer Bank')
    expect(invHtml).toContain(rupiahText(cashPaid))

    const printInv = await (await call(`/admin/order/print?type=invoice&n=${number}`, { cookie: s.admin })).text()
    expect(printInv).not.toContain('Sisa bayar')
    expect(printInv).toContain('Dibayar lewat Transfer Bank')
    expect(printInv).toContain(rupiahText(cashPaid))

    const printThermal = await (await call(`/admin/order/print?type=thermal&n=${number}`, { cookie: s.admin })).text()
    expect(printThermal).not.toContain('Sisa bayar')
    expect(printThermal).toContain('Dibayar lewat Transfer Bank')
    expect(printThermal).toContain(rupiahText(cashPaid))

    // CSV export: Sisa Bayar is 0 once paid, Refund Saldo/Uang are 0
    const tbl = await inMain((sql) => exportTable(sql, 'orders', ORIGIN, { tab: '', from: '', to: '', label: null }))
    const row = tbl.rows.find((r) => r[0] === number)!
    expect(row.at(-4)).toBe(20_000)
    expect(row.at(-3)).toBe(0)
    expect(row.at(-2)).toBe(0)
    expect(row.at(-1)).toBe(0)

    // Exhaustive matrix: every payment_status x (part, full, returned) on template vars + email + invoice HTML
    const statuses = [
      'unpaid', 'confirmable', 'awaiting_shipping_cost', 'processing', 'cod',
      'paid', 'refund_requested', 'refund_rejected',
      'cancelled', 'rejected', 'expired', 'failed', 'refunded',
    ] as const
    const waiting = new Set(['unpaid', 'confirmable', 'awaiting_shipping_cost', 'processing', 'cod'])
    const moneyIn = new Set(['paid', 'refund_requested', 'refund_rejected'])

    for (const status of statuses) {
      for (const kind of ['part', 'full', 'returned'] as const) {
        const balanceUsed = kind === 'full' ? 60_000 : 20_000
        const balanceFull = kind === 'full'
        const balanceState = kind === 'returned' ? 'returned' : 'held'
        const ordTotal = status === 'awaiting_shipping_cost' ? null : 60_000
        const mockOrder: AdminOrder = {
          ...(await inMain((sql) => getAdminOrder(sql, number)!)),
          paymentStatus: status,
          paymentMethod: balanceFull ? 'balance' : 'online',
          total: ordTotal,
          balanceUsed,
          balanceFull,
          balanceState,
        }
        const vars = orderVariables(mockOrder, { origin: ORIGIN, timeZone: 'Asia/Jakarta', staffName: 'Staf' })
        const label = `${status}/${kind}`
        if (waiting.has(status)) {
          if (ordTotal === null) expect(vars.amount_due, label).toBe('Menunggu ongkir')
          else expect(vars.amount_due, label).toBe(rupiahText(balanceFull ? 0 : 40_000))
        } else if (moneyIn.has(status)) {
          expect(vars.amount_due, label).toBe('Rp0')
          const rendered = renderOrderTemplate('Halo {{ customer_name }}, pembayaran {{ order_price }} diterima.', vars, mockOrder, 'order_paid')
          expect(rendered, label).not.toContain('Sisa bayar')
        } else {
          const rendered = renderOrderTemplate('Total: {{ order_price }}', vars, mockOrder, 'order_invoice')
          expect(rendered, label).not.toContain('Sisa bayar')
        }
      }
    }

    // Late Duitku payment with balance_state = 'returned' and status = 'refund_requested': must NOT ask for money
    await inMain((sql) => {
      sql.exec("UPDATE shopkit_orders SET payment_status = 'refund_requested', balance_state = 'returned' WHERE number = ?", number)
    })
    const lateInv = await (await call(`/invoice/${number}?s=${secret}`)).text()
    expect(lateInv).not.toContain('Sisa bayar')
    expect(lateInv).toContain('Saldo dipakai (dikembalikan)')
    expect(lateInv).toContain('Dibayar lewat Transfer Bank')
  })

  it('H2: shop-edited templates rewrite every {{ order_price }} outside Total: lines (body and subject) while waiting', () => {
    const base: AdminOrder = {
      po: null,
      number: 'TB-H2', invoiceUrl: '/invoice/TB-H2?s=x', createdAt: 1, expiresAt: null, paidAt: null,
      paymentStatus: 'unpaid', shippingStatus: 'unshipped', stockStatus: 'not_reduced', paymentMethod: 'transfer',
      balanceUsed: 20_000, balanceState: 'held', balanceFull: false, amountDue: 40_027,
      buyer: { name: 'Budi', email: 'b@example.com', phone: '0812', newsletter: false }, customer: null, dropshipper: null,
      address: null, shipping: { name: 'JNE', estimate: '', cost: 10_000, grams: 100, pickup: false },
      note: '', staffNote: '', refundReason: null, refund: null,
      items: [], subtotal: 50_000, discount: 0, discounts: [], uniqueCode: 27, total: 60_027,
      profit: { total: 0, missingCost: 0 }, payments: [], shipments: [], return: null, labels: [],
      digital: null, preorder: null, events: [], printed: { invoice: false, slip: false, thermal: false },
    }
    const vars = orderVariables(base, { origin: ORIGIN, timeZone: 'Asia/Jakarta', staffName: 'Staf' })
    const first = 'Rp40.027 (total Rp60.027, saldo dipakai Rp20.000)'

    // 1. Plain custom WA/email without "sebesar"
    expect(renderOrderTemplate('Halo kak, silakan transfer {{ order_price }} ke BCA 123.', vars, base))
      .toBe(`Halo kak, silakan transfer ${first} ke BCA 123.`)
    // 2. Total: line stays and gets the two lines below it; later {{ order_price }} becomes Sisa bayar
    expect(renderOrderTemplate('Total: {{ order_price }}\nMohon transfer {{ order_price }} hari ini.', vars, base))
      .toBe('Total: Rp60.027\nSaldo dipakai: Rp20.000\nSisa bayar: Rp40.027\nMohon transfer Rp40.027 (total Rp60.027, saldo dipakai Rp20.000) hari ini.')
    // 3. Wrapped in markdown asterisks
    expect(renderOrderTemplate('Bayar sebesar *{{ order_price }}* ya kak', vars, base))
      .toBe(`Bayar sebesar *${first}* ya kak`)
    // 4. Multiple occurrences: first expanded, second short
    expect(renderOrderTemplate('Bayar sebesar {{ order_price }}. Ingat ya, {{ order_price }}!', vars, base))
      .toBe(`Bayar sebesar ${first}. Ingat ya, Rp40.027!`)
    // 5. Subject uses the exact same rule
    expect(renderOrderTemplate('Tagihan #{{ order_id }}: {{ order_price }} (cek {{ order_price }})', vars, base, 'order_unpaid', { isSubject: true }))
      .toBe(`Tagihan #TB-H2: ${first} (cek Rp40.027)`)
  })

  it('H4: /api/admin/shopkit/access exposes balanceUsed once any order ever used balance (even when off and balance is 0)', async () => {
    const s = await setupShop(10)
    await inMain((sql) => saveBalanceSettings(sql, 1, false))
    const before = await (await call('/api/admin/shopkit/access', { cookie: s.admin })).json<{ balanceOn: boolean; hasBalance: boolean; balanceUsed: boolean }>()
    expect(before).toMatchObject({ balanceOn: false, hasBalance: false, balanceUsed: false })

    // Use balance on one order, then turn feature off
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'H4', seen: 0 }, ORIGIN)
      const placed = createOrder(storage, {
        ...BUYER, email: s.budi.email, lines: [{ code: s.product.code, combo: [], qty: 1 }],
        shipping: `courier:${s.courier.id}`, payment: 'transfer', expectedTotal: 60_000, coupon: '', useBalance: true, seenBalance: 20_000,
      }, 'ip-h4', s.budiSess.hash)
      expect('created' in placed).toBe(true)
      saveBalanceSettings(sql, 1, false)
    })
    const after = await (await call('/api/admin/shopkit/access', { cookie: s.admin })).json<{ balanceOn: boolean; hasBalance: boolean; balanceUsed: boolean }>()
    expect(after).toMatchObject({ balanceOn: false, hasBalance: false, balanceUsed: true })
  })
})

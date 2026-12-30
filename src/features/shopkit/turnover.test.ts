import { exports } from 'cloudflare:workers'
import { runDurableObjectAlarm } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated } from './order'
import { BUYER, productInput } from './order.sample'
import type { PaymentSettingsView } from './payment'
import { alarm, dayOf, DAY, inMain, main, poShop } from './po.sample'
import { recount, settleOrder } from './settle'
import { arrivedDay, netOf, readyAt } from './turnover'
import { call } from '../../../tests/helpers'

const ROLLBACK = Symbol('rollback')
const DUITKU_CODE = 'DS12345'
const DUITKU_KEY = 'abcdef0123456789abcdef0123456789'
const DUITKU_PAGE = 'https://app-sandbox.duitku.com/redirect_checkout?reference=DREF1'

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const hmac = async (text: string, key = DUITKU_KEY) =>
  hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(text)))

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type TurnoverRow = {
  order_id: number
  customer_id: number | null
  group_id: number | null
  paid_day: string
  net: number
  earns: number
  period_id: number | null
  ready_at: number | null
  ready: number
}

const readTurnover = (sql: SqlStorage) =>
  sql.exec<TurnoverRow>('SELECT order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready FROM shopkit_turnover ORDER BY order_id').toArray()

async function checkMatchesRecount(step: number, label: string, now = Date.now()) {
  const result = await inMain((sql, storage) => {
    const stored = readTurnover(sql)
    const storedEntries = sql.exec<{ id: number; customer_id: number | null; period_id: number; delta: number; after: number; kind: string }>('SELECT id, customer_id, period_id, delta, after, kind FROM shopkit_point_entries ORDER BY id').toArray()
    const expectedIds = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE paid_at IS NOT NULL AND customer_id IS NOT NULL ORDER BY id').toArray().map((r) => r.id)
    const unpaidWithRow = sql.exec<{ id: number }>('SELECT t.order_id AS id FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.paid_at IS NULL ORDER BY t.order_id').toArray().map((r) => r.id)
    let recounted: TurnoverRow[] = []
    let recountedEntries: typeof storedEntries = []
    try {
      storage.transactionSync(() => {
        recount(sql, { limit: 1000 }, now)
        recounted = readTurnover(sql)
        recountedEntries = sql.exec<typeof storedEntries[number]>('SELECT id, customer_id, period_id, delta, after, kind FROM shopkit_point_entries ORDER BY id').toArray()
        throw ROLLBACK
      })
    } catch (e) {
      if (e !== ROLLBACK) throw e
    }
    return { stored, recounted, storedEntries, recountedEntries, expectedIds, unpaidWithRow }
  })
  expect(result.unpaidWithRow, `step ${step} (${label}): unpaid order has turnover row`).toEqual([])
  expect(result.stored.map((r) => r.order_id), `step ${step} (${label}): turnover order ids`).toEqual(result.expectedIds)
  expect(result.stored, `step ${step} (${label}): stored turnover matches recount`).toEqual(result.recounted)
  expect(result.storedEntries, `step ${step} (${label}): stored point entries match recount`).toEqual(result.recountedEntries)
  // Running sum invariant on every point ledger row.
  const running = new Map<string, number>()
  for (const e of result.storedEntries) {
    const key = `${e.customer_id ?? 'null'}:${e.period_id}`
    const next = (running.get(key) ?? 0) + e.delta
    expect(e.after, `step ${step} (${label}): entry ${e.id} running sum`).toBe(next)
    running.set(key, next)
  }
  // No overlapping periods and at most one open-ended period.
  const periods = await inMain((sql) =>
    sql.exec<{ id: number; first_day: string; last_day: string | null }>('SELECT id, first_day, last_day FROM shopkit_point_periods ORDER BY first_day, id').toArray())
  expect(periods.filter((p) => p.last_day === null).length, `step ${step} (${label}): open-ended periods`).toBeLessThanOrEqual(1)
  for (let i = 0; i < periods.length - 1; i++) {
    expect(periods[i]!.last_day !== null && periods[i]!.last_day! < periods[i + 1]!.first_day, `step ${step} (${label}): periods overlap`).toBe(true)
  }
}

describe('TC-31 random sequence turnover consistency', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('matches recount after every random action across transfer, digital, COD, online, and PO List orders', async () => {
    const seed = 20261231
    console.info(`TC-31 seed=${seed}`)
    const rng = mulberry32(seed)
    const pick = <T,>(items: readonly T[]) => items[Math.floor(rng() * items.length)]!

    const shop = await poShop()
    const { admin, send, budi, siti, period } = shop
    // Enable loyalty points immediately on payment so TC-31 also exercises points ledger consistency and running sums.
    const yearStart = `${dayOf(Date.now()).slice(0, 4)}-01-01`
    expect(await (main() as unknown as { shopkitSavePointSettings(actorId: number, input: unknown): Promise<unknown> }).shopkitSavePointSettings(1, {
      enabled: true, from: yearStart, for: 'all', per: 50_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7,
    })).toEqual({ ok: true })

    // Enable COD and Duitku online payments.
    expect((await call('/api/admin/settings/shopkit-duitku', {
      method: 'PUT', cookie: admin,
      body: { changes: { 'shopkit.duitkuMerchantCode': DUITKU_CODE, 'shopkit.duitkuApiKey': DUITKU_KEY, 'shopkit.duitkuMode': 'sandbox' } },
    })).status).toBe(200)
    const paySettings = await (await send('payment')).json<PaymentSettingsView>()
    expect((await send('payment', 'PUT', { ...paySettings, cod: true, online: true, uniqueCode: 'add' })).status).toBe(200)

    let duitkuState: { statusCode: string; amount?: string } = { statusCode: '00', amount: '170000' }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (!new URL(url).hostname.endsWith('duitku.com')) throw new Error(`unexpected fetch to ${url}`)
      if (url.endsWith('/createInvoice')) return Response.json({ statusCode: '00', reference: 'DREF1', paymentUrl: DUITKU_PAGE })
      if (url.endsWith('/transactionStatus')) return Response.json({ reference: 'DREF1', ...duitkuState })
      return Response.json({ responseCode: '00', paymentFee: [{ paymentName: 'QRIS' }] })
    })

    const courier = (await (await send('couriers')).json<{ id: number }[]>())[0]!
    const bankAccount = paySettings.accounts[0]!
    const digitalRes = await send('products', 'POST', productInput(0, {
      name: 'Ebook', digital: true, digitalFiles: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/ebook' }], trackStock: false,
      priceRules: [{ opts: [], minQty: 1, price: 35_000, compareAt: null, cost: null }],
      weightRules: [{ opts: [], grams: 0 }],
    }))
    expect(digitalRes.status, await digitalRes.clone().text()).toBe(201)
    const digital = await digitalRes.json<Product>()
    const physRes = await send('products', 'POST', productInput(100, {
      name: 'Baju',
      priceRules: [{ opts: [], minQty: 1, price: 80_000, compareAt: null, cost: null }],
      weightRules: [{ opts: [], grams: 300 }],
    }))
    expect(physRes.status, await physRes.clone().text()).toBe(201)
    const phys = await physRes.json<Product>()

    const makeOrder = async (body: object, cookie?: string) => {
      const res = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.70', cookie, body })
      expect(res.status, await res.clone().text()).toBe(201)
      return res.json<OrderCreated>()
    }

    // 1. Transfer order (physical)
    const oTransfer = await makeOrder({
      ...BUYER, lines: [{ code: phys.code, combo: [], qty: 2 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 170_000,
    }, budi.cookie)

    // 2. Digital order (transfer)
    const oDigital = await makeOrder({
      ...BUYER, email: siti.email, lines: [{ code: digital.code, combo: [], qty: 1 }],
      shipping: 'digital', payment: 'transfer', expectedTotal: 35_000,
    }, siti.cookie)

    // 3. COD order (physical)
    const oCod = await makeOrder({
      ...BUYER, email: 'cod@example.com', name: 'Cici', lines: [{ code: phys.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'cod', expectedTotal: 90_000,
    })

    // 4. Online order (Duitku)
    const oOnline = await makeOrder({
      ...BUYER, lines: [{ code: phys.code, combo: [], qty: 2 }],
      shipping: `courier:${courier.id}`, payment: 'online', expectedTotal: 170_000,
    }, budi.cookie)
    expect((await call(`/api/shopkit/invoice/${oOnline.number}/online`, { method: 'POST', body: { secret: oOnline.secret } })).status).toBe(200)
    const onlineMerchantId = await inMain((sql) =>
      sql.exec<{ merchant_order_id: string }>('SELECT merchant_order_id FROM shopkit_online_payments ORDER BY id DESC LIMIT 1').one().merchant_order_id)

    // 5. PO List order (2 items: Buku A x2, Buku B x1)
    const p = await period()
    await p.fill(budi, [2, 1])
    await p.open()
    const poRes = await p.checkout(budi, [2, 1])
    expect(poRes.status, await poRes.clone().text()).toBe(201)
    const oPo = await poRes.json<OrderCreated>()

    // 6. Second online order paid late after cancel/expire
    const oOnlineLate = await makeOrder({
      ...BUYER, email: 'late@example.com', name: 'Lani', lines: [{ code: phys.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'online', expectedTotal: 90_000,
    })
    expect((await call(`/api/shopkit/invoice/${oOnlineLate.number}/online`, { method: 'POST', body: { secret: oOnlineLate.secret } })).status).toBe(200)
    const onlineLateMerchantId = await inMain((sql) =>
      sql.exec<{ merchant_order_id: string }>('SELECT merchant_order_id FROM shopkit_online_payments ORDER BY id DESC LIMIT 1').one().merchant_order_id)

    // 7. Transfer order to exercise buyer cancel & expiry
    const oCancel = await makeOrder({
      ...BUYER, email: 'cancel@example.com', name: 'Kiki', lines: [{ code: phys.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 90_000,
    })

    const orders = [oTransfer, oDigital, oCod, oOnline, oPo, oOnlineLate, oCancel]
    const duitkuCallback = async (merchantOrderId: string, amount: number, statusCode = '00') => {
      duitkuState = { statusCode, amount: String(amount) }
      const fields = { merchantCode: DUITKU_CODE, amount: String(amount), merchantOrderId, resultCode: statusCode, reference: 'DREF1', signature: await hmac(`${DUITKU_CODE}${amount}${merchantOrderId}`) }
      await exports.default.fetch(new Request('http://example.com/api/webhook/duitku', { method: 'POST', body: new URLSearchParams(fields) }))
    }

    const detail = async (o: OrderCreated) => (await send(`orders/${o.number}`)).json<AdminOrder>()

    // Keep track of baseline state.
    await checkMatchesRecount(0, 'initial')

    // Guarantee we hit key actions (online callback, buyer requestRefund, shipping, item refunds, etc.)
    // along with lots of random valid and invalid actions.
    const scripted: [string, () => Promise<unknown>][] = [
      ['online callback paid', () => duitkuCallback(onlineMerchantId, 170_000)],
      ['transfer paid', () => send(`orders/${oTransfer.number}/payment`, 'POST', { action: 'paid' })],
      ['transfer shipped', () => send(`orders/${oTransfer.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'JNE1', items: null })],
      ['transfer requestRefund', () => call(`/api/shopkit/invoice/${oTransfer.number}/refund`, { method: 'POST', body: { secret: oTransfer.secret, reason: 'Barang kurang pas di badan' } })],
      ['transfer reject_refund', () => send(`orders/${oTransfer.number}/payment`, 'POST', { action: 'reject_refund', reason: 'Sudah sesuai' })],
      ['transfer delivered', () => send(`orders/${oTransfer.number}/shipping`, 'POST', { action: 'delivered' })],
      ['transfer refund custom', () => send(`orders/${oTransfer.number}/payment`, 'POST', { action: 'refund', mode: 'custom', amount: 30_000, reason: 'Refund sebagian' })],
      ['transfer cancel_refund', () => send(`orders/${oTransfer.number}/payment`, 'POST', { action: 'cancel_refund' })],
      ['po paid', () => send(`orders/${oPo.number}/payment`, 'POST', { action: 'paid' })],
      ['po refund_item 0', () => send(`orders/${oPo.number}/payment`, 'POST', { action: 'refund_item', position: 0, amount: 40_000, reason: 'Produk A habis' })],
      ['po ship rest', () => send(`orders/${oPo.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'JNEPO', items: null })],
      ['po cancel_refund_item 0', () => send(`orders/${oPo.number}/payment`, 'POST', { action: 'cancel_refund_item', position: 0 })],
      ['cod ship', () => send(`orders/${oCod.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'JNECOD', items: null })],
      ['cod delivered', () => send(`orders/${oCod.number}/shipping`, 'POST', { action: 'delivered' })],
      ['cod paid after delivery', () => send(`orders/${oCod.number}/payment`, 'POST', { action: 'paid' })],
      ['digital paid', () => send(`orders/${oDigital.number}/payment`, 'POST', { action: 'paid' })],
      ['digital refund minus_shipping', () => send(`orders/${oDigital.number}/payment`, 'POST', { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Batal beli' })],
      ['onlineLate cancel', () => call(`/api/shopkit/invoice/${oOnlineLate.number}/cancel`, { method: 'POST', body: { secret: oOnlineLate.secret } })],
      ['onlineLate callback paid late', () => duitkuCallback(onlineLateMerchantId, 90_000)],
      ['onlineLate refund total', () => send(`orders/${oOnlineLate.number}/payment`, 'POST', { action: 'refund', mode: 'total', amount: null, reason: 'Late online payment' })],
      ['cancel order expire alarm', async () => {
        await inMain((sql) => { sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - 1000, oCancel.number) })
        await alarm()
      }],
    ]

    for (let i = 0; i < scripted.length; i++) {
      const [label, run] = scripted[i]!
      await run()
      await checkMatchesRecount(i + 1, label)
    }

    // Now run 100 random actions (both valid and refused) across all orders.
    const actions = [
      'report', 'cancel_buyer', 'request_refund',
      'paid', 'reject_report', 'reject', 'expire',
      'method_cod', 'method_transfer', 'method_online',
      'total_down', 'total_up',
      'refund_total', 'refund_minus_shipping', 'refund_custom', 'reject_refund', 'cancel_refund',
      'refund_item_0', 'refund_item_1', 'cancel_refund_item_0', 'cancel_refund_item_1',
      'pack', 'ship_all', 'ship_partial', 'cancel_shipment', 'return', 'return_received', 'delivered',
      'online_callback_paid', 'online_callback_mismatch', 'online_callback_failed',
      'expire_alarm',
    ] as const

    for (let i = 0; i < 100; i++) {
      const o = pick(orders)
      const act = pick(actions)
      const label = `${act} on ${o.number}`
      switch (act) {
        case 'report':
          await call(`/api/shopkit/invoice/${o.number}/payment`, { method: 'POST', body: {
            secret: o.secret, transferDate: dayOf(Date.now()), accountId: bankAccount.id, fromBank: 'BRI', fromName: 'Tester', amount: 100_000,
          } })
          break
        case 'cancel_buyer':
          await call(`/api/shopkit/invoice/${o.number}/cancel`, { method: 'POST', body: { secret: o.secret } })
          break
        case 'request_refund':
          await call(`/api/shopkit/invoice/${o.number}/refund`, { method: 'POST', body: { secret: o.secret, reason: 'Uji refund acak' } })
          break
        case 'paid':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'paid' })
          break
        case 'reject_report':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'reject_report' })
          break
        case 'reject':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'reject', reason: 'Ditolak uji' })
          break
        case 'expire':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'expire' })
          break
        case 'method_cod':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'method', method: 'cod' })
          break
        case 'method_transfer':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'method', method: 'transfer' })
          break
        case 'method_online':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'method', method: 'online' })
          break
        case 'total_down':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'total', total: 50_000 })
          break
        case 'total_up':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'total', total: 220_000 })
          break
        case 'refund_total':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'refund', mode: 'total', amount: null, reason: 'Refund total acak' })
          break
        case 'refund_minus_shipping':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Refund tanpa ongkir' })
          break
        case 'refund_custom':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'refund', mode: 'custom', amount: 15_000, reason: 'Refund khusus acak' })
          break
        case 'reject_refund':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'reject_refund', reason: 'Ditolak acak' })
          break
        case 'cancel_refund':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'cancel_refund' })
          break
        case 'refund_item_0':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'refund_item', position: 0, amount: 25_000, reason: 'Refund item 0' })
          break
        case 'refund_item_1':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'refund_item', position: 1, amount: 10_000, reason: 'Refund item 1' })
          break
        case 'cancel_refund_item_0':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'cancel_refund_item', position: 0 })
          break
        case 'cancel_refund_item_1':
          await send(`orders/${o.number}/payment`, 'POST', { action: 'cancel_refund_item', position: 1 })
          break
        case 'pack':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'pack' })
          break
        case 'ship_all':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: `R${i}`, items: null })
          break
        case 'ship_partial': {
          const d = await detail(o)
          const item = d.items.find((it) => it.qty - it.shipped > 0 && !it.refund)
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: `P${i}`, items: item ? [{ position: item.position, qty: 1 }] : null })
          break
        }
        case 'cancel_shipment':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'cancel_shipment' })
          break
        case 'return':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'return', courier: 'JNE', resi: `RET${i}`, note: 'Retur', items: null })
          break
        case 'return_received':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'return_received', restock: rng() > 0.5 })
          break
        case 'delivered':
          await send(`orders/${o.number}/shipping`, 'POST', { action: 'delivered' })
          break
        case 'online_callback_paid':
          if (o === oOnline) await duitkuCallback(onlineMerchantId, 170_000)
          else if (o === oOnlineLate) await duitkuCallback(onlineLateMerchantId, 90_000)
          break
        case 'online_callback_mismatch':
          if (o === oOnline) await duitkuCallback(onlineMerchantId, 123_456)
          break
        case 'online_callback_failed':
          if (o === oOnlineLate) await duitkuCallback(onlineLateMerchantId, 90_000, '02')
          break
        case 'expire_alarm':
          await inMain((sql) => { sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - DAY, o.number) })
          await runDurableObjectAlarm(main())
          break
      }
      await checkMatchesRecount(scripted.length + i + 1, label)
    }

    // Confirm recount is idempotent (second run writes zero rows).
    const idempotency = await inMain((sql) => {
      const before = readTurnover(sql)
      const cursor = recount(sql, { limit: 1000 })
      const after = readTurnover(sql)
      return { before, after, cursor }
    })
    expect(idempotency.after).toEqual(idempotency.before)
    expect(idempotency.cursor.done).toBe(true)
  }, 20_000)
})

const wib = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(year, month - 1, day, hour - 7, minute, 0)

const turnoverOf = (number: string) => inMain((sql) =>
  sql.exec<TurnoverRow>('SELECT t.* FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.number = ?', number).toArray()[0] ?? null)

const orderIdOf = (number: string) => inMain((sql) =>
  sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).one().id)

describe('TC-32 net calculation (hand-written expected numbers)', () => {
  it('computes netOf across discounts, unique codes, manual totals, and refunds', () => {
    // Goods 100k, shipping 10k, unique code +123, no refund -> 100k.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 123, total: 110_123, refunds: 0 })).toBe(100_000)
    // Product discount 20k + Gratis Ongkir 15k + unique code +250 -> 180k.
    expect(netOf({ subtotal: 200_000, productDiscount: 20_000, shippingCost: 15_000, shippingDiscount: 15_000, uniqueCode: 250, total: 180_250, refunds: 0 })).toBe(180_000)
    // Partial shipping discount (20k shipping, 10k off) -> 200k.
    expect(netOf({ subtotal: 200_000, productDiscount: 0, shippingCost: 20_000, shippingDiscount: 10_000, uniqueCode: 0, total: 210_000, refunds: 0 })).toBe(200_000)
    // Product discount exceeds subtotal -> 0.
    expect(netOf({ subtotal: 50_000, productDiscount: 60_000, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 0, total: 10_000, refunds: 0 })).toBe(0)
    // Added unique code (+321): full refund, Total Dikurangi Ongkir, partial refund.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 321, total: 110_321, refunds: 110_321 })).toBe(0)
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 321, total: 110_321, refunds: 100_321 })).toBe(0)
    expect(netOf({ subtotal: 200_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 321, total: 210_321, refunds: 50_000 })).toBe(150_000)
    // Subtracted unique code (-321): no refund, full refund, Total Dikurangi Ongkir, partial refund.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: -321, total: 109_679, refunds: 0 })).toBe(100_000)
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: -321, total: 109_679, refunds: 109_679 })).toBe(0)
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: -321, total: 109_679, refunds: 99_679 })).toBe(0)
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: -321, total: 109_679, refunds: 40_000 })).toBe(60_000)
    // Ubah Total up above goods -> capped at goods (100k).
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 100, total: 150_100, refunds: 0 })).toBe(100_000)
    // Ubah Total down below goods -> 80,100 - 100 - 10,000 = 70,000.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 100, total: 80_100, refunds: 0 })).toBe(70_000)
    // Ubah Total below shipping -> 0.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 0, total: 5_000, refunds: 0 })).toBe(0)
    // Item refund + whole refund combined -> 0.
    expect(netOf({ subtotal: 100_000, productDiscount: 0, shippingCost: 10_000, shippingDiscount: 0, uniqueCode: 0, total: 110_000, refunds: 40_000 + 70_000 })).toBe(0)
  })

  it('tracks real orders through discounts, unique codes both ways, Ubah Total, gifts, bundles, resellers, PO List, and deletion', async () => {
    const shop = await poShop()
    const { admin, send, gold, silver, a, budi, period } = shop
    const courier = (await (await send('couriers')).json<{ id: number }[]>())[0]!
    const paySettings = await (await send('payment')).json<PaymentSettingsView>()
    const pay = (number: string, body: object) => send(`orders/${number}/payment`, 'POST', body)

    // Product (Rp100.000, reseller Gold Rp85.000) and gift product (Rp25.000).
    const prod = await (await send('products', 'POST', productInput(50, {
      name: 'Jaket',
      resellerRules: [{ groupId: gold, opts: [], minQty: 1, price: 85_000 }],
      priceRules: [{ opts: [], minQty: 1, price: 100_000, compareAt: null, cost: null }],
    }))).json<Product>()
    const gift = await (await send('products', 'POST', productInput(50, {
      name: 'Stiker',
      priceRules: [{ opts: [], minQty: 1, price: 25_000, compareAt: null, cost: null }],
    }))).json<Product>()

    // Discounts: automatic 15k off products (min 150k), Gratis Ongkir (min 150k), and free gift coupon.
    const makeDiscount = async (body: object) => {
      const r = await send('discounts', 'POST', {
        maxAmount: null, freeProduct: null, minTotal: null, minQty: null, payment: null,
        customerIds: [], groupIds: [], productIds: [], catalogIds: [], categoryIds: [],
        startsAt: null, endsAt: null, code: '', maxUses: null, maxPerCustomer: null,
        stackable: true, active: true, tags: [], notes: '', ...body,
      })
      expect(r.status, await r.clone().text()).toBe(201)
    }
    await makeDiscount({ name: 'Potong Produk', type: 'amount', value: 15_000, minTotal: 150_000 })
    await makeDiscount({ name: 'Gratis Ongkir', type: 'free_shipping', value: 0, minTotal: 150_000 })
    await makeDiscount({ name: 'Hadiah Stiker', type: 'free_product', value: 0, freeProduct: { code: gift.code, combo: [], qty: 1 }, code: 'GIFT' })

    // Bundle: Jaket + Gift with Rp10.000 cut -> 100k + 25k - 10k = 115k.
    const bundleRes = await send('bundles', 'POST', {
      name: 'Paket Jaket', slug: 'paket-jaket', description: '', image: null, visibility: 'public',
      priceType: 'cut', priceValue: 10_000,
      groups: [
        { name: 'Utama', optional: 'no', products: [prod.code] },
        { name: 'Bonus', optional: 'no', products: [gift.code] },
      ],
    })
    expect(bundleRes.status, await bundleRes.clone().text()).toBe(201)
    const bundle = await bundleRes.json<{ code: string }>()

    let ipSeq = 80
    const checkout = async (body: object, cookie?: string) => {
      const r = await call('/api/shopkit/checkout', { method: 'POST', ip: `203.0.113.${ipSeq++}`, cookie, body })
      expect(r.status, await r.clone().text()).toBe(201)
      return r.json<OrderCreated>()
    }

    // 1. Unique code ADDED: 2 x Jaket (200k) - 15k product discount + 0 shipping (10k Gratis Ongkir) + unique code -> net 185,000.
    const oAdd = await checkout({
      ...BUYER, email: 'guest-add@example.com', name: 'Guest Add',
      lines: [{ code: prod.code, combo: [], qty: 2 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 185_000,
    })
    expect(await turnoverOf(oAdd.number)).toBeNull() // unpaid has no row
    expect((await pay(oAdd.number, { action: 'paid' })).status).toBe(200)
    expect(await turnoverOf(oAdd.number)).toMatchObject({ net: 185_000, group_id: null, earns: 0, period_id: null })
    // Partial refund 35k -> 150,000.
    expect((await pay(oAdd.number, { action: 'refund', mode: 'custom', amount: 35_000, reason: 'Sebagian' })).status).toBe(200)
    expect((await turnoverOf(oAdd.number))!.net).toBe(150_000)
    // Cancel refund -> back to 185,000.
    expect((await pay(oAdd.number, { action: 'cancel_refund' })).status).toBe(200)
    expect((await turnoverOf(oAdd.number))!.net).toBe(185_000)
    // Total Dikurangi Ongkir -> 0.
    expect((await pay(oAdd.number, { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Tanpa ongkir' })).status).toBe(200)
    expect((await turnoverOf(oAdd.number))!.net).toBe(0)
    // Cancel refund, then full refund -> 0.
    expect((await pay(oAdd.number, { action: 'cancel_refund' })).status).toBe(200)
    expect((await pay(oAdd.number, { action: 'refund', mode: 'total', amount: null, reason: 'Full' })).status).toBe(200)
    expect((await turnoverOf(oAdd.number))!.net).toBe(0)

    // 2. Unique code SUBTRACTED: 1 x Jaket (100k) + 10k shipping - unique code -> net 100,000.
    expect((await send('payment', 'PUT', { ...paySettings, uniqueCode: 'subtract' })).status).toBe(200)
    const oSub = await checkout({
      ...BUYER, email: 'guest-sub@example.com', name: 'Guest Sub',
      lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000,
    })
    expect((await pay(oSub.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oSub.number))!.net).toBe(100_000)
    // Total Dikurangi Ongkir with subtracted unique code -> 0 (not leftover unique code!).
    expect((await pay(oSub.number, { action: 'refund', mode: 'minus_shipping', amount: null, reason: 'Tanpa ongkir' })).status).toBe(200)
    expect((await turnoverOf(oSub.number))!.net).toBe(0)
    // Full refund with subtracted unique code -> 0.
    expect((await pay(oSub.number, { action: 'cancel_refund' })).status).toBe(200)
    expect((await pay(oSub.number, { action: 'refund', mode: 'total', amount: null, reason: 'Full' })).status).toBe(200)
    expect((await turnoverOf(oSub.number))!.net).toBe(0)

    // 3. Ubah Total up and down (with uniqueCode off for exact round numbers).
    expect((await send('payment', 'PUT', { ...paySettings, uniqueCode: 'off' })).status).toBe(200)
    const oUp = await checkout({
      ...BUYER, email: 'up@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000,
    })
    expect((await pay(oUp.number, { action: 'total', total: 150_000 })).status).toBe(200)
    expect((await pay(oUp.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oUp.number))!.net).toBe(100_000) // capped at goods

    const oDown = await checkout({
      ...BUYER, email: 'down@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000,
    })
    expect((await pay(oDown.number, { action: 'total', total: 80_000 })).status).toBe(200)
    expect((await pay(oDown.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oDown.number))!.net).toBe(70_000) // 80k - 10k shipping

    // 4. Free gift coupon (GIFT): 1 x Jaket (100k) + free Stiker (0) + 10k shipping -> net 100,000.
    const oGift = await checkout({
      ...BUYER, email: 'gift@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', coupon: 'GIFT', expectedTotal: 110_000,
    })
    expect((await pay(oGift.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oGift.number))!.net).toBe(100_000)

    // 5. Bundle (Paket Jaket: 115k) + 10k shipping -> net 115,000.
    const oBundle = await checkout({
      ...BUYER, email: 'bundle@example.com',
      lines: [
        { code: prod.code, combo: [], qty: 1, bundle: { code: bundle.code, key: 'key001', group: 0 } },
        { code: gift.code, combo: [], qty: 1, bundle: { code: bundle.code, key: 'key001', group: 1 } },
      ],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 125_000,
    })
    expect((await pay(oBundle.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oBundle.number))!.net).toBe(115_000)

    // 6. Reseller price + group_id fixed at paid_at even if customer later changes group.
    const oReseller = await checkout({
      ...BUYER, lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 95_000,
    }, budi.cookie)
    expect((await pay(oReseller.number, { action: 'paid' })).status).toBe(200)
    expect(await turnoverOf(oReseller.number)).toMatchObject({ net: 85_000, group_id: gold })
    // Move Budi from Gold to Silver; old turnover row keeps Gold.
    await inMain((sql) => { sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE code = ?', silver, budi.code) })
    await inMain((sql) => { settleOrder(sql, sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oReseller.number).one().id) })
    expect((await turnoverOf(oReseller.number))!.group_id).toBe(gold)
    // Move Budi back to Gold for PO List test.
    await inMain((sql) => { sql.exec('UPDATE shopkit_customers SET reseller_group_id = ? WHERE code = ?', gold, budi.code) })

    // 7. PO List order: Buku A x2 (80k) + Buku B x1 (20k) + 10k shipping -> net 100,000.
    // Refund Buku B (20k) alone -> net 80,000; refund whole order (remaining 90k) -> 0; cancel whole -> 80,000; cancel item -> 100,000.
    const p = await period()
    await p.fill(budi, [2, 1])
    await p.open()
    const poRes = await p.checkout(budi, [2, 1])
    expect(poRes.status, await poRes.clone().text()).toBe(201)
    const oPo = await poRes.json<OrderCreated>()
    expect((await pay(oPo.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oPo.number))!.net).toBe(100_000)
    expect((await pay(oPo.number, { action: 'refund_item', position: 1, amount: 20_000, reason: 'Buku B habis' })).status).toBe(200)
    expect((await turnoverOf(oPo.number))!.net).toBe(80_000)
    expect((await pay(oPo.number, { action: 'refund', mode: 'total', amount: null, reason: 'Batal semua' })).status).toBe(200)
    expect((await turnoverOf(oPo.number))!.net).toBe(0)
    expect((await pay(oPo.number, { action: 'cancel_refund' })).status).toBe(200)
    expect((await turnoverOf(oPo.number))!.net).toBe(80_000)
    expect((await pay(oPo.number, { action: 'cancel_refund_item', position: 1 })).status).toBe(200)
    expect((await turnoverOf(oPo.number))!.net).toBe(100_000)

    // 8. Deleted customer: turnover row stays with customer_id = NULL and keeps following order refunds.
    const delCust = await (await send('customers', 'POST', {
      firstName: 'Hapus', lastName: '', email: 'hapus@example.com', phone: '', newsletter: false,
      type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: null,
    })).json<{ code: string }>()
    const oDel = await checkout({
      ...BUYER, email: 'hapus@example.com', name: 'Hapus', lines: [{ code: prod.code, combo: [], qty: 1 }],
      shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000,
    })
    expect((await pay(oDel.number, { action: 'paid' })).status).toBe(200)
    expect((await turnoverOf(oDel.number))!.net).toBe(100_000)
    expect((await send(`customers/${delCust.code}`, 'DELETE')).status).toBe(200)
    expect((await turnoverOf(oDel.number))!.customer_id).toBeNull()
    expect((await pay(oDel.number, { action: 'refund', mode: 'custom', amount: 25_000, reason: 'After delete' })).status).toBe(200)
    expect(await turnoverOf(oDel.number)).toMatchObject({ customer_id: null, net: 75_000 })

    // 9. Cancelled, expired, and rejected orders never get a turnover row.
    const oCancelled = await checkout({ ...BUYER, email: 'c@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000 })
    expect((await call(`/api/shopkit/invoice/${oCancelled.number}/cancel`, { method: 'POST', body: { secret: oCancelled.secret } })).status).toBe(200)
    const oExpired = await checkout({ ...BUYER, email: 'e@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000 })
    expect((await pay(oExpired.number, { action: 'expire' })).status).toBe(200)
    const oRejected = await checkout({ ...BUYER, email: 'r@example.com', lines: [{ code: prod.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000 })
    expect((await pay(oRejected.number, { action: 'reject', reason: 'Ditolak' })).status).toBe(200)
    expect(await turnoverOf(oCancelled.number)).toBeNull()
    expect(await turnoverOf(oExpired.number)).toBeNull()
    expect(await turnoverOf(oRejected.number)).toBeNull()
    void a
    void admin
  })
})

describe('TC-33 arrival table, wait period, and idempotency (hand-written timestamps)', () => {
  const TZ = 'Asia/Jakarta'

  it('computes arrivedDay and readyAt for every status row in Asia/Jakarta', () => {
    const paidDec01 = wib(2026, 12, 1, 10, 0)
    const deliveredDec05 = wib(2026, 12, 5, 14, 0)
    const shippedDec01 = wib(2026, 12, 1, 10, 0)
    const returnRecDec10 = wib(2026, 12, 10, 15, 0)
    const refundedDec03 = wib(2026, 12, 3, 12, 0)
    const base = { paidAt: paidDec01, deliveredAt: null, lastShippedAt: null, returnReceivedAt: null, refundedAt: null }

    // delivered -> 2026-12-05; +7 wait + 1 = 2026-12-13 00:00 WIB (2026-12-12 17:00 UTC).
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'delivered', deliveredAt: deliveredDec05 }, TZ, 14)).toBe('2026-12-05')
    expect(readyAt('2026-12-05', TZ, 7)).toBe(Date.UTC(2026, 11, 12, 17, 0, 0))
    expect(readyAt('2026-12-05', TZ, 0)).toBe(Date.UTC(2026, 11, 5, 17, 0, 0))
    // shipped -> 2026-12-01 + 14 = 2026-12-15; +7 wait + 1 = 2026-12-23 00:00 WIB (2026-12-22 17:00 UTC).
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'shipped', lastShippedAt: shippedDec01 }, TZ, 14)).toBe('2026-12-15')
    expect(readyAt('2026-12-15', TZ, 7)).toBe(Date.UTC(2026, 11, 22, 17, 0, 0))
    // none (digital) -> paid day 2026-12-01; ready 2026-12-09 00:00 WIB.
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'none' }, TZ, 14)).toBe('2026-12-01')
    expect(readyAt('2026-12-01', TZ, 7)).toBe(Date.UTC(2026, 11, 8, 17, 0, 0))
    // return_received -> 2026-12-10; ready 2026-12-18 00:00 WIB.
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'return_received', returnReceivedAt: returnRecDec10 }, TZ, 14)).toBe('2026-12-10')
    expect(readyAt('2026-12-10', TZ, 7)).toBe(Date.UTC(2026, 11, 17, 17, 0, 0))
    // refunded with unshipped/packed/partial -> 2026-12-03.
    for (const s of ['unshipped', 'packed', 'partial'] as const) {
      expect(arrivedDay({ ...base, paymentStatus: 'refunded', shippingStatus: s, refundedAt: refundedDec03 }, TZ, 14)).toBe('2026-12-03')
      expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: s, refundedAt: refundedDec03 }, TZ, 14)).toBeNull()
    }
    // return_sent -> null.
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'return_sent', deliveredAt: deliveredDec05 }, TZ, 14)).toBeNull()
    // refund_requested -> null for every shipping status.
    for (const s of ['delivered', 'shipped', 'none', 'return_received'] as const) {
      expect(arrivedDay({ paymentStatus: 'refund_requested', shippingStatus: s, paidAt: paidDec01, deliveredAt: deliveredDec05, lastShippedAt: shippedDec01, returnReceivedAt: returnRecDec10, refundedAt: refundedDec03 }, TZ, 14)).toBeNull()
    }
    // refund_rejected goes on.
    expect(arrivedDay({ ...base, paymentStatus: 'refund_rejected', shippingStatus: 'delivered', deliveredAt: deliveredDec05 }, TZ, 14)).toBe('2026-12-05')
    // Bayar di Tempat paid after delivery: never earlier than paid day.
    expect(arrivedDay({ ...base, paymentStatus: 'paid', shippingStatus: 'delivered', paidAt: wib(2026, 12, 10, 9, 0), deliveredAt: wib(2026, 12, 4, 9, 0) }, TZ, 14)).toBe('2026-12-10')
    expect(readyAt(null, TZ, 7)).toBeNull()
  })

  it('checks exact minute boundaries, COD after delivery, refund hold/reject, cancel shipment, sticky ready, and zero writes on repeat', async () => {
    const shop = await poShop()
    const { send } = shop
    const courier = (await (await send('couriers')).json<{ id: number }[]>())[0]!
    const paySettings = await (await send('payment')).json<PaymentSettingsView>()
    expect((await send('payment', 'PUT', { ...paySettings, cod: true, uniqueCode: 'off' })).status).toBe(200)
    const phys = await (await send('products', 'POST', productInput(50, {
      name: 'Baju', priceRules: [{ opts: [], minQty: 1, price: 60_000, compareAt: null, cost: null }],
    }))).json<Product>()
    const ebook = await (await send('products', 'POST', productInput(0, {
      name: 'Ebook', digital: true, digitalFiles: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/e' }], trackStock: false,
      priceRules: [{ opts: [], minQty: 1, price: 40_000, compareAt: null, cost: null }], weightRules: [{ opts: [], grams: 0 }],
    }))).json<Product>()

    const checkout = async (body: object) => {
      const r = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.90', body })
      expect(r.status, await r.clone().text()).toBe(201)
      return r.json<OrderCreated>()
    }
    const pay = (o: OrderCreated, body: object) => send(`orders/${o.number}/payment`, 'POST', body)
    const ship = (o: OrderCreated, body: object) => send(`orders/${o.number}/shipping`, 'POST', body)
    const settleAt = (o: OrderCreated, now: number) => inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', o.number).one().id
      const wrote = settleOrder(sql, id, now)
      const row = sql.exec<TurnoverRow>('SELECT * FROM shopkit_turnover WHERE order_id = ?', id).one()
      return { wrote, row }
    })

    // 1. Delivered: 2026-12-05 14:00 WIB -> ready at 2026-12-13 00:00 WIB (2026-12-12 17:00 UTC).
    const oDeliv = await checkout({ ...BUYER, email: 'd@example.com', lines: [{ code: phys.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 })
    expect((await pay(oDeliv, { action: 'paid' })).status).toBe(200)
    expect((await ship(oDeliv, { action: 'ship', courier: 'JNE', resi: 'D1', items: null })).status).toBe(200)
    expect((await ship(oDeliv, { action: 'delivered' })).status).toBe(200)
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oDeliv.number).one().id
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', wib(2026, 12, 1, 10, 0), id)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, wib(2026, 12, 5, 14, 0), id)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
      settleOrder(sql, id, wib(2026, 12, 5, 14, 0))
    })
    const delivReady = Date.UTC(2026, 11, 12, 17, 0, 0)
    expect((await settleAt(oDeliv, delivReady - 60_000)).row).toMatchObject({ ready_at: delivReady, ready: 0 })
    // Second settle at same time writes nothing.
    expect((await settleAt(oDeliv, delivReady - 60_000)).wrote).toBe(false)
    // Refund request BEFORE ready_at holds it.
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oDeliv.number).one().id
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested' WHERE id = ?`, id)
      settleOrder(sql, id, delivReady - 60_000)
    })
    expect(await turnoverOf(oDeliv.number)).toMatchObject({ ready_at: null, ready: 0 })
    // Refund rejected lets go with original deliveredAt!
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oDeliv.number).one().id
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_rejected' WHERE id = ?`, id)
      settleOrder(sql, id, delivReady - 60_000)
    })
    expect(await turnoverOf(oDeliv.number)).toMatchObject({ ready_at: delivReady, ready: 0 })
    // Exactly at ready_at -> ready = 1!
    expect((await settleAt(oDeliv, delivReady)).row).toMatchObject({ ready_at: delivReady, ready: 1 })
    // What became ready stays ready: refund_requested, return, and cancel_shipment do NOT clear it.
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oDeliv.number).one().id
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested', shipping_status = 'return_sent' WHERE id = ?`, id)
      settleOrder(sql, id, delivReady + 60_000)
    })
    expect(await turnoverOf(oDeliv.number)).toMatchObject({ ready_at: delivReady, ready: 1 })
    // Repeat write check (must be false).
    expect((await settleAt(oDeliv, delivReady + 60_000)).wrote).toBe(false)

    // 2. Late alarm: stored ready_at <= now locks in ready = 1 even if a refund request comes in before the alarm ran.
    const oLateAlarm = await checkout({ ...BUYER, email: 'la@example.com', lines: [{ code: ebook.code, combo: [], qty: 1 }], shipping: 'digital', payment: 'transfer', expectedTotal: 40_000 })
    expect((await pay(oLateAlarm, { action: 'paid' })).status).toBe(200)
    const lateReady = Date.UTC(2026, 11, 8, 17, 0, 0) // paid 2026-12-01 + 7 + 1 = 2026-12-09 00:00 WIB
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oLateAlarm.number).one().id
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', wib(2026, 12, 1, 10, 0), id)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
      settleOrder(sql, id, wib(2026, 12, 1, 10, 0))
    })
    expect(await turnoverOf(oLateAlarm.number)).toMatchObject({ ready_at: lateReady, ready: 0 })
    // Refund requested AFTER lateReady passed (while stored ready is still 0).
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oLateAlarm.number).one().id
      sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested' WHERE id = ?`, id)
      settleOrder(sql, id, lateReady + 1_000)
    })
    expect(await turnoverOf(oLateAlarm.number)).toMatchObject({ ready_at: lateReady, ready: 1 })

    // 3. Shipped -> cancelled shipment clears ready_at, reshipping starts again.
    const oShip = await checkout({ ...BUYER, email: 's@example.com', lines: [{ code: phys.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 })
    expect((await pay(oShip, { action: 'paid' })).status).toBe(200)
    expect(await turnoverOf(oShip.number)).toMatchObject({ ready_at: null, ready: 0 })
    expect((await ship(oShip, { action: 'ship', courier: 'JNE', resi: 'S1', items: null })).status).toBe(200)
    expect((await turnoverOf(oShip.number))!.ready_at).not.toBeNull()
    expect((await ship(oShip, { action: 'cancel_shipment' })).status).toBe(200)
    expect(await turnoverOf(oShip.number)).toMatchObject({ ready_at: null, ready: 0 })
    expect((await ship(oShip, { action: 'ship', courier: 'JNE', resi: 'S2', items: null })).status).toBe(200)
    const shipReady = Date.UTC(2026, 11, 22, 17, 0, 0) // shipped 2026-12-01 + 14 + 7 + 1 = 2026-12-23 00:00 WIB
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oShip.number).one().id
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', wib(2026, 12, 1, 9, 0), id)
      sql.exec('UPDATE shopkit_shipments SET created_at = ? WHERE order_id = ?', wib(2026, 12, 1, 10, 0), id)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
      settleOrder(sql, id, wib(2026, 12, 1, 10, 0))
    })
    expect((await settleAt(oShip, shipReady - 60_000)).row).toMatchObject({ ready_at: shipReady, ready: 0 })
    expect((await settleAt(oShip, shipReady)).row).toMatchObject({ ready_at: shipReady, ready: 1 })

    // 4. COD paid after delivery waits until paidDay + waitDays + 1.
    const oCod = await checkout({ ...BUYER, email: 'cod2@example.com', lines: [{ code: phys.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'cod', expectedTotal: 70_000 })
    expect((await ship(oCod, { action: 'ship', courier: 'JNE', resi: 'C1', items: null })).status).toBe(200)
    expect((await ship(oCod, { action: 'delivered' })).status).toBe(200)
    expect(await turnoverOf(oCod.number)).toBeNull() // not paid yet
    expect((await pay(oCod, { action: 'paid' })).status).toBe(200)
    const codReady = Date.UTC(2026, 11, 17, 17, 0, 0) // delivered 12-04, paid 12-10 -> 12-10 + 7 + 1 = 12-18 00:00 WIB
    await inMain((sql) => {
      const id = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', oCod.number).one().id
      sql.exec('UPDATE shopkit_orders SET paid_at = ? WHERE id = ?', wib(2026, 12, 10, 9, 0), id)
      sql.exec(`UPDATE shopkit_order_events SET at = ? WHERE order_id = ? AND type = 'delivered'`, wib(2026, 12, 4, 9, 0), id)
      sql.exec('DELETE FROM shopkit_turnover WHERE order_id = ?', id)
      settleOrder(sql, id, wib(2026, 12, 10, 9, 0))
    })
    expect(await turnoverOf(oCod.number)).toMatchObject({ paid_day: '2026-12-10', ready_at: codReady, ready: 0 })

    // 5. Return received -> ready_at from received_at.
    const oRet = await checkout({ ...BUYER, email: 'ret@example.com', lines: [{ code: phys.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 })
    expect((await pay(oRet, { action: 'paid' })).status).toBe(200)
    expect((await ship(oRet, { action: 'ship', courier: 'JNE', resi: 'R1', items: null })).status).toBe(200)
    expect((await ship(oRet, { action: 'return', courier: 'JNE', resi: 'RR1', note: 'Salah ukuran', items: null })).status).toBe(200)
    expect(await turnoverOf(oRet.number)).toMatchObject({ ready_at: null, ready: 0 })
    expect((await ship(oRet, { action: 'return_received', restock: true })).status).toBe(200)
    expect((await turnoverOf(oRet.number))!.ready_at).not.toBeNull()

    // 6. Refunded while unshipped / packed -> ready_at from refunded event.
    const oRef = await checkout({ ...BUYER, email: 'ref@example.com', lines: [{ code: phys.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 })
    expect((await pay(oRef, { action: 'paid' })).status).toBe(200)
    expect((await ship(oRef, { action: 'pack' })).status).toBe(200)
    expect(await turnoverOf(oRef.number)).toMatchObject({ ready_at: null, ready: 0 })
    expect((await pay(oRef, { action: 'refund', mode: 'custom', amount: 20_000, reason: 'Potong' })).status).toBe(200)
    expect((await turnoverOf(oRef.number))!.ready_at).not.toBeNull()

    // 7. Recount pagination and fromDay filter.
    const delivId = await orderIdOf(oDeliv.number)
    const lateAlarmId = await orderIdOf(oLateAlarm.number)
    const paged = await inMain((sql) => {
      const first = recount(sql, { afterId: 0, limit: 2 })
      const second = recount(sql, { afterId: first.lastId!, limit: 10 })
      const onlyDec10 = recount(sql, { fromDay: '2026-12-10', limit: 10 })
      return { first, second, onlyDec10 }
    })
    expect(paged.first).toEqual({ lastId: lateAlarmId, count: 2, done: false })
    expect(paged.first.lastId).toBeGreaterThan(delivId)
    expect(paged.second.done).toBe(true)
    expect(paged.onlyDec10.count).toBeGreaterThanOrEqual(1)
  })
})

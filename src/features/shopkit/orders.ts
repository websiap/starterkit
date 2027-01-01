// Checkout and the buyer's view of an order. Runs only inside the Durable Object. `createOrder` checks stock,
// prices, the rate, and the kode unik and writes the order in one synchronous transaction: two buyers racing for
// the last unit cannot both get it.
import { bundleRule } from './bundles'
import { isAddress } from '@/features/mail/contract'
import { clearAbandoned } from './abandoned'
import { deliverDigital, downloadPath, orderDigital } from './digital'
import { forSale, orderPreorder } from './preorder'
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting } from '@/features/settings/server'
import { priceCart, type CartInputLine, type PricedCart, type PricedLine } from './cart-pricing'
import type { FieldErrors, Product } from './contract'
import { deliverySetup, quoteShipping, withTracking } from './couriers'
import { customerIdOf, resellerGroupOf } from './customer-auth'
import { priceDiscounts, type Buyer } from './discount-admin'
import type { FreeProduct } from './discounts'
import { checkoutCustomer } from './customers'
import { balanceAllowPartial, balanceEnabled, effectiveBalanceOf, holdOrderBalance, returnOrderBalance } from './balance'
import { recordOrderAffiliate, resolveOrderAffiliate } from './affiliates'
import { dayIn } from './report'
import { customerSessionOf } from './rewards'
import { queueOrderMail, sendsEmail, type Notify } from './notifications'
import { nextInvoiceNumber } from './general'
import { orderReviews } from './reviews'
import { isPaidActive, REFUND_REASON_MAX, type CheckoutChoice, type CheckoutInput, type CheckoutPreview, type OrderCreated, type PaymentReport, type PaymentReportView, type PaymentStatus, type StoreInvoice } from './order'
import { onlineReady } from './duitku'
import { applyUniqueCode, dueOf, effectivePaymentMethod, ONLINE_MIN, pickUniqueCode, type PaymentMethod, type UniqueCodeMode } from './payment'
import { rupiah } from './format'
import { countMode } from './marketing'
import { listBankAccounts } from './payments'
import { poCheckout } from './po-list'
import { matches, priceFor } from './pricing'
import { getProduct, preorderOf, refreshStockTotal, writeHistory } from './products'
import { settleOrder } from './settle'
import type { ShippingOption } from './shipping'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** Orders per visitor (IP) in the attempts window (15 minutes). */
export const CHECKOUT_LIMIT = 10
/** From a PO List, per partner: one order per address, and never more than their commitment. */
const PO_CHECKOUT_LIMIT = 40
/** Statuses whose kode unik is still waiting to be matched with a transfer. */
const HOLDS_CODE: PaymentStatus[] = ['unpaid', 'confirmable', 'awaiting_shipping_cost']

export function productFinder(sql: SqlStorage) {
  const cache = new Map<string, Product | null>()
  const sale = forSale(sql)
  return (code: string) => { if (!cache.has(code)) cache.set(code, sale(getProduct(sql, code))); return cache.get(code)! }
}

const isDistrict = (sql: SqlStorage, code: string) => sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ? AND level = 3', code).toArray().length > 0

function paymentsOffered(sql: SqlStorage): CheckoutPreview['payments'] {
  return {
    transfer: getSetting(sql, 'shopkit.bankTransfer') && listBankAccounts(sql).length > 0,
    online: onlineReady(sql),
    cod: getSetting(sql, 'shopkit.cod'),
    codNote: getSetting(sql, 'shopkit.codNote'),
    uniqueCode: getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode,
  }
}

const NO_CHOICE: CheckoutChoice = { shipping: null, payment: null, coupon: '', email: '' }
/** The only "shipping" of an all-digital order: nothing is sent, the buyer downloads after paying. */
export const DIGITAL_OPTION: ShippingOption = {
  courierId: null, name: 'Produk Digital', note: 'Tanpa pengiriman: file dan link tampil di halaman invoice setelah dibayar.',
  image: null, cost: 0, estimate: '', pickup: false,
}
const optionFor = (options: ShippingOption[], key: string | null) =>
  key === 'digital' ? options.find((o) => o === DIGITAL_OPTION) : key === 'pickup' ? options.find((o) => o.pickup) : key?.startsWith('courier:') ? options.find((o) => o.courierId === Number(key.slice('courier:'.length))) : undefined

/** The buyer facts discounts look at: who is signed in, their reseller group, and the email typed. */
function discountBuyer(sql: SqlStorage, customerHash: string | null, email: string): Buyer {
  const customerId = customerIdOf(sql, customerHash)
  return { customerId, groupId: resellerGroupOf(sql, customerHash), email: email.trim().toLowerCase() }
}

/** Free products a discount gives, priced 0 after the cart's own lines take their stock. Sold-out gifts are left out. */
function giftLines(find: (code: string) => Product | null, lines: CartInputLine[], free: FreeProduct[], group: number | null): PricedLine[] {
  if (!free.length) return []
  const all = priceCart(find, [...lines, ...free.map((f) => ({ code: f.code, combo: f.combo, qty: f.qty }))], group)
  return all.lines.slice(lines.length).filter((l) => l.problem !== 'gone' && l.problem !== 'sold_out')
    .map((l) => ({ ...l, compareAt: l.price, price: 0, subtotal: 0, problem: null, message: null }))
}

export function checkoutPreview(sql: SqlStorage, lines: CartInputLine[], district: string | null, customerHash: string | null = null, choice: CheckoutChoice = NO_CHOICE): CheckoutPreview | { error: string } {
  const po = choice.po === undefined ? null : poCheckout(sql, customerHash, choice.po)
  if (po && 'status' in po) return { error: po.error }
  const find = po?.find ?? productFinder(sql)
  const group = resellerGroupOf(sql, customerHash)
  const cart = priceCart(find, lines, group, (code) => bundleRule(sql, code), po?.tierQty)
  const options = cart.digitalOnly ? [DIGITAL_OPTION] : district && isDistrict(sql, district) ? quoteShipping(sql, district, cart.grams) : []
  const option = optionFor(options, choice.shipping)
  const discountPayment: PaymentMethod | null = choice.payment === 'balance' ? null : choice.payment
  const { result, choices } = priceDiscounts(sql, cart, option ? option.cost : null, discountPayment, discountBuyer(sql, customerHash, choice.email), choice.coupon, Date.now(), { po: !!po })
  const payments = paymentsOffered(sql)
  let balance: CheckoutPreview['balance'] = null
  if (balanceEnabled(sql)) {
    const session = customerSessionOf(sql, customerHash)
    if (session && !session.isStaff) {
      const today = dayIn(Date.now(), getSetting(sql, 'shopkit.timezone'))
      const available = effectiveBalanceOf(sql, session.customerId, today)
      const allowPartial = balanceAllowPartial(sql)
      if (available > 0 || choice.useBalance || choice.payment === 'balance') {
        const cost = option ? option.cost : null
        const baseTotal = cost === null ? null : cart.subtotal - (result.products + result.shipping) + cost
        const canUseFull = baseTotal !== null && baseTotal > 0 && available >= baseTotal
        let applied = 0
        let due = baseTotal
        let error: string | null = null
        if (cost === null) {
          if (choice.useBalance || choice.payment === 'balance') error = 'Saldo belum bisa dipakai kalau ongkir dihitung staf.'
        } else if (choice.payment === 'balance') {
          if (canUseFull) { applied = baseTotal!; due = 0 }
          else error = 'Saldo tidak cukup untuk membayar seluruh pesanan.'
        } else if (choice.useBalance) {
          if (!allowPartial) error = 'Pembayaran sebagian dengan saldo sedang tidak diizinkan.'
          else if (canUseFull) error = 'Saldomu cukup untuk membayar seluruh pesanan. Pilih metode Saldo.'
          else if (available > 0 && baseTotal! > 0) {
            applied = Math.min(available, Math.max(0, baseTotal! - 1))
            due = baseTotal! - applied
            if (choice.payment === 'online' && due < ONLINE_MIN) {
              error = `Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}. Pilih metode lain, atau jangan pakai saldo.`
            }
          }
        }
        balance = { available, allowPartial, canUseFull, applied, due, error }
      }
    }
  }
  // Bayar di Tempat needs a courier at the door: not for an order with nothing to deliver. A pre-order is paid up front.
  const setup = cart.digitalOnly ? null : deliverySetup(sql)
  const delivers = !setup || (setup.regions && setup.courier)
  const emailed = sendsEmail(sql, 'order_invoice', ...(cart.digitalOnly ? ['order_digital' as const] : []))
  return { cart, delivers, emailed, options, payments: { ...payments, cod: payments.cod && !cart.digitalOnly && !cart.preorder && !po }, balance, discounts: result, gifts: po ? giftLines(productFinder(sql), [], result.free, group) : giftLines(find, lines, result.free, group), coupons: choices }
}

export type CheckoutResult =
  | { created: OrderCreated }
  | FieldErrors
  | { conflict: { error: string; cart: PricedCart; options?: ShippingOption[] } }
  | { limited: string }

export const randomSecret = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')

export function createOrder(storage: Storage, input: CheckoutInput, clientKey: string, customerHash: string | null = null, notify: Notify | null = null, now = Date.now()): CheckoutResult {
  const { sql } = storage
  return storage.transactionSync((): CheckoutResult => {
    // Idempotency first: a retried checkout never takes balance, stock, or coupon twice.
    if (input.checkoutKey) {
      const existing = sql.exec<{ number: string; secret: string }>(
        'SELECT number, secret FROM shopkit_orders WHERE checkout_key = ?',
        input.checkoutKey,
      ).toArray()[0]
      if (existing) {
        return { created: { number: existing.number, secret: existing.secret, url: `/invoice/${encodeURIComponent(existing.number)}?s=${existing.secret}` } }
      }
    }
    const po = input.po === undefined ? null : poCheckout(sql, customerHash, input.po, now)
    const group = resellerGroupOf(sql, customerHash)
    if (po && 'status' in po) return { conflict: { error: po.error, cart: priceCart(() => null, [], group) } }
    const find = po?.find ?? productFinder(sql)
    const cart = priceCart(find, input.lines, group, (code) => bundleRule(sql, code), po?.tierQty)
    const taken = po?.error(input.lines)
    if (taken) return { conflict: { error: taken, cart } }
    const errors: Record<string, string> = {}
    const signedIn = customerIdOf(sql, customerHash)
    if (input.email && !isAddress(input.email)) {
      const storedEmail = signedIn === null ? null : sql.exec<{ email: string }>('SELECT email FROM shopkit_customers WHERE id = ?', signedIn).toArray()[0]?.email ?? null
      if (storedEmail !== input.email) errors.email = 'Isi email yang benar.'
    }
    const digitalOnly = cart.digitalOnly
    const district = digitalOnly || isDistrict(sql, input.district)
    if (!district) errors.district = 'Pilih kecamatan dari daftar.'
    else if (input.postalCode && !sql.exec('SELECT 1 FROM shopkit_postal_codes WHERE district = ? AND code = ?', input.district, input.postalCode).toArray().length) {
      errors.postalCode = 'Pilih kode pos dari daftar.'
    }
    const wantsFullBalance = input.payment === 'balance'
    const chosenMethod: PaymentMethod | null = input.payment === 'balance' ? null : input.payment
    const wantsBalance = wantsFullBalance || input.useBalance === true
    const payments = paymentsOffered(sql)
    if (chosenMethod !== null && (!payments[chosenMethod] || (chosenMethod === 'cod' && (digitalOnly || cart.preorder || po)))) {
      errors.payment = 'Pilih metode pembayaran yang tersedia.'
    }
    const options = digitalOnly ? [DIGITAL_OPTION] : district ? quoteShipping(sql, input.district, cart.grams) : []
    const option = optionFor(options, input.shipping)
    if (district && !option) errors.shipping = digitalOnly || input.shipping === 'digital' ? 'Keranjang berubah. Muat ulang halaman checkout.' : 'Pilih metode pengiriman yang tersedia untuk alamat ini.'
    const discountPayment: PaymentMethod | null = chosenMethod
    const pricing = option ? priceDiscounts(sql, cart, option.cost, discountPayment, discountBuyer(sql, customerHash, input.email), input.coupon, now, { po: !!po })
      : { result: null, couponAffiliate: undefined }
    const discounts = pricing.result
    if (discounts?.coupon?.error) errors.coupon = discounts.coupon.error
    if (Object.keys(errors).length) return { errors }

    if (cart.lines.length === 0 || cart.lines.some((line) => line.problem)) {
      return { conflict: { error: 'Ada produk yang stoknya habis atau berubah. Periksa keranjangmu.', cart } }
    }
    const discount = discounts!.products + discounts!.shipping
    const baseTotal = cart.subtotal - discount + (option!.cost ?? 0)
    if (baseTotal !== input.expectedTotal) {
      return { conflict: { error: 'Harga atau ongkos kirim berubah. Periksa lagi sebelum membuat pesanan.', cart, options } }
    }

    // Balance validation (strictly before rate limit, invoice number, stock, or order writes).
    let balanceUsed = 0
    let balanceFull = false
    let balanceCustomerId: number | null = null
    if (wantsBalance) {
      if (!balanceEnabled(sql)) {
        return { conflict: { error: 'Saldo Pelanggan sedang dimatikan.', cart, options } }
      }
      const session = customerSessionOf(sql, customerHash, now)
      if (!session) {
        return { conflict: { error: 'Masuk ke akunmu untuk memakai saldo.', cart, options } }
      }
      if (session.isStaff) {
        return { conflict: { error: 'Saldo tidak bisa dipakai lewat Login Sebagai Pelanggan.', cart, options } }
      }
      if (option!.cost === null) {
        return { errors: { payment: 'Saldo belum bisa dipakai kalau ongkir dihitung staf.' } }
      }
      const today = dayIn(now, getSetting(sql, 'shopkit.timezone'))
      const available = effectiveBalanceOf(sql, session.customerId, today)
      if (input.seenBalance === undefined || available !== input.seenBalance) {
        return { conflict: { error: 'Saldomu baru saja berubah. Muat ulang halaman checkout.', cart, options } }
      }
      balanceCustomerId = session.customerId
      if (wantsFullBalance) {
        if (baseTotal <= 0 || available < baseTotal) {
          return { conflict: { error: 'Saldo tidak cukup untuk membayar seluruh pesanan.', cart, options } }
        }
        balanceUsed = baseTotal
        balanceFull = true
      } else {
        if (!balanceAllowPartial(sql)) {
          return { errors: { payment: 'Pembayaran sebagian dengan saldo sedang tidak diizinkan.' } }
        }
        if (available <= 0) {
          return { conflict: { error: 'Saldomu baru saja berubah. Muat ulang halaman checkout.', cart, options } }
        }
        if (available >= baseTotal) {
          return { errors: { payment: 'Saldomu cukup untuk membayar seluruh pesanan. Pilih metode Saldo.' } }
        }
        balanceUsed = available
      }
    }

    const remainder = baseTotal - balanceUsed
    if (!balanceFull && input.payment === 'online' && option!.cost !== null && remainder < ONLINE_MIN) {
      const msg = balanceUsed > 0
        ? `Sisa yang dibayar online minimal ${rupiah(ONLINE_MIN)}. Pilih metode lain, atau jangan pakai saldo.`
        : `Pembayaran Online minimal ${rupiah(ONLINE_MIN)}. Pilih metode lain.`
      return { errors: { payment: msg } }
    }
    const limited = reserveAttemptKeys(sql, [po ? [`shopkit-po-checkout:${po.customerId}`, PO_CHECKOUT_LIMIT] : [`shopkit-checkout:${clientKey}`, CHECKOUT_LIMIT]])
    if (limited) return { limited: 'Terlalu banyak pesanan dari perangkat ini. Coba lagi nanti.' }

    const number = nextInvoiceNumber(sql, now)
    const secret = randomSecret()
    const cost = option!.cost
    const storedMethod: PaymentMethod = chosenMethod ?? 'transfer'
    const status: PaymentStatus = balanceFull ? 'paid' : storedMethod === 'cod' ? 'cod' : cost === null ? 'awaiting_shipping_cost' : 'unpaid'
    const mode = getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode
    const code = !balanceFull && storedMethod === 'transfer' ? takeUniqueCode(sql) : null
    const applied = balanceFull ? { uniqueCode: 0, total: 0 } : applyUniqueCode(remainder, code, mode)
    const orderTotal = cost === null ? null : balanceFull ? baseTotal : baseTotal + applied.uniqueCode
    // A gift comes from the shop's shelves, also when the goods come from a PO List.
    const shop = po ? productFinder(sql) : find
    const gifts = giftLines(shop, po ? [] : input.lines, discounts!.free, group)
    const expireAfter = getSetting(sql, 'shopkit.expireAfter')
    const expiresAt = !balanceFull && status !== 'cod' && expireAfter !== 'never' ? now + Number(expireAfter) * 60_000 : null
    const reduce = balanceFull ? getSetting(sql, 'shopkit.reduceStockOn') !== 'shipment' : getSetting(sql, 'shopkit.reduceStockOn') === 'checkout'
    const region = digitalOnly ? '' : sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ?', input.district).one().label

    const orderId = sql.exec<{ id: number }>(`INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
      dropship_name, dropship_phone, note, newsletter, courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method,
      unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, expires_at, paid_at, checkout_key, created_at, updated_at, tracked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL) RETURNING id`, // tracked_at: may still count as a purchase (tracking.ts)
    number, secret, input.email, input.name, input.phone, digitalOnly ? '' : input.district, region, digitalOnly ? '' : input.address, digitalOnly ? '' : input.postalCode,
    digitalOnly ? null : input.dropshipper?.name ?? null, digitalOnly ? null : input.dropshipper?.phone ?? null, input.note, +input.newsletter, option!.courierId, +option!.pickup,
    option!.name, option!.estimate, cost, cart.grams + gifts.reduce((sum, g) => sum + g.grams, 0), storedMethod, applied.uniqueCode, cart.subtotal, discount,
    orderTotal,
    status, digitalOnly ? 'none' : 'unshipped', reduce ? 'reduced' : 'not_reduced', expiresAt, balanceFull ? now : null, input.checkoutKey ?? null, now, now).one().id

    discounts!.applied.forEach((d, position) => sql.exec(`INSERT INTO shopkit_order_discounts (order_id, position, discount_id, name, code, type, amount, shipping)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, orderId, position, d.id, d.name, d.code, d.type, d.amount, d.shipping ? 1 : 0))
    if (!po) {
      const affAttr = resolveOrderAffiliate(sql, {
        couponAffiliate: pricing.couponAffiliate ?? null,
        clicks: input.affiliateClicks,
        signedInCustomerId: signedIn,
        groupId: group,
        buyerEmail: input.email,
        buyerPhone: input.phone,
        now,
      })
      if (affAttr) recordOrderAffiliate(sql, orderId, affAttr, now)
    }
    ;[...cart.lines, ...gifts].forEach((line, position) => {
      const entry = po && position < cart.lines.length ? po.entryOf(line) : null
      const product = (entry === null ? shop : find)(line.code)!
      const ruleIndex = product.stockRules.findIndex((rule) => matches(rule.opts, line.combo))
      const rule = ruleIndex < 0 ? null : product.stockRules[ruleIndex]!
      const price = priceFor(product.priceRules, line.combo, line.qty) // the cost stays the normal rule's
      sql.exec(`INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, stock_rule_id, image, price, compare_at, cost, grams, qty, digital,
        bundle_name, bundle_key, preorder_days, preorder_date, po_entry_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, orderId, position, product.id, product.code, product.name, line.variant, JSON.stringify(line.combo),
      rule?.sku ?? '', entry === null ? rule?.id ?? null : null, // without a stock rule no order action moves the shop's stock
      line.image, line.price, line.compareAt, price?.cost ?? null, line.grams, line.qty, +!!product.digital,
      line.bundle?.name ?? null, line.bundle ? `${line.bundle.code}:${line.bundle.key}` : null, line.preorder?.days ?? null, line.preorder?.date ?? null, entry)
    })
    if (reduce) moveOrderStock(sql, orderId, number, -1, balanceFull ? 'paid' : 'checkout')
    if (!po) clearAbandoned(sql, input.abandoned, input.email)
    const customerId = checkoutCustomer(sql, input, option!.pickup || digitalOnly ? null : { district: input.district, address: input.address, postalCode: input.postalCode }, customerIdOf(sql, customerHash))
    if (customerId) sql.exec('UPDATE shopkit_orders SET customer_id = ? WHERE id = ?', customerId, orderId)
    if (balanceUsed > 0 && balanceCustomerId !== null) {
      holdOrderBalance(sql, orderId, number, balanceCustomerId, balanceUsed, balanceFull, now)
    }
    sql.exec("INSERT INTO shopkit_order_events (order_id, type, at) VALUES (?, 'created', ?)", orderId, now)
    if (notify) sql.exec('UPDATE shopkit_orders SET origin = ? WHERE id = ?', notify.origin, orderId)
    if (balanceFull) {
      sql.exec("INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'paid', 'Dibayar penuh dengan saldo', NULL, ?)", orderId, now)
      queueOrderMail(sql, 'order_paid', number, notify)
      queueOrderMail(sql, 'staff_new_order', number, notify)
      const orderRow = sql.exec<OrderRow>('SELECT * FROM shopkit_orders WHERE id = ?', orderId).one()
      deliverDigital(sql, orderRow, notify, null)
    } else {
      queueOrderMail(sql, 'order_invoice', number, notify)
      queueOrderMail(sql, 'staff_new_order', number, notify)
    }
    settleOrder(sql, orderId, now)
    return { created: { number, secret, url: `/invoice/${encodeURIComponent(number)}?s=${secret}` } }
  })
}

type OrderRow = {
  id: number; number: string; secret: string; created_at: number; expires_at: number | null; paid_at: number | null; payment_status: PaymentStatus; shipping_status: StoreInvoice['shippingStatus']
  email: string; name: string; phone: string; address: string; region_label: string; postal_code: string; dropship_name: string | null; dropship_phone: string | null
  note: string; shipping_name: string; shipping_estimate: string; pickup: number; payment_method: StoreInvoice['paymentMethod']
  subtotal: number; discount: number; shipping_cost: number | null; unique_code: number; total: number | null; grams: number
  balance_used: number; balance_state: 'none' | 'held' | 'returned'; balance_full: number
  stock_status: 'reduced' | 'not_reduced'; refund_reason: string | null; refund_amount: number | null; refund_balance: number; refund_money: number; tracked_at: number | null
}

/** The invoice page's order, for whoever holds its secret link. Null when the number or secret is wrong. */
function invoiceDigital(sql: SqlStorage, row: OrderRow): StoreInvoice['digital'] {
  if (!isPaidActive(row.payment_status)) {
    return sql.exec('SELECT 1 FROM shopkit_order_items WHERE order_id = ? AND digital = 1 LIMIT 1', row.id).toArray().length ? { ready: false, emailed: sendsEmail(sql, 'order_digital'), products: [] } : null
  }
  const products = orderDigital(sql, row.id)
  return products.length ? { ready: true, emailed: sendsEmail(sql, 'order_digital'), products: products.map((p) => ({ name: p.name, note: p.note, files: p.files.map((f) => (f.kind === 'file'
    ? { kind: f.kind, name: f.name, url: downloadPath(row.number, row.secret, f.key), size: f.size }
    : { kind: f.kind, name: f.name, url: f.url, size: null })) })) } : null
}

export function storeInvoice(sql: SqlStorage, number: string, secret: string): StoreInvoice | null {
  const row = sql.exec<OrderRow>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row || !secret || row.secret !== secret) return null
  const items = sql.exec<{ name: string; variant: string; bundle_name: string | null; image: string | null; product_id: number | null; qty: number; price: number; preorder_days: number | null; preorder_date: string | null; refund_amount: number | null }>(
    'SELECT name, variant, bundle_name, image, product_id, qty, price, preorder_days, preorder_date, refund_amount FROM shopkit_order_items WHERE order_id = ? ORDER BY position', row.id).toArray()
  const slugs = new Map(sql.exec<{ id: number; slug: string }>(`SELECT id, slug FROM shopkit_products WHERE visibility != 'hidden'
    AND id IN (SELECT product_id FROM shopkit_order_items WHERE order_id = ?)`, row.id).toArray().map((r) => [r.id, r.slug]))
  const transfer = !row.balance_full && row.payment_method === 'transfer'
  return {
    number: row.number, createdAt: row.created_at, expiresAt: row.expires_at, emailed: sendsEmail(sql, 'order_invoice'), paymentStatus: row.payment_status, shippingStatus: row.shipping_status,
    email: row.email, name: row.name, phone: row.phone, address: row.address, regionLabel: row.region_label, postalCode: row.postal_code,
    dropshipper: row.dropship_name ? { name: row.dropship_name, phone: row.dropship_phone ?? '' } : null, note: row.note,
    shippingName: row.shipping_name, shippingEstimate: row.shipping_estimate, pickup: !!row.pickup, paymentMethod: effectivePaymentMethod(row.payment_method as PaymentMethod, row.balance_full),
    balanceUsed: row.balance_used, balanceState: row.balance_state, balanceFull: !!row.balance_full, amountDue: dueOf(row.total, row.balance_used),
    items: items.map((i) => ({ name: i.name, variant: i.variant, bundle: i.bundle_name, image: i.image, slug: i.product_id === null ? null : slugs.get(i.product_id) ?? null, qty: i.qty, price: i.price, subtotal: i.price * i.qty, preorder: preorderOf(i), refund: i.refund_amount })),
    preorder: orderPreorder(sql, row.id, row.paid_at),
    subtotal: row.subtotal, discount: row.discount, discounts: sql.exec<{ name: string; code: string; amount: number; shipping: number }>('SELECT name, code, amount, shipping FROM shopkit_order_discounts WHERE order_id = ? ORDER BY position', row.id).toArray().map((d) => ({ ...d, shipping: !!d.shipping })),
    shippingCost: row.shipping_cost, uniqueCode: row.unique_code, total: row.total, grams: row.grams,
    accounts: transfer ? listBankAccounts(sql).map(({ id, bank, name, number }) => ({ id: id!, bank, name, number })) : [],
    instructions: transfer ? getSetting(sql, 'shopkit.transferInstructions') : '',
    codNote: transfer || row.balance_full ? '' : getSetting(sql, 'shopkit.codNote'),
    payment: sql.exec<PaymentReportView>(`SELECT transfer_date AS transferDate, to_bank AS toBank, to_name AS toName, to_number AS toNumber, from_bank AS fromBank,
      from_name AS fromName, amount, proof, status FROM shopkit_order_payments WHERE order_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`, row.id).toArray()[0] ?? null,
    refundReason: row.refund_reason,
    refunded: row.payment_status === 'refunded' ? row.refund_amount : null,
    refundedBalance: row.payment_status === 'refunded' ? row.refund_balance : 0,
    refundedMoney: row.payment_status === 'refunded' ? (row.refund_balance > 0 || row.refund_money > 0 ? row.refund_money : (row.refund_amount ?? 0)) : 0,
    shipments: withTracking(sql, sql.exec<{ courier: string; resi: string; at: number }>('SELECT courier, resi, created_at AS at FROM shopkit_shipments WHERE order_id = ? ORDER BY created_at, id', row.id).toArray()),
    can: { pay: !row.balance_full && row.payment_method === 'online' && row.payment_status === 'unpaid' && onlineReady(sql), report: transfer && row.payment_status === 'unpaid', cancel: cancellable(row), refund: row.payment_status === 'paid' },
    digital: invoiceDigital(sql, row),
    reviews: orderReviews(sql, row),
    count: countMode(sql, row),
  }
}

const cancellable = (row: Pick<OrderRow, 'payment_status' | 'shipping_status'>) =>
  row.payment_status === 'unpaid' || row.payment_status === 'awaiting_shipping_cost' || (row.payment_status === 'cod' && row.shipping_status === 'unshipped')

/**
 * Moves an order's items in or out of stock (`direction` -1 takes, +1 gives back), with a stock history line per
 * item. Items whose stock rule is gone or whose product no longer tracks stock are skipped.
 */
export function moveOrderStock(sql: SqlStorage, orderId: number, number: string, direction: -1 | 1, reason: string, actorId: number | null = null,
  qtyOf: (position: number, qty: number) => number = (_position, qty) => qty) {
  const items = sql.exec<{ position: number; product_id: number; stock_rule_id: number; qty: number; variant: string; name: string }>(`SELECT i.position, i.product_id, i.stock_rule_id, i.qty, i.variant, i.name
    FROM shopkit_order_items i JOIN shopkit_products p ON p.id = i.product_id AND p.track_stock = 1 WHERE i.order_id = ? AND i.stock_rule_id IS NOT NULL ORDER BY i.position`, orderId).toArray()
  for (const item of items) {
    const qty = qtyOf(item.position, item.qty)
    if (qty <= 0) continue
    const row = sql.exec<{ stock: number }>('UPDATE shopkit_stock_rules SET stock = stock + ? WHERE id = ? AND product_id = ? RETURNING stock', direction * qty, item.stock_rule_id, item.product_id).toArray()[0]
    if (!row) continue
    writeHistory(sql, { productId: item.product_id, ruleId: item.stock_rule_id, productName: item.name, rule: item.variant || '*', change: direction * qty, final: row.stock, reason, ref: number, actorId })
  }
  for (const id of new Set(items.map((i) => i.product_id))) refreshStockTotal(sql, id)
}

/** A kode unik no waiting order holds, or null when the store does not use them. */
export function takeUniqueCode(sql: SqlStorage): number | null {
  if (getSetting(sql, 'shopkit.uniqueCode') === 'off') return null
  const taken = new Set(sql.exec<{ code: number }>(`SELECT abs(unique_code) AS code FROM shopkit_orders
    WHERE unique_code != 0 AND payment_status IN (SELECT value FROM json_each(?))`, JSON.stringify(HOLDS_CODE)).toArray().map((r) => r.code))
  return pickUniqueCode(taken, getSetting(sql, 'shopkit.uniqueCodeMax'))
}

/** Answers of the buyer's actions, as HTTP statuses for the routes. */
export type BuyerActionResult = { ok: true } | { status: 404 | 409 | 429; error: string } | FieldErrors

/** Payment reports per visitor in 15 minutes, counted whether or not they succeed (a wrong link is a guess). */
export const REPORT_LIMIT = 8
/** Order lookups (`/konfirmasi`) per visitor in 15 minutes. */
export const LOOKUP_LIMIT = 8
const ACTION_LIMIT = 20
const TOO_MANY = { status: 429 as const, error: 'Terlalu banyak percobaan. Coba lagi nanti.' }
const MISSING = { status: 404 as const, error: 'Pesanan tidak ditemukan.' }

const orderFor = (sql: SqlStorage, number: string, secret: string) => {
  const row = sql.exec<OrderRow>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  return row && secret && row.secret === secret ? row : null
}
const event = (sql: SqlStorage, orderId: number, type: string, detail = '') =>
  sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, at) VALUES (?, ?, ?, ?)', orderId, type, detail, Date.now())

/** Whether a report for this link would be taken: checked before storing its proof image. */
export function canReportPayment(sql: SqlStorage, number: string, secret: string): boolean {
  const row = orderFor(sql, number, secret)
  return !!row && row.payment_method === 'transfer' && row.payment_status === 'unpaid'
}

export function reportPayment(storage: Storage, number: string, secret: string, input: PaymentReport, proof: string | null, clientKey: string, notify: Notify | null = null): BuyerActionResult {
  const { sql } = storage
  return storage.transactionSync((): BuyerActionResult => {
    if (reserveAttemptKeys(sql, [[`shopkit-report:${clientKey}`, REPORT_LIMIT]])) return TOO_MANY
    const row = orderFor(sql, number, secret)
    if (!row) return MISSING
    if (row.payment_method !== 'transfer' || row.payment_status !== 'unpaid') return { status: 409, error: 'Pesanan ini tidak menunggu konfirmasi pembayaran.' }
    const account = listBankAccounts(sql).find((a) => a.id === input.accountId)
    if (!account) return { errors: { accountId: 'Pilih rekening tujuan.' } }
    const now = Date.now()
    sql.exec(`INSERT INTO shopkit_order_payments (order_id, transfer_date, account_id, to_bank, to_name, to_number, from_bank, from_name, amount, proof, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.id, input.transferDate, account.id, account.bank, account.name, account.number, input.fromBank, input.fromName, input.amount, proof, now)
    const reduce = row.stock_status === 'not_reduced' && getSetting(sql, 'shopkit.reduceStockOn') === 'buyer_confirm'
    sql.exec(`UPDATE shopkit_orders SET payment_status = 'confirmable', stock_status = ?, updated_at = ? WHERE id = ?`, reduce ? 'reduced' : row.stock_status, now, row.id)
    if (reduce) moveOrderStock(sql, row.id, row.number, -1, 'reported')
    event(sql, row.id, 'payment_reported', `${rupiah(input.amount)} dari ${input.fromBank} a.n. ${input.fromName}`)
    queueOrderMail(sql, 'staff_payment_report', row.number, notify)
    settleOrder(sql, row.id, now)
    return { ok: true }
  })
}

export function cancelOrder(storage: Storage, number: string, secret: string, clientKey: string): BuyerActionResult {
  const { sql } = storage
  return storage.transactionSync((): BuyerActionResult => {
    if (reserveAttemptKeys(sql, [[`shopkit-action:${clientKey}`, ACTION_LIMIT]])) return TOO_MANY
    const row = orderFor(sql, number, secret)
    if (!row) return MISSING
    if (!cancellable(row)) return { status: 409, error: 'Pesanan ini tidak bisa dibatalkan lagi.' }
    const now = Date.now()
    sql.exec(`UPDATE shopkit_orders SET payment_status = 'cancelled', stock_status = 'not_reduced', updated_at = ? WHERE id = ?`, now, row.id)
    if (row.stock_status === 'reduced') moveOrderStock(sql, row.id, row.number, 1, 'restore')
    event(sql, row.id, 'cancelled', 'Dibatalkan pembeli')
    returnOrderBalance(sql, row.id, 'Dibatalkan pembeli', null, now)
    settleOrder(sql, row.id, now)
    return { ok: true }
  })
}

export function requestRefund(storage: Storage, number: string, secret: string, reason: string, clientKey: string): BuyerActionResult {
  const { sql } = storage
  return storage.transactionSync((): BuyerActionResult => {
    if (reserveAttemptKeys(sql, [[`shopkit-action:${clientKey}`, ACTION_LIMIT]])) return TOO_MANY
    const row = orderFor(sql, number, secret)
    if (!row) return MISSING
    if (row.payment_status !== 'paid') return { status: 409, error: 'Refund hanya bisa diminta untuk pesanan yang sudah dibayar.' }
    const text = reason.trim()
    if (text.length < 5 || text.length > REFUND_REASON_MAX) return { errors: { reason: `Tulis alasan refund (5 sampai ${REFUND_REASON_MAX} karakter).` } }
    const now = Date.now()
    sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested', refund_reason = ?, updated_at = ? WHERE id = ?`, text, now, row.id)
    event(sql, row.id, 'refund_requested', text)
    settleOrder(sql, row.id, now)
    return { ok: true }
  })
}

const phoneKey = (phone: string) => { const digits = phone.replace(/\D/g, ''); return digits.startsWith('62') ? `0${digits.slice(2)}` : digits }

/** `/konfirmasi`: the invoice link for an order number and its email or phone. Every lookup counts. */
export function findOrderLink(storage: Storage, number: string, contact: string, clientKey: string): { url: string } | { status: 404 | 429; error: string } {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (reserveAttemptKeys(sql, [[`shopkit-lookup:${clientKey}`, LOOKUP_LIMIT]])) return TOO_MANY
    const row = sql.exec<OrderRow>('SELECT * FROM shopkit_orders WHERE number = ?', number.trim().replace(/^#/, '')).toArray()[0]
    const value = contact.trim()
    const match = row && (value.includes('@') ? row.email === value.toLowerCase() : phoneKey(value).length >= 9 && phoneKey(value) === phoneKey(row.phone))
    if (!row || !match) return { status: 404 as const, error: 'Pesanan tidak ditemukan. Periksa nomor pesanan dan email atau telepon.' }
    return { url: `/invoice/${encodeURIComponent(row.number)}?s=${row.secret}` }
  })
}

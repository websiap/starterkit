// Checkout and the buyer's view of an order. Runs only inside the Durable Object. `createOrder` checks stock,
// prices, the rate, and the kode unik and writes the order in one synchronous transaction: two buyers racing for
// the last unit cannot both get it.
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting } from '@/features/settings/server'
import { priceCart, type CartInputLine, type PricedCart } from './cart-pricing'
import type { FieldErrors, Product } from './contract'
import { quoteShipping } from './couriers'
import { nextInvoiceNumber } from './general'
import type { CheckoutInput, CheckoutPreview, OrderCreated, PaymentStatus, StoreInvoice } from './order'
import { applyUniqueCode, pickUniqueCode, type UniqueCodeMode } from './payment'
import { listBankAccounts } from './payments'
import { matches, priceFor } from './pricing'
import { getProduct, refreshStockTotal, writeHistory } from './products'
import type { ShippingOption } from './shipping'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** Orders per visitor (IP) in the attempts window (15 minutes). */
export const CHECKOUT_LIMIT = 10
/** Statuses whose kode unik is still waiting to be matched with a transfer. */
const HOLDS_CODE: PaymentStatus[] = ['unpaid', 'confirmable', 'awaiting_shipping_cost']

function productFinder(sql: SqlStorage) {
  const cache = new Map<string, Product | null>()
  return (code: string) => { if (!cache.has(code)) cache.set(code, getProduct(sql, code)); return cache.get(code)! }
}

const isDistrict = (sql: SqlStorage, code: string) => sql.exec('SELECT 1 FROM shopkit_regions WHERE code = ? AND level = 3', code).toArray().length > 0

function paymentsOffered(sql: SqlStorage): CheckoutPreview['payments'] {
  return {
    transfer: getSetting(sql, 'shopkit.bankTransfer') && listBankAccounts(sql).length > 0,
    cod: getSetting(sql, 'shopkit.cod'),
    codNote: getSetting(sql, 'shopkit.codNote'),
    uniqueCode: getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode,
  }
}

export function checkoutPreview(sql: SqlStorage, lines: CartInputLine[], district: string | null): CheckoutPreview {
  const cart = priceCart(productFinder(sql), lines)
  const options = district && isDistrict(sql, district) ? quoteShipping(sql, district, cart.grams) : []
  return { cart, options, payments: paymentsOffered(sql) }
}

export type CheckoutResult =
  | { created: OrderCreated }
  | FieldErrors
  | { conflict: { error: string; cart: PricedCart; options?: ShippingOption[] } }
  | { limited: string }

const randomSecret = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')

export function createOrder(storage: Storage, input: CheckoutInput, clientKey: string, now = Date.now()): CheckoutResult {
  const { sql } = storage
  return storage.transactionSync((): CheckoutResult => {
    const find = productFinder(sql)
    const cart = priceCart(find, input.lines)
    const errors: Record<string, string> = {}
    const district = isDistrict(sql, input.district)
    if (!district) errors.district = 'Pilih kecamatan dari daftar.'
    else if (input.postalCode && !sql.exec('SELECT 1 FROM shopkit_postal_codes WHERE district = ? AND code = ?', input.district, input.postalCode).toArray().length) {
      errors.postalCode = 'Pilih kode pos dari daftar.'
    }
    const payments = paymentsOffered(sql)
    if (input.payment === 'transfer' ? !payments.transfer : !payments.cod) errors.payment = 'Pilih metode pembayaran yang tersedia.'
    const options = district ? quoteShipping(sql, input.district, cart.grams) : []
    const option = input.shipping === 'pickup'
      ? options.find((o) => o.pickup)
      : options.find((o) => o.courierId === Number(input.shipping.slice('courier:'.length)))
    if (district && !option) errors.shipping = 'Pilih metode pengiriman yang tersedia untuk alamat ini.'
    if (Object.keys(errors).length) return { errors }

    if (cart.lines.length === 0 || cart.lines.some((line) => line.problem)) {
      return { conflict: { error: 'Ada produk yang stoknya habis atau berubah. Periksa keranjangmu.', cart } }
    }
    if (cart.subtotal + (option!.cost ?? 0) !== input.expectedTotal) {
      return { conflict: { error: 'Harga atau ongkos kirim berubah. Periksa lagi sebelum membuat pesanan.', cart, options } }
    }
    const limited = reserveAttemptKeys(sql, [[`shopkit-checkout:${clientKey}`, CHECKOUT_LIMIT]])
    if (limited) return { limited: 'Terlalu banyak pesanan dari perangkat ini. Coba lagi nanti.' }

    const number = nextInvoiceNumber(sql, now)
    const secret = randomSecret()
    const cost = option!.cost
    const status: PaymentStatus = input.payment === 'cod' ? 'cod' : cost === null ? 'awaiting_shipping_cost' : 'unpaid'
    const mode = getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode
    let code: number | null = null
    if (input.payment === 'transfer' && mode !== 'off') {
      const taken = new Set(sql.exec<{ code: number }>(`SELECT abs(unique_code) AS code FROM shopkit_orders
        WHERE unique_code != 0 AND payment_status IN (SELECT value FROM json_each(?))`, JSON.stringify(HOLDS_CODE)).toArray().map((r) => r.code))
      code = pickUniqueCode(taken, getSetting(sql, 'shopkit.uniqueCodeMax'))
    }
    const applied = applyUniqueCode(cart.subtotal + (cost ?? 0), code, mode)
    const expireAfter = getSetting(sql, 'shopkit.expireAfter')
    const expiresAt = status !== 'cod' && expireAfter !== 'never' ? now + Number(expireAfter) * 60_000 : null
    const reduce = getSetting(sql, 'shopkit.reduceStockOn') === 'checkout'
    const region = sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ?', input.district).one().label

    const orderId = sql.exec<{ id: number }>(`INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
      dropship_name, dropship_phone, note, newsletter, courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method,
      unique_code, subtotal, total, payment_status, shipping_status, stock_status, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unshipped', ?, ?, ?, ?) RETURNING id`,
    number, secret, input.email, input.name, input.phone, input.district, region, input.address, input.postalCode,
    input.dropshipper?.name ?? null, input.dropshipper?.phone ?? null, input.note, +input.newsletter, option!.courierId, +option!.pickup,
    option!.name, option!.estimate, cost, cart.grams, input.payment, applied.uniqueCode, cart.subtotal, cost === null ? null : applied.total,
    status, reduce ? 'reduced' : 'not_reduced', expiresAt, now, now).one().id

    cart.lines.forEach((line, position) => {
      const product = find(line.code)!
      const ruleIndex = product.stockRules.findIndex((rule) => matches(rule.opts, line.combo))
      const rule = ruleIndex < 0 ? null : product.stockRules[ruleIndex]!
      const price = priceFor(product.priceRules, line.combo, line.qty)
      sql.exec(`INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, stock_rule_id, image, price, compare_at, cost, grams, qty)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, orderId, position, product.id, product.code, product.name, line.variant, JSON.stringify(line.combo),
      rule?.sku ?? '', rule?.id ?? null, line.image, line.price, line.compareAt, price?.cost ?? null, line.grams, line.qty)
      if (reduce && product.trackStock && rule?.id !== undefined) {
        const { stock } = sql.exec<{ stock: number }>('UPDATE shopkit_stock_rules SET stock = stock - ? WHERE id = ? RETURNING stock', line.qty, rule.id).one()
        writeHistory(sql, { productId: product.id, ruleId: rule.id, productName: product.name, rule: line.variant || '*', change: -line.qty, final: stock, reason: 'checkout', ref: number, actorId: null })
      }
    })
    if (reduce) for (const code of new Set(cart.lines.map((l) => l.code))) refreshStockTotal(sql, find(code)!.id)
    sql.exec("INSERT INTO shopkit_order_events (order_id, type, at) VALUES (?, 'created', ?)", orderId, now)
    return { created: { number, secret, url: `/invoice/${encodeURIComponent(number)}?s=${secret}` } }
  })
}

type OrderRow = {
  id: number; number: string; secret: string; created_at: number; expires_at: number | null; payment_status: PaymentStatus; shipping_status: StoreInvoice['shippingStatus']
  email: string; name: string; phone: string; address: string; region_label: string; postal_code: string; dropship_name: string | null; dropship_phone: string | null
  note: string; shipping_name: string; shipping_estimate: string; pickup: number; payment_method: StoreInvoice['paymentMethod']
  subtotal: number; discount: number; shipping_cost: number | null; unique_code: number; total: number | null; grams: number
}

/** The invoice page's order, for whoever holds its secret link. Null when the number or secret is wrong. */
export function storeInvoice(sql: SqlStorage, number: string, secret: string): StoreInvoice | null {
  const row = sql.exec<OrderRow>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row || !secret || row.secret !== secret) return null
  const items = sql.exec<{ name: string; variant: string; image: string | null; product_id: number | null; qty: number; price: number }>(
    'SELECT name, variant, image, product_id, qty, price FROM shopkit_order_items WHERE order_id = ? ORDER BY position', row.id).toArray()
  const slugs = new Map(sql.exec<{ id: number; slug: string }>(`SELECT id, slug FROM shopkit_products WHERE visibility != 'hidden'
    AND id IN (SELECT product_id FROM shopkit_order_items WHERE order_id = ?)`, row.id).toArray().map((r) => [r.id, r.slug]))
  const transfer = row.payment_method === 'transfer'
  return {
    number: row.number, createdAt: row.created_at, expiresAt: row.expires_at, paymentStatus: row.payment_status, shippingStatus: row.shipping_status,
    email: row.email, name: row.name, phone: row.phone, address: row.address, regionLabel: row.region_label, postalCode: row.postal_code,
    dropshipper: row.dropship_name ? { name: row.dropship_name, phone: row.dropship_phone ?? '' } : null, note: row.note,
    shippingName: row.shipping_name, shippingEstimate: row.shipping_estimate, pickup: !!row.pickup, paymentMethod: row.payment_method,
    items: items.map((i) => ({ name: i.name, variant: i.variant, image: i.image, slug: i.product_id === null ? null : slugs.get(i.product_id) ?? null, qty: i.qty, price: i.price, subtotal: i.price * i.qty })),
    subtotal: row.subtotal, discount: row.discount, shippingCost: row.shipping_cost, uniqueCode: row.unique_code, total: row.total, grams: row.grams,
    accounts: transfer ? listBankAccounts(sql).map(({ bank, name, number }) => ({ bank, name, number })) : [],
    instructions: transfer ? getSetting(sql, 'shopkit.transferInstructions') : '',
    codNote: transfer ? '' : getSetting(sql, 'shopkit.codNote'),
  }
}

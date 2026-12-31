// Draft orders in the Durable Object: Buat Draft, the draft list, and Tetapkan Order, which turns a draft into an
// order with the next order number (and deletes the draft).
import { onlineReady } from './duitku'
import { isAddress } from '@/features/mail/contract'
import type { PaymentMethod } from './payment'
import { markDigitalItems } from './digital'
import { markPreorderItems } from './preorder'
import { getSetting } from '@/features/settings/server'
import { checkoutCustomer } from './customers'
import { draftAsOrder, emptyDraft, type DraftDetail, type DraftSaved, type DraftFinalize, type DraftInput, type DraftLine, type DraftRow } from './draft'
import type { FieldErrors } from './contract'
import { localDate } from './invoice'
import { nextInvoiceNumber } from './general'
import { queueOrderMail, type Notify } from './notifications'
import { orderItems, stockShortage } from './order-admin'
import { moveOrderStock, randomSecret, takeUniqueCode } from './orders'
import { settleOrder } from './settle'
import { applyUniqueCode, type UniqueCodeMode } from './payment'
import { memberRules } from './cart-pricing'
import { buyerPrice, comboLabel, weightFor } from './pricing'
import { getProduct } from './products'
import { lineGrams } from './shipping'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { id: number; number: string; data: string; actor: string | null; created_at: number; updated_at: number }

/** Draft numbers `DR<yymmdd><nn>`, counted per day in the store's time zone. */
function nextDraftNumber(sql: SqlStorage, now: number): string {
  const d = localDate(now, getSetting(sql, 'shopkit.timezone'))
  const day = `${String(d.year % 100).padStart(2, '0')}${String(d.month).padStart(2, '0')}${String(d.day).padStart(2, '0')}`
  const { last } = sql.exec<{ last: number }>(`INSERT INTO shopkit_counters (key, last) VALUES (?, 1)
    ON CONFLICT(key) DO UPDATE SET last = last + 1 RETURNING last`, `draft:${day}`).one()
  return `DR${day}${String(last).padStart(2, '0')}`
}

/** The draft's items with the products' current names, prices, and weights; its subtotal, weight, and total. */
/** The reseller group of the draft's customer: its members pay the group's prices, in a draft as at checkout. */
const groupOf = (sql: SqlStorage, customer: string | null) => customer === null ? null
  : sql.exec<{ g: number | null }>('SELECT reseller_group_id AS g FROM shopkit_customers WHERE code = ?', customer).toArray()[0]?.g ?? null

function priced(sql: SqlStorage, input: DraftInput) {
  const group = groupOf(sql, input.customer)
  const lines: DraftLine[] = input.items.map((item) => {
    const product = /^P-[A-Za-z0-9]{5}$/.test(item.code) ? getProduct(sql, item.code) : null
    if (!product) return { ...item, name: item.code, variant: '', unitPrice: null, unitGrams: 0, missing: true }
    const rule = buyerPrice(product.priceRules, memberRules(product, group), item.combo, item.qty)
    return { ...item, name: product.name, variant: comboLabel(product.groups, item.combo), unitPrice: rule?.price ?? null,
      unitGrams: lineGrams(weightFor(product.weightRules, item.combo) ?? 0, product, 1), missing: !rule }
  })
  const subtotal = lines.reduce((sum, l) => sum + (l.price ?? l.unitPrice ?? 0) * l.qty, 0)
  const grams = input.grams ?? lines.reduce((sum, l) => sum + l.unitGrams * l.qty, 0)
  const cost = input.pickup ? 0 : input.shippingCost
  return { lines, subtotal, grams, total: cost === null ? null : subtotal + cost }
}

export function listDrafts(sql: SqlStorage): DraftRow[] {
  return sql.exec<Row>(`SELECT d.*, u.username AS actor FROM shopkit_drafts d LEFT JOIN users u ON u.id = d.actor_id ORDER BY d.updated_at DESC, d.id DESC LIMIT 500`).toArray()
    .map((row) => {
      const input = JSON.parse(row.data) as DraftInput
      return { number: row.number, name: input.name, items: input.items.reduce((sum, i) => sum + i.qty, 0), total: priced(sql, input).total, actor: row.actor, updatedAt: row.updated_at }
    })
}

export function getDraft(sql: SqlStorage, number: string): DraftDetail | null {
  const row = sql.exec<Row>('SELECT d.*, u.username AS actor FROM shopkit_drafts d LEFT JOIN users u ON u.id = d.actor_id WHERE d.number = ?', number).toArray()[0]
  if (!row) return null
  const input = JSON.parse(row.data) as DraftInput
  const customerName = input.customer ? sql.exec<{ name: string }>(`SELECT trim(first_name || ' ' || last_name) AS name FROM shopkit_customers WHERE code = ?`, input.customer).toArray()[0]?.name ?? null : null
  return { number: row.number, input, customerName, ...priced(sql, input), actor: row.actor, createdAt: row.created_at, updatedAt: row.updated_at }
}

/** Buat Draft (number null) or save an existing one. Null for an unknown number. */
export function saveDraft(sql: SqlStorage, actorId: number, input: DraftInput, number: string | null): DraftSaved | FieldErrors | null {
  if (input.customer && !sql.exec('SELECT 1 FROM shopkit_customers WHERE code = ?', input.customer).toArray().length) return { errors: { customer: 'Pelanggan tidak ditemukan.' } }
  const now = Date.now()
  if (number === null) {
    const created = nextDraftNumber(sql, now)
    sql.exec('INSERT INTO shopkit_drafts (number, data, actor_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', created, JSON.stringify(input), actorId, now, now)
    return { number: created, unitPrices: priced(sql, input).lines.map((l) => l.unitPrice) }
  }
  const changed = sql.exec('UPDATE shopkit_drafts SET data = ?, actor_id = ?, updated_at = ? WHERE number = ? RETURNING id', JSON.stringify(input), actorId, now, number).toArray().length
  return changed ? { number, unitPrices: priced(sql, input).lines.map((l) => l.unitPrice) } : null
}

export function deleteDraft(sql: SqlStorage, number: string): { ok: true } | null {
  return sql.exec('DELETE FROM shopkit_drafts WHERE number = ? RETURNING id', number).toArray().length ? { ok: true } : null
}

export type FinalizeResult = { number: string } | FieldErrors | null

/** Tetapkan Order: the draft becomes an order with the next order number; the draft is deleted. */
export function finalizeDraft(storage: Storage, actorId: number, number: string, confirm: DraftFinalize, notify: Notify | null): FinalizeResult {
  const { sql } = storage
  return storage.transactionSync((): FinalizeResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_drafts WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const storedDraft = JSON.parse(row.data) as DraftInput
    const draft: DraftInput = { ...storedDraft, email: confirm.email, phone: confirm.phone }
    const checked = draftAsOrder(draft, { allowLooseEmail: true })
    if ('errors' in checked) return checked
    const input = checked.value
    if (input.email && input.email !== storedDraft.email.trim().toLowerCase() && !isAddress(input.email)) return { errors: { email: 'Isi email yang benar.' } }
    const region = input.pickup ? null : sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ? AND level = 3', input.district).toArray()[0]
    if (!input.pickup && !region) return { errors: { district: 'Pilih kecamatan.' } }
    const customer = draft.customer ? sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', draft.customer).toArray()[0] : undefined
    if (draft.customer && !customer) return { errors: { customer: 'Pelanggan tidak ditemukan.' } }
    if (draft.payment === 'online' && !onlineReady(sql)) return { errors: { payment: 'Pembayaran Online belum aktif. Pilih metode lain.' } }
    const built = orderItems(sql, input.items, [], groupOf(sql, draft.customer))
    if ('errors' in built) return built
    const items = built.items
    if (confirm.reduceStock) {
      const short = stockShortage(sql, items)
      if (short) return { errors: { items: short } }
    }

    const now = Date.now()
    const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0)
    const grams = draft.grams ?? items.reduce((sum, i) => sum + i.grams, 0)
    const cost = input.shippingCost
    const transfer = draft.payment === 'transfer'
    const status = draft.payment === 'cod' ? 'cod' : cost === null ? 'awaiting_shipping_cost' : 'unpaid'
    const applied = transfer && cost !== null
      ? applyUniqueCode(subtotal + cost, takeUniqueCode(sql), getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode)
      : { uniqueCode: 0, total: subtotal + (cost ?? 0) }
    const expireAfter = draft.expireAfter === 'default' ? getSetting(sql, 'shopkit.expireAfter') : draft.expireAfter
    const expiresAt = status === 'cod' || expireAfter === 'never' ? null : now + Number(expireAfter) * 60_000
    const courierId = !input.pickup && draft.courierId !== null && sql.exec('SELECT 1 FROM shopkit_couriers WHERE id = ?', draft.courierId).toArray().length ? draft.courierId : null
    const orderNumber = nextInvoiceNumber(sql, now)

    const orderId = sql.exec<{ id: number }>(`INSERT INTO shopkit_orders (number, secret, email, name, phone, district, region_label, address, postal_code,
      dropship_name, dropship_phone, note, staff_note, newsletter, courier_id, pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method,
      unique_code, subtotal, discount, total, payment_status, shipping_status, stock_status, expires_at, origin, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'unshipped', ?, ?, ?, ?, ?) RETURNING id`,
    orderNumber, randomSecret(), input.email, input.name, input.phone, input.district, region?.label ?? '', input.address, input.postalCode,
    input.dropshipper?.name ?? null, input.dropshipper?.phone ?? null, draft.staffNote, courierId, input.pickup ? 1 : 0, input.shippingName, input.shippingEstimate,
    cost, grams, draft.payment, applied.uniqueCode, subtotal, cost === null ? null : applied.total, status, confirm.reduceStock ? 'reduced' : 'not_reduced',
    expiresAt, notify?.origin ?? null, draft.orderDate ?? now, now).one().id
    items.forEach((i, position) => sql.exec(`INSERT INTO shopkit_order_items (order_id, position, product_id, product_code, name, variant, combo, sku, stock_rule_id, image, price, compare_at, cost, grams, qty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, orderId, position, i.product_id, i.product_code, i.name, i.variant, i.combo, i.sku, i.stock_rule_id, i.image, i.price, i.compare_at, i.cost, i.grams, i.qty))
    markDigitalItems(sql, orderId)
    markPreorderItems(sql, orderId)
    if (confirm.reduceStock) moveOrderStock(sql, orderId, orderNumber, -1, 'draft', actorId)
    const customerId = customer?.id ?? checkoutCustomer(sql, { email: input.email, name: input.name, phone: input.phone, newsletter: false },
      input.pickup ? null : { district: input.district, address: input.address, postalCode: input.postalCode })
    if (customerId) sql.exec('UPDATE shopkit_orders SET customer_id = ? WHERE id = ?', customerId, orderId)
    sql.exec(`INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'created', ?, ?, ?)`, orderId, `Dari draft ${row.number}`, actorId, now)
    sql.exec('DELETE FROM shopkit_drafts WHERE id = ?', row.id)
    queueOrderMail(sql, 'order_invoice', orderNumber, notify)
    settleOrder(sql, orderId, now)
    return { number: orderNumber }
  })
}

/**
 * Duplikat: a new draft from an order's items, buyer, address, shipping, and payment. An item keeps its price as an
 * override only when it is neither the product's normal price nor this customer's price now; items of deleted products are left
 * out (`skipped`). Null for an unknown order.
 */
export function duplicateOrder(sql: SqlStorage, actorId: number, number: string): (DraftSaved & { skipped: number }) | null {
  const o = sql.exec<{ id: number; email: string; name: string; phone: string; pickup: number; district: string; address: string; postal_code: string
    shipping_name: string; shipping_cost: number | null; shipping_estimate: string; courier_id: number | null; payment_method: PaymentMethod
    dropship_name: string | null; dropship_phone: string | null; customer: string | null }>(`SELECT o.*, c.code AS customer FROM shopkit_orders o
    LEFT JOIN shopkit_customers c ON c.id = o.customer_id WHERE o.number = ?`, number).toArray()[0]
  if (!o) return null
  const rows = sql.exec<{ product_code: string | null; combo: string; qty: number; price: number }>(`SELECT p.code AS product_code, i.combo, i.qty, i.price
    FROM shopkit_order_items i LEFT JOIN shopkit_products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.position`, o.id).toArray()
  const kept = rows.filter((r) => r.product_code !== null)
  const items = kept.map((r) => ({ code: r.product_code!, combo: JSON.parse(r.combo) as number[], qty: r.qty, price: r.price as number | null }))
  const input: DraftInput = {
    ...emptyDraft(), items, customer: o.customer, name: o.name, phone: o.phone, email: o.email, pickup: !!o.pickup,
    district: o.pickup ? '' : o.district, address: o.pickup ? '' : o.address, postalCode: o.pickup ? '' : o.postal_code,
    shippingName: o.pickup ? '' : o.shipping_name, shippingCost: o.pickup ? null : o.shipping_cost, shippingEstimate: o.pickup ? '' : o.shipping_estimate,
    courierId: o.pickup ? null : o.courier_id, payment: o.payment_method,
    dropshipper: o.dropship_name ? { name: o.dropship_name, phone: o.dropship_phone ?? '' } : null,
  }
  // A price that is the product's normal one, or this customer's, was not set by hand: the draft follows today's prices
  // for those items (a reseller gets the group price even if the order was placed before joining the group).
  const normal = priced(sql, { ...input, customer: null }).lines
  priced(sql, input).lines.forEach((line, i) => { if (items[i]!.price === line.unitPrice || items[i]!.price === normal[i]!.unitPrice) items[i]!.price = null })
  const saved = saveDraft(sql, actorId, input, null) as DraftSaved
  return { ...saved, skipped: rows.length - kept.length }
}

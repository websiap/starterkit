// Diskon in storage (Durable Object only): the staff list and form, and what checkout needs to price discounts: the
// discounts that may apply, how often each was used, and the cart's lines with their kategori and katalog.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { getSetting } from '@/features/settings/server'
import { isAffiliateCodeActive } from './affiliate-contract'
import { affiliateEnabled, lookupAffiliateForAttribution, type AffiliateForAttribution } from './affiliates'
import { validCombo, type PricedCart } from './cart-pricing'
import type { CatalogCondition, CatalogMatch } from './catalog'
import { catalogProductIds } from './catalogs'
import type { FieldErrors } from './contract'
import { applyDiscounts, couponChoices, type AffiliateCouponLookup, type Discount, type DiscountContext, type DiscountLine, type DiscountResult } from './discounts'
import type { DiscountDetail, DiscountInput, StoredDiscount } from './discount-form'
import { getProduct } from './products'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
/** Orders that no longer count as a use: they were never paid and will not be. */
export const USE_ENDED = `('cancelled', 'expired', 'rejected', 'failed')`

function newPublicId(sql: SqlStorage): string {
  for (;;) {
    const id = 'I-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!sql.exec('SELECT 1 FROM shopkit_discounts WHERE public_id = ?', id).toArray().length) return id
  }
}

type Row = Record<string, SqlStorageValue> & {
  id: number; public_id: string; name: string; type: Discount['type']; value: number; max_amount: number | null; free_product: string | null
  min_total: number | null; min_qty: number | null; payment: Discount['payment']; customer_ids: string; group_ids: string; product_ids: string
  catalog_ids: string; category_ids: string; starts_at: number | null; ends_at: number | null; code: string; max_uses: number | null
  max_per_customer: number | null; stackable: number; active: number; affiliate: number; tags: string; notes: string; created_at: number; updated_at: number; uses: number
}
const USES = `(SELECT count(DISTINCT od.order_id) FROM shopkit_order_discounts od JOIN shopkit_orders o ON o.id = od.order_id
  WHERE od.discount_id = d.id AND o.payment_status NOT IN ${USE_ENDED})`

function stored(r: Row): StoredDiscount {
  const list = (v: string) => JSON.parse(v) as number[]
  return {
    id: r.id, publicId: r.public_id, name: r.name, type: r.type, value: r.value, maxAmount: r.max_amount,
    freeProduct: r.free_product ? JSON.parse(r.free_product) as Discount['freeProduct'] : null,
    minTotal: r.min_total, minQty: r.min_qty, payment: r.payment, customerIds: list(r.customer_ids), groupIds: list(r.group_ids),
    productIds: list(r.product_ids), catalogIds: list(r.catalog_ids), categoryIds: list(r.category_ids), startsAt: r.starts_at, endsAt: r.ends_at,
    code: r.code, maxUses: r.max_uses, maxPerCustomer: r.max_per_customer, stackable: !!r.stackable, active: !!r.active, affiliate: !!r.affiliate,
    tags: JSON.parse(r.tags) as string[], notes: r.notes, uses: r.uses, createdAt: r.created_at, updatedAt: r.updated_at,
  }
}

const LIST: ListSpec = { search: 'haystack', sort: { created_at: 'id', name: 'name COLLATE NOCASE' }, defaultSort: '-created_at', facets: {} }

/** Daftar Diskon: search over name, code, and tags. */
export function listDiscounts(sql: SqlStorage, search: string): ListPage<StoredDiscount> {
  const page = listPage<Row>(sql, `(SELECT d.*, ${USES} AS uses, d.name || ' ' || d.code || ' ' || d.tags AS haystack FROM shopkit_discounts d)`, '*', LIST,
    parseListQuery(new URLSearchParams(search), LIST))
  return { total: page.total, items: page.items.map(stored) }
}

export function getDiscount(sql: SqlStorage, publicId: string): DiscountDetail | null {
  const row = sql.exec<Row>(`SELECT d.*, ${USES} AS uses FROM shopkit_discounts d WHERE d.public_id = ?`, publicId).toArray()[0]
  if (!row) return null
  const d = stored(row)
  const products = sql.exec<{ id: number; name: string }>('SELECT id, name FROM shopkit_products WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(d.productIds)).toArray()
  const customers = sql.exec<{ id: number; name: string }>(`SELECT id, trim(first_name || ' ' || last_name) || CASE WHEN email <> '' THEN ' · ' || email ELSE '' END AS name
    FROM shopkit_customers WHERE id IN (SELECT value FROM json_each(?))`, JSON.stringify(d.customerIds)).toArray()
  const freeProduct = d.freeProduct ? sql.exec<{ name: string }>('SELECT name FROM shopkit_products WHERE code = ?', d.freeProduct.code).toArray()[0]?.name ?? null : null
  return { ...d, labels: { products, customers, freeProduct } }
}

/** Adds (`publicId` null) or saves a discount. Null for an unknown id. */
export function saveDiscount(sql: SqlStorage, input: DiscountInput, publicId: string | null): DiscountDetail | FieldErrors | null {
  const existing = publicId ? sql.exec<{ id: number }>('SELECT id FROM shopkit_discounts WHERE public_id = ?', publicId).toArray()[0] : undefined
  if (publicId && !existing) return null
  if (input.code && sql.exec('SELECT 1 FROM shopkit_discounts WHERE code = ? AND id IS NOT ?', input.code, existing?.id ?? null).toArray().length) {
    return { errors: { code: 'Kode kupon sudah dipakai diskon lain.' } }
  }
  if (input.freeProduct) {
    const product = getProduct(sql, input.freeProduct.code)
    if (!product || !validCombo(product, input.freeProduct.combo)) return { errors: { freeProduct: 'Pilih produk gratis dan variannya.' } }
  }
  const now = Date.now()
  const values = [input.name, input.type, input.value, input.maxAmount, input.freeProduct ? JSON.stringify(input.freeProduct) : null, input.minTotal, input.minQty,
    input.payment, JSON.stringify(input.customerIds), JSON.stringify(input.groupIds), JSON.stringify(input.productIds), JSON.stringify(input.catalogIds),
    JSON.stringify(input.categoryIds), input.startsAt, input.endsAt, input.code, input.maxUses, input.maxPerCustomer, input.stackable ? 1 : 0, input.active ? 1 : 0, input.affiliate ? 1 : 0,
    JSON.stringify(input.tags), input.notes]
  const columns = `name = ?, type = ?, value = ?, max_amount = ?, free_product = ?, min_total = ?, min_qty = ?, payment = ?, customer_ids = ?, group_ids = ?,
    product_ids = ?, catalog_ids = ?, category_ids = ?, starts_at = ?, ends_at = ?, code = ?, max_uses = ?, max_per_customer = ?, stackable = ?, active = ?, affiliate = ?, tags = ?, notes = ?`
  let id = existing?.id
  if (id) sql.exec(`UPDATE shopkit_discounts SET ${columns}, updated_at = ? WHERE id = ?`, ...values, now, id)
  else {
    id = sql.exec<{ id: number }>(`INSERT INTO shopkit_discounts (public_id, name, type, value, max_amount, free_product, min_total, min_qty, payment, customer_ids,
      group_ids, product_ids, catalog_ids, category_ids, starts_at, ends_at, code, max_uses, max_per_customer, stackable, active, affiliate, tags, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, newPublicId(sql), ...values, now, now).one().id
  }
  return getDiscount(sql, sql.exec<{ public_id: string }>('SELECT public_id FROM shopkit_discounts WHERE id = ?', id).one().public_id)
}

/** Deletes a discount; orders keep its name and amount. */
export function deleteDiscount(sql: SqlStorage, publicId: string): { ok: true } | null {
  return sql.exec('DELETE FROM shopkit_discounts WHERE public_id = ? RETURNING id', publicId).toArray().length ? { ok: true } : null
}

export type Buyer = { customerId: number | null; groupId: number | null; email: string }
export type Pricing = {
  result: DiscountResult
  choices: { code: string; name: string; type: Discount['type'] }[]
  /** Server-only match for `createOrder`; NEVER included in `DiscountResult` or sent to the browser. */
  couponAffiliate?: { aff: AffiliateForAttribution; couponCode: string }
}

/**
 * The discounts this cart gets (`applyDiscounts`) and the coupons it could use. Lines that are gone or sold out do not
 * count. Uses are counted from orders that still stand; this buyer's by customer, or by email for a guest.
 */
export function priceDiscounts(sql: SqlStorage, cart: PricedCart, shippingCost: number | null, payment: DiscountContext['payment'], buyer: Buyer, coupon: string, now = Date.now(), opts?: { po?: boolean }): Pricing {
  const discounts = sql.exec<Row>(`SELECT d.*, 0 AS uses FROM shopkit_discounts d WHERE d.active = 1 ORDER BY d.id`).toArray().map(stored)
  const empty: DiscountResult = { applied: [], products: 0, shipping: 0, free: [], coupon: coupon.trim() ? { code: coupon.trim().toUpperCase(), error: 'Kode kupon tidak ditemukan.' } : null }
  if (!discounts.length) return { result: empty, choices: [] }
  const used: DiscountContext['used'] = {}
  for (const r of sql.exec<{ id: number; total: number; mine: number }>(`SELECT od.discount_id AS id, count(DISTINCT od.order_id) AS total,
      count(DISTINCT CASE WHEN (? IS NOT NULL AND o.customer_id = ?) OR (? <> '' AND lower(o.email) = ?) THEN od.order_id END) AS mine
      FROM shopkit_order_discounts od JOIN shopkit_orders o ON o.id = od.order_id WHERE o.payment_status NOT IN ${USE_ENDED} GROUP BY od.discount_id`,
  buyer.customerId, buyer.customerId, buyer.email, buyer.email.toLowerCase()).toArray()) used[r.id] = { total: r.total, customer: r.mine }
  // Katalog membership only for katalog named by a discount.
  const catalogs = [...new Set(discounts.flatMap((d) => d.catalogIds))]
  const members = new Map<number, number[]>()
  for (const id of catalogs) {
    const c = sql.exec<{ kind: 'manual' | 'auto'; match: CatalogMatch; conditions: string }>('SELECT kind, match, conditions FROM shopkit_catalogs WHERE id = ?', id).toArray()[0]
    if (c) members.set(id, catalogProductIds(sql, { id, kind: c.kind, match: c.match, conditions: JSON.parse(c.conditions) as CatalogCondition[] }))
  }
  const lines: DiscountLine[] = cart.lines.filter((l) => l.problem !== 'gone' && l.problem !== 'sold_out').flatMap((l) => {
    const p = sql.exec<{ id: number; category_id: number | null }>('SELECT id, category_id FROM shopkit_products WHERE code = ?', l.code).toArray()[0]
    return p ? [{ productId: p.id, categoryId: p.category_id, catalogIds: catalogs.filter((c) => members.get(c)?.includes(p.id)), price: l.price, qty: l.qty }] : []
  })
  const ctx: DiscountContext = { lines, shippingCost, payment, customerId: buyer.customerId, groupId: buyer.groupId, now, used }
  // Lazy affiliate lookup: 0 extra SQLite reads unless a typed coupon matches an affiliate discount.
  let cachedAffCfg: { enabled: boolean; separator: string } | null = null
  let matchedAff: AffiliateForAttribution | null = null
  const affLookup: AffiliateCouponLookup = {
    po: opts?.po === true,
    config: () => {
      if (!cachedAffCfg) {
        const enabled = affiliateEnabled(sql)
        cachedAffCfg = { enabled, separator: enabled ? (getSetting(sql, 'shopkit.affiliateSep') || '-') : '-' }
      }
      return cachedAffCfg
    },
    resolve: (affCode) => {
      const cfg = affLookup.config()
      const aff = lookupAffiliateForAttribution(sql, affCode)
      if (!aff || !isAffiliateCodeActive(cfg.enabled, aff.status, aff.agreedVersion)) {
        return { ok: false, error: 'Kode afiliasi tidak ditemukan.' }
      }
      // Signed-in own coupon is refused; email/phone-only matches MUST pass identically to a stranger (TC-68).
      if (buyer.customerId !== null && aff.customerId === buyer.customerId) {
        return { ok: false, error: 'Kode afiliasimu sendiri tidak bisa dipakai.' }
      }
      matchedAff = aff
      return { ok: true, separator: cfg.separator }
    },
  }
  const result = applyDiscounts(discounts, ctx, coupon, affLookup)
  const couponAffiliate = matchedAff && result.coupon && !result.coupon.error
    ? { aff: matchedAff, couponCode: result.coupon.code }
    : undefined
  return { result, choices: couponChoices(discounts, ctx).map((d) => ({ code: d.code, name: d.name, type: d.type })), couponAffiliate }
}

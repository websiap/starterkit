// Vouchers (SPEC 12), Durable Object only: the admin list and form, the checkout's lookup, and the vouchers a product
// page shows. A voucher's use is counted from the orders holding it that are not cancelled or expired, so an order's
// expiry or cancellation releases it with no bookkeeping (TC-09).
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting } from '@/features/settings/server'
import type { Result } from './contract'
import { atMoment, FLASH_MESSAGES } from './flash'
import { productPage } from './products'
import { dayOf } from './time'
import { termsOf, VOUCHER_MESSAGES, voucherRuns, type ShownVoucher, type Voucher, type VoucherInput, type VoucherList, type VoucherTerms } from './voucher'

type VoucherRow = {
  id: number; name: string; code: string; kind: Voucher['kind']; value: number; max_amount: number | null; min_total: number
  quota: number | null; start_day: string | null; end_day: string | null; shown: number
}
const COLUMNS = 'id, name, code, kind, value, max_amount, min_total, quota, start_day, end_day, shown'

/** Checks per client of the checkout's "Pakai" in the attempts window (15 minutes): enough to try, too few to guess codes. */
export const VOUCHER_ATTEMPTS = 30

const usedOf = (sql: SqlStorage, id: number) =>
  sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM kios_orders WHERE voucher_id = ? AND status NOT IN ('cancelled', 'expired')`, id).one().n

const productIdsOf = (sql: SqlStorage, id: number) =>
  sql.exec<{ product_id: number }>('SELECT product_id FROM kios_voucher_products WHERE voucher_id = ? ORDER BY product_id', id).toArray().map((r) => r.product_id)

const toVoucher = (sql: SqlStorage, r: VoucherRow): Voucher => ({
  id: r.id, name: r.name, code: r.code, kind: r.kind, value: r.value, maxAmount: r.max_amount, minTotal: r.min_total, quota: r.quota,
  startDay: r.start_day, endDay: r.end_day, productIds: productIdsOf(sql, r.id), shown: r.shown === 1, used: usedOf(sql, r.id),
})

const today = (sql: SqlStorage, now = Date.now()) => dayOf(now, getSetting(sql, 'kios.timezone'))

/** /admin/voucher: every voucher, newest first, with the products a voucher may name. */
export function listVouchers(sql: SqlStorage): VoucherList {
  const vouchers = sql.exec<VoucherRow>(`SELECT ${COLUMNS} FROM kios_vouchers ORDER BY id DESC`).toArray().map((r) => toVoucher(sql, r))
  const products = sql.exec<{ id: number; title: string }>('SELECT id, title FROM kios_products WHERE deleted_at IS NULL ORDER BY title, id').toArray()
  return { vouchers, products, today: today(sql) }
}

/** Creates (`id` null) or changes a voucher. Null: no such voucher. */
export function saveVoucher(sql: SqlStorage, id: number | null, input: VoucherInput): Result<Voucher> | null {
  if (id !== null && !sql.exec('SELECT 1 FROM kios_vouchers WHERE id = ?', id).toArray().length) return null
  if (sql.exec('SELECT 1 FROM kios_vouchers WHERE code = ? AND id IS NOT ?', input.code, id).toArray().length) return { ok: false, error: VOUCHER_MESSAGES.taken }
  for (const productId of input.productIds) {
    if (!sql.exec('SELECT 1 FROM kios_products WHERE id = ? AND deleted_at IS NULL', productId).toArray().length) return { ok: false, error: VOUCHER_MESSAGES.product }
  }
  const now = Date.now()
  const values = [input.name, input.code, input.kind, input.value, input.maxAmount, input.minTotal, input.quota, input.startDay, input.endDay, input.shown ? 1 : 0]
  const saved = id === null
    ? sql.exec<{ id: number }>(`INSERT INTO kios_vouchers (name, code, kind, value, max_amount, min_total, quota, start_day, end_day, shown, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...values, now, now).one().id
    : (sql.exec(`UPDATE kios_vouchers SET name = ?, code = ?, kind = ?, value = ?, max_amount = ?, min_total = ?, quota = ?, start_day = ?, end_day = ?,
        shown = ?, updated_at = ? WHERE id = ?`, ...values, now, id), id)
  sql.exec('DELETE FROM kios_voucher_products WHERE voucher_id = ?', saved)
  for (const productId of input.productIds) sql.exec('INSERT INTO kios_voucher_products (voucher_id, product_id) VALUES (?, ?)', saved, productId)
  return { ok: true, value: toVoucher(sql, sql.exec<VoucherRow>(`SELECT ${COLUMNS} FROM kios_vouchers WHERE id = ?`, saved).one()) }
}

/** Deletes a voucher; orders that used it keep its code. False: no such voucher. */
export function deleteVoucher(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM kios_vouchers WHERE id = ? RETURNING id', id).toArray().length > 0
}

/** Whether a voucher may go on an order of this product now (SPEC 12), with its terms; the minimum is order.ts's. */
export function voucherFor(sql: SqlStorage, code: string, productId: number, now = Date.now()):
  { ok: true; value: { id: number; terms: VoucherTerms } } | { ok: false; error: string } {
  const M = VOUCHER_MESSAGES
  const r = code ? sql.exec<VoucherRow>(`SELECT ${COLUMNS} FROM kios_vouchers WHERE code = ?`, code).toArray()[0] : undefined
  if (!r) return { ok: false, error: M.missing }
  const v = toVoucher(sql, r)
  if (!voucherRuns(v, today(sql, now))) return { ok: false, error: M.over }
  if (v.quota !== null && v.used >= v.quota) return { ok: false, error: M.quota }
  if (v.productIds.length && !v.productIds.includes(productId)) return { ok: false, error: M.notFor }
  return { ok: true, value: { id: v.id, terms: termsOf(v) } }
}

/**
 * The checkout's "Pakai" (public): a voucher's terms for this product, counted against the client so private codes
 * cannot be guessed. Null: the product is missing.
 */
export function checkVoucher(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, productCode: string, code: string, clientKey: string):
  { ok: true; value: VoucherTerms } | { ok: false; error: string; status: 422 | 429 } | null {
  return storage.transactionSync(() => {
    const { sql } = storage
    const product = productPage(sql, productCode)
    if (!product) return null
    if (atMoment(product, Date.now()).sale) return { ok: false, error: FLASH_MESSAGES.voucher, status: 422 }
    if (reserveAttemptKeys(sql, [[`kios-voucher:${clientKey}`, VOUCHER_ATTEMPTS]])) return { ok: false, error: VOUCHER_MESSAGES.limited, status: 429 }
    const found = voucherFor(sql, code, product.id)
    return found.ok ? { ok: true, value: found.value.terms } : { ok: false, error: found.error, status: 422 }
  })
}

/** The vouchers a product page shows: marked shown, for this product, quota left. Their days are checked when the page renders. */
export function shownVouchers(sql: SqlStorage, productId: number): ShownVoucher[] {
  return sql.exec<VoucherRow>(`SELECT ${COLUMNS} FROM kios_vouchers v WHERE shown = 1
    AND (NOT EXISTS (SELECT 1 FROM kios_voucher_products p WHERE p.voucher_id = v.id)
      OR EXISTS (SELECT 1 FROM kios_voucher_products p WHERE p.voucher_id = v.id AND p.product_id = ?))
    ORDER BY id DESC LIMIT 5`, productId).toArray()
    .map((r) => toVoucher(sql, r))
    .filter((v) => v.quota === null || v.used < v.quota)
    .map((v) => ({ ...termsOf(v), startDay: v.startDay, endDay: v.endDay }))
}

import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { buildDynamicQris } from '@/features/gb/qris/emv'
import { enqueueCallback, invoiceEventPayload } from '@/features/gb/callbacks/server'
import { INVOICE_RULES, type ApiInvoice, type InvoiceDetail, type InvoiceErrorCode, type InvoiceFeedRow, type InvoiceInput, type InvoiceRow, type InvoiceSource, type PublicInvoice } from './contract'

// Runs inside the Db Durable Object. External API functions take the merchant id resolved from the API
// key; a record of another merchant behaves like a missing one (404 in the contract).

type StoredInvoice = InvoiceRow & { merchant_id: string; outlet_id: string; qr_payload: string; matched_tx_id: string | null }

const iso = (ms: number) => new Date(ms).toISOString()

export const toApiInvoice = (row: StoredInvoice): ApiInvoice => ({
  id: row.id, status: row.status, amount: row.total, base_amount: row.base_amount, unique_code: row.unique_code,
  label: row.label, qr_payload: row.qr_payload, expires_at: iso(row.expires_at), paid_at: row.paid_at === null ? null : iso(row.paid_at),
})

/**
 * Picks a unique code (10–99) so that base + code differs from every pending total on the same outlet.
 * Incoming payments carry no reference, only the amount, so this is what makes matching unambiguous.
 * Returns null when all 90 codes are taken.
 */
export function pickUniqueCode(base: number, taken: Set<number>, random: () => number) {
  const tried = new Set<number>()
  while (tried.size < INVOICE_RULES.codeCount) {
    const code = INVOICE_RULES.codeMin + Math.floor(random() * INVOICE_RULES.codeCount)
    if (tried.has(code)) continue
    tried.add(code)
    if (!taken.has(base + code)) return code
  }
  return null
}

/**
 * Creates a pending invoice. The pending-total check and the insert run without an await in between,
 * so two concurrent requests can never get the same total on one outlet. Pending invoices past their
 * expiry still count until the poller has given their payment a last chance and expired them.
 */
export function createInvoice(sql: SqlStorage, merchantId: string, id: string, input: InvoiceInput, now: number, random: () => number, via: InvoiceSource = 'api'): ApiInvoice | { code: InvoiceErrorCode } {
  const point = sql.exec<{ qris_payload: string | null; outlet_id: string | null; session: string | null }>(`SELECT c.qris_payload, c.outlet_id, s.status AS session
    FROM gb_connection c LEFT JOIN gb_gobiz_sessions s ON s.id = 1 WHERE c.id = 1`).one()
  if (!point.qris_payload || !point.outlet_id || point.session !== 'active') return { code: 'gobiz_offline' }
  const taken = new Set(sql.exec<{ total: number }>("SELECT total FROM gb_invoices WHERE status = 'pending' AND outlet_id = ?", point.outlet_id).toArray().map(row => row.total))
  const code = pickUniqueCode(input.amount, taken, random)
  if (code === null) return { code: 'duplicate_pending' }
  const total = input.amount + code
  const row = sql.exec<StoredInvoice>(`INSERT INTO gb_invoices (id, merchant_id, outlet_id, label, base_amount, unique_code, total, qr_payload, status, created_at, expires_at, created_via)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?) RETURNING *`,
    id, merchantId, point.outlet_id, input.label, input.amount, code, total, buildDynamicQris(point.qris_payload, total), now, now + INVOICE_RULES.ttlMs, via).one()
  return toApiInvoice(row)
}

const findOwn = (sql: SqlStorage, merchantId: string, id: string) =>
  sql.exec<StoredInvoice>('SELECT * FROM gb_invoices WHERE id = ? AND merchant_id = ?', id, merchantId).toArray()[0] ?? null

export function getInvoice(sql: SqlStorage, merchantId: string, id: string): ApiInvoice | null {
  const row = findOwn(sql, merchantId, id)
  return row ? toApiInvoice(row) : null
}

/** Batch status in the order of `ids`; unknown or foreign ids come back as `{id, found: false}`. */
export function invoiceStatuses(sql: SqlStorage, merchantId: string, ids: string[]) {
  return ids.map(id => {
    const row = findOwn(sql, merchantId, id)
    return row ? { found: true as const, ...toApiInvoice(row) } : { id, found: false as const }
  })
}

/** Cancels a pending invoice. Any other status is returned unchanged, so a late cancel never undoes a payment. */
export function cancelInvoice(sql: SqlStorage, merchantId: string, id: string): ApiInvoice | null {
  sql.exec("UPDATE gb_invoices SET status = 'cancelled' WHERE id = ? AND merchant_id = ? AND status = 'pending'", id, merchantId)
  return getInvoice(sql, merchantId, id)
}

/**
 * Expires pending invoices past their lifetime and queues an invoice.expired callback for each API invoice
 * (dashboard invoices are unknown to the merchant's server, so they send none), in one synchronous step. The poller calls this only after it has checked the outlet for their payments.
 */
export function expireInvoices(sql: SqlStorage, now: number) {
  const expired = sql.exec<StoredInvoice>("UPDATE gb_invoices SET status = 'expired' WHERE status = 'pending' AND expires_at <= ? RETURNING *", now).toArray()
  for (const invoice of expired.filter(invoice => invoice.created_via === 'api')) enqueueCallback(sql, invoice.merchant_id, invoice.id, 'invoice.expired', invoiceEventPayload('invoice.expired', invoice), now, crypto.randomUUID())
  return expired.length
}

export const nextExpiryAt = (sql: SqlStorage) =>
  sql.exec<{ at: number | null }>("SELECT min(expires_at) AS at FROM gb_invoices WHERE status = 'pending'").one().at

const INVOICE_LIST: ListSpec = {
  search: 'label',
  sort: { created_at: 'created_at', total: 'total', status: 'status' },
  defaultSort: '-created_at',
  facets: {
    status: { column: 'status', values: { pending: 'pending', paid: 'paid', expired: 'expired', cancelled: 'cancelled' } },
    source: { column: 'created_via', values: { api: 'api', dashboard: 'dashboard' } },
  },
}

/** Dashboard list of one merchant's invoices; null when the merchant is not the user's. */
export function listInvoices(sql: SqlStorage, merchantId: string, search: string): ListPage<InvoiceRow> | null {
  if (!sql.exec('SELECT 1 FROM gb_merchants WHERE id = ?', merchantId).toArray().length) return null
  return listPage<InvoiceRow>(sql, 'gb_invoices', 'id, created_via, status, total, base_amount, unique_code, label, created_at, expires_at, paid_at',
    INVOICE_LIST, parseListQuery(new URLSearchParams(search), INVOICE_LIST), { where: 'merchant_id = ?', params: [merchantId] })
}

/** Every merchant's invoices as one list; `merchant` narrows it to chosen merchants (ids from the URL; unknown ones match nothing). */
export function listAllInvoices(sql: SqlStorage, search: string): ListPage<InvoiceFeedRow> {
  const merchants = sql.exec<{ id: string }>('SELECT id FROM gb_merchants').toArray()
  const spec: ListSpec = {
    ...INVOICE_LIST,
    search: '(label || char(10) || merchant_name)',
    facets: { ...INVOICE_LIST.facets, merchant: { column: 'merchant_id', values: Object.fromEntries(merchants.map(({ id }) => [id, id])) } },
  }
  return listPage<InvoiceFeedRow>(sql,
    '(SELECT i.id, i.created_via, i.status, i.total, i.base_amount, i.unique_code, i.label, i.created_at, i.expires_at, i.paid_at, i.merchant_id, m.name AS merchant_name FROM gb_invoices i JOIN gb_merchants m ON m.id = i.merchant_id)',
    'id, created_via, status, total, base_amount, unique_code, label, created_at, expires_at, paid_at, merchant_id, merchant_name',
    spec, parseListQuery(new URLSearchParams(search), spec))
}

const merchantRow = (sql: SqlStorage, merchantId: string) =>
  sql.exec<{ active: number }>('SELECT active FROM gb_merchants WHERE id = ?', merchantId).toArray()[0]

/** A manual invoice from the dashboard: same rules as the API, no callbacks, and a public pay link. */
export function createManualInvoice(sql: SqlStorage, merchantId: string, id: string, input: InvoiceInput, now: number, random: () => number) {
  const merchant = merchantRow(sql, merchantId)
  if (!merchant) return null
  if (merchant.active !== 1) return { code: 'merchant_inactive' as const }
  const created = createInvoice(sql, merchantId, id, input, now, random, 'dashboard')
  return 'code' in created ? created : getInvoiceDetail(sql, merchantId, id)!
}

export function getInvoiceDetail(sql: SqlStorage, merchantId: string, id: string): InvoiceDetail | null {
  return sql.exec<InvoiceDetail>(`SELECT i.id, i.created_via, i.status, i.total, i.base_amount, i.unique_code, i.label, i.created_at, i.expires_at, i.paid_at, i.qr_payload, i.matched_tx_id
    FROM gb_invoices i JOIN gb_merchants m ON m.id = i.merchant_id WHERE i.id = ? AND i.merchant_id = ?`, id, merchantId).toArray()[0] ?? null
}

/** The owner cancels a pending invoice (any source). A paid invoice stays paid. */
export function cancelOwnInvoice(sql: SqlStorage, merchantId: string, id: string): InvoiceDetail | null {
  if (!merchantRow(sql, merchantId)) return null
  sql.exec("UPDATE gb_invoices SET status = 'cancelled' WHERE id = ? AND merchant_id = ? AND status = 'pending'", id, merchantId)
  return getInvoiceDetail(sql, merchantId, id)
}

/** Public pay page data, for dashboard invoices only (API invoice ids may appear in a website's pages). */
export function findPublicInvoice(sql: SqlStorage, id: string): (PublicInvoice & { qr_payload: string }) | null {
  return sql.exec<PublicInvoice & { qr_payload: string }>(`SELECT i.id, m.name AS merchant_name, i.label, i.total AS amount, i.status, i.expires_at, i.paid_at, i.qr_payload
    FROM gb_invoices i JOIN gb_merchants m ON m.id = i.merchant_id WHERE i.id = ? AND i.created_via = 'dashboard'`, id).toArray()[0] ?? null
}

/** Fixed-window limit per key (the kriskris contract allows 60 requests per minute per API key). */
export function hitRateLimit(sql: SqlStorage, key: string, now: number, limit = 60, windowMs = 60_000): { retryAfter: number } | null {
  const row = sql.exec<{ window_start: number; count: number }>('SELECT window_start, count FROM gb_rate_limits WHERE key = ?', key).toArray()[0]
  if (!row || now - row.window_start >= windowMs) {
    sql.exec('INSERT INTO gb_rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1', key, now)
    return null
  }
  if (row.count >= limit) return { retryAfter: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)) }
  sql.exec('UPDATE gb_rate_limits SET count = count + 1 WHERE key = ?', key)
  return null
}

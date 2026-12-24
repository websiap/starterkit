import { parseAuditQuery, parseDateRange, parseId, type AuditPage, type CompanyReport, type OutletReport, type PaymentMethod, type RestoError, type Totals, type TransactionPage } from './contract'
import { authorize, notFound } from './scope'
import { localDate } from './time'

// Sales and audit reading. Everything is aggregated from the immutable settlement records: sales are settled totals and
// the method totals are allocations, so cash change never counts and open or canceled bills never appear. Days are the
// outlet-local business dates stored at settlement. Paid voids are reported apart and never reduce sales.

export type ReportQuery = { from?: string; to?: string; outletId?: string; shiftId?: string; cashierId?: string; before?: string }

/** Settled bills listed per answer; an export follows the cursor to the end. */
const PAGE = 500

/** Narrowing of an outlet report to one shift and/or one settling account, as SQL over settlements `s`. */
type Narrow = { sql: string; params: number[] }
const ALL: Narrow = { sql: '', params: [] }
function narrow(query: ReportQuery): Narrow | null {
  const shift = query.shiftId === undefined ? undefined : parseId(query.shiftId)
  const cashier = query.cashierId === undefined ? undefined : parseId(query.cashierId)
  if (shift === null || cashier === null) return null
  const parts: string[] = [], params: number[] = []
  if (shift !== undefined) { parts.push(' AND s.shift_id = ?'); params.push(shift) }
  if (cashier !== undefined) { parts.push(' AND s.settled_by = ?'); params.push(cashier) }
  return { sql: parts.join(''), params }
}
const BAD_RANGE = { error: 'Isi rentang tanggal dengan format YYYY-MM-DD (dari tidak melebihi sampai, maksimal 366 hari).', status: 400 } as const

type Outlet = { id: number; code: string; name: string; timezone: string }
type Void = { itemId: number; billId: number; billNumber: string; name: string; qty: number; amount: number; reason: string; at: string; actorName: string }

/** Paid voids whose local date (in the outlet's timezone) falls in the range, newest first. VOID is final, so `i.status` only lets the index skip the rest of the history. */
function paidVoids(sql: SqlStorage, outlet: Outlet, from: string, to: string, only: Narrow = ALL): Void[] {
  const day = 86_400_000
  const lo = new Date(Date.parse(`${from}T00:00:00Z`) - day).toISOString() // padded: the local date depends on the timezone
  const hi = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * day).toISOString()
  return sql.exec<{ item_id: number; bill_id: number; number: string; name: string; qty: number; unit: number; reason: string | null; at: string; username: string }>(
    `SELECT e.item_id, i.bill_id, b.number, i.product_name AS name, i.qty, e.reason, e.at, u.username,
        i.unit_price + COALESCE((SELECT SUM(m.price) FROM resto_bill_item_modifiers m WHERE m.item_id = i.id), 0) AS unit
      FROM resto_item_events e JOIN resto_bill_items i ON i.id = e.item_id JOIN resto_bills b ON b.id = i.bill_id JOIN users u ON u.id = e.actor_user_id
      WHERE i.outlet_id = ? AND i.status = 'VOID' AND e.to_status = 'VOID' AND e.settled = 1 AND e.at >= ? AND e.at < ? AND NOT EXISTS (SELECT 1 FROM resto_refunds f WHERE f.bill_id = i.bill_id)${only.sql ? ` AND EXISTS (SELECT 1 FROM resto_settlements s WHERE s.bill_id = i.bill_id${only.sql})` : ''}
      ORDER BY e.id DESC`, outlet.id, lo, hi, ...only.params).toArray()
    .filter(row => { const date = localDate(new Date(row.at), outlet.timezone); return date >= from && date <= to })
    .map(row => ({ itemId: row.item_id, billId: row.bill_id, billNumber: row.number, name: row.name, qty: row.qty, amount: row.unit * row.qty, reason: row.reason ?? '', at: row.at, actorName: row.username }))
}

function totals(sql: SqlStorage, outlet: Outlet, from: string, to: string, voids: Void[], only: Narrow = ALL): Totals {
  const sums = sql.exec<{ n: number; sales: number; discount: number; service: number; tax: number; rounding: number }>(`SELECT COUNT(*) AS n, COALESCE(SUM(s.total), 0) AS sales,
      COALESCE(SUM(s.discount), 0) AS discount, COALESCE(SUM(s.service), 0) AS service, COALESCE(SUM(s.tax), 0) AS tax, COALESCE(SUM(s.rounding), 0) AS rounding FROM resto_settlements s WHERE s.outlet_id = ? AND s.business_date BETWEEN ? AND ?${only.sql}`, outlet.id, from, to, ...only.params).one()
  const payments = sql.exec<{ method: PaymentMethod; amount: number }>(
    `SELECT p.method, SUM(p.amount) AS amount FROM resto_payments p JOIN resto_settlements s ON s.id = p.settlement_id
      WHERE s.outlet_id = ? AND s.business_date BETWEEN ? AND ?${only.sql} GROUP BY p.method ORDER BY p.method`, outlet.id, from, to, ...only.params).toArray()
  // A refund counts on its own day: it takes back what the sale added to the discount, service, tax, and rounding.
  const back = sql.exec<{ count: number; amount: number; discount: number; service: number; tax: number; rounding: number }>(`SELECT COUNT(*) AS count, COALESCE(SUM(s.total), 0) AS amount,
      COALESCE(SUM(s.discount), 0) AS discount, COALESCE(SUM(s.service), 0) AS service, COALESCE(SUM(s.tax), 0) AS tax, COALESCE(SUM(s.rounding), 0) AS rounding
    FROM resto_refunds r JOIN resto_settlements s ON s.id = r.settlement_id WHERE r.outlet_id = ? AND r.business_date BETWEEN ? AND ?${only.sql}`, outlet.id, from, to, ...only.params).one()
  return {
    billCount: sums.n, sales: sums.sales, payments, paidVoids: { count: voids.length, amount: voids.reduce((sum, v) => sum + v.amount, 0) },
    discount: sums.discount - back.discount, service: sums.service - back.service, tax: sums.tax - back.tax, rounding: sums.rounding - back.rounding,
    refunds: { count: back.count, amount: back.amount },
  }
}

const merge = (all: Totals[]): Totals => {
  const methods = new Map<PaymentMethod, number>()
  for (const t of all) for (const p of t.payments) methods.set(p.method, (methods.get(p.method) ?? 0) + p.amount)
  return {
    billCount: all.reduce((sum, t) => sum + t.billCount, 0), sales: all.reduce((sum, t) => sum + t.sales, 0),
    payments: [...methods].sort(([a], [b]) => a.localeCompare(b)).map(([method, amount]) => ({ method, amount })),
    paidVoids: { count: all.reduce((sum, t) => sum + t.paidVoids.count, 0), amount: all.reduce((sum, t) => sum + t.paidVoids.amount, 0) },
    discount: all.reduce((sum, t) => sum + t.discount, 0), service: all.reduce((sum, t) => sum + t.service, 0),
    tax: all.reduce((sum, t) => sum + t.tax, 0), rounding: all.reduce((sum, t) => sum + t.rounding, 0),
    refunds: { count: all.reduce((sum, t) => sum + t.refunds.count, 0), amount: all.reduce((sum, t) => sum + t.refunds.amount, 0) },
  }
}

/** Consolidated sales of the company, with a breakdown per outlet; optionally one outlet of the company. Company admins only. */
export function companyReport(sql: SqlStorage, userId: number, companyId: number, query: ReportQuery): CompanyReport | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  const range = parseDateRange(query.from, query.to)
  if (!range) return BAD_RANGE
  const only = query.outletId === undefined ? null : parseId(query.outletId)
  if (query.outletId !== undefined && only === null) return { error: 'ID outlet tidak valid.', status: 400 }
  const outlets = sql.exec<Outlet>('SELECT id, code, name, timezone FROM resto_outlets WHERE company_id = ? ORDER BY id', companyId).toArray()
  if (only !== null && !outlets.some(o => o.id === only)) return notFound
  const rows = outlets.filter(o => only === null || o.id === only).map(o => ({ id: o.id, code: o.code, name: o.name, totals: totals(sql, o, range.from, range.to, paidVoids(sql, o, range.from, range.to)) }))
  return { ...range, totals: merge(rows.map(r => r.totals)), outlets: rows }
}

/**
 * Settled bills of the range, newest business day first, a page at a time; `before` is the previous page's cursor (a
 * settlement id). The order and the cursor follow the `(outlet_id, business_date)` index, so a page reads only itself.
 */
function billPage(sql: SqlStorage, outletId: number, from: string, to: string, only: Narrow, before: number | null): TransactionPage {
  const found = sql.exec<{ sid: number; id: number; number: string; business_date: string; settled_at: string; subtotal: number; discount: number; service: number; tax: number; rounding: number; total: number; customer_name: string; closed_at: string | null }>(
    `SELECT s.id AS sid, b.id, b.number, s.business_date, s.settled_at, COALESCE(s.subtotal, s.total) AS subtotal, s.discount, s.service, s.tax, s.rounding, s.total, b.customer_name, b.closed_at
      FROM resto_settlements s JOIN resto_bills b ON b.id = s.bill_id
      WHERE s.outlet_id = ? AND s.business_date BETWEEN ? AND ?${only.sql}${before === null ? '' : ' AND (s.business_date, s.id) < (SELECT business_date, id FROM resto_settlements WHERE id = ?)'}
      ORDER BY s.business_date DESC, s.id DESC LIMIT ${PAGE + 1}`, outletId, from, to, ...only.params, ...(before === null ? [] : [before])).toArray()
  const settled = found.slice(0, PAGE)
  const payments = new Map<number, { method: PaymentMethod; amount: number }[]>()
  for (const p of sql.exec<{ settlement_id: number; method: PaymentMethod; amount: number }>(
    'SELECT settlement_id, method, amount FROM resto_payments WHERE settlement_id IN (SELECT value FROM json_each(?)) ORDER BY id', JSON.stringify(settled.map(b => b.sid)))) {
    const list = payments.get(p.settlement_id)
    if (list) list.push({ method: p.method, amount: p.amount })
    else payments.set(p.settlement_id, [{ method: p.method, amount: p.amount }])
  }
  return {
    bills: settled.map(b => ({ id: b.id, number: b.number, businessDate: b.business_date, settledAt: b.settled_at, total: b.total, customerName: b.customer_name, closed: b.closed_at !== null,
      charges: { subtotal: b.subtotal, discount: b.discount, service: b.service, tax: b.tax, rounding: b.rounding, total: b.total },
      payments: payments.get(b.sid) ?? [] })),
    nextBefore: found.length > PAGE ? settled.at(-1)!.sid : null,
  }
}

/** Refunds made in the range, newest first, with the amounts of the sales they took back. */
function refundList(sql: SqlStorage, outletId: number, from: string, to: string, only: Narrow): OutletReport['refunds'] {
  return sql.exec<{ bill_id: number; number: string; sale_date: string; at: string; username: string; reason: string; subtotal: number; discount: number; service: number; tax: number; rounding: number; total: number }>(
    `SELECT r.bill_id, b.number, s.business_date AS sale_date, r.refunded_at AS at, u.username, r.reason, COALESCE(s.subtotal, s.total) AS subtotal, s.discount, s.service, s.tax, s.rounding, s.total
      FROM resto_refunds r JOIN resto_settlements s ON s.id = r.settlement_id JOIN resto_bills b ON b.id = r.bill_id JOIN users u ON u.id = r.refunded_by
      WHERE r.outlet_id = ? AND r.business_date BETWEEN ? AND ?${only.sql} ORDER BY r.id DESC`, outletId, from, to, ...only.params).toArray()
    .map(x => ({ billId: x.bill_id, billNumber: x.number, saleDate: x.sale_date, at: x.at, actorName: x.username, reason: x.reason,
      charges: { subtotal: x.subtotal, discount: x.discount, service: x.service, tax: x.tax, rounding: x.rounding, total: x.total } }))
}

type SalesScope = { range: { from: string; to: string }; only: Narrow }
/** The access, range, and narrowing every read of one outlet's sales checks first. */
function salesScope(sql: SqlStorage, userId: number, outletId: number, query: ReportQuery): SalesScope | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  const range = parseDateRange(query.from, query.to)
  if (!range) return BAD_RANGE
  const only = narrow(query)
  return only ? { range, only } : { error: 'ID shift atau kasir tidak valid.', status: 400 }
}

/** Sales of one outlet with the settled bills and paid voids behind them, optionally of one shift or cashier. Supervisors of the outlet and company admins. */
export function outletReport(sql: SqlStorage, userId: number, outletId: number, query: ReportQuery): OutletReport | RestoError {
  const scope = salesScope(sql, userId, outletId, query)
  if ('error' in scope) return scope
  const { range, only } = scope
  const outlet = sql.exec<Outlet>('SELECT id, code, name, timezone FROM resto_outlets WHERE id = ?', outletId).one()
  const voids = paidVoids(sql, outlet, range.from, range.to, only)
  return {
    ...range, outlet: { id: outlet.id, code: outlet.code, name: outlet.name }, totals: totals(sql, outlet, range.from, range.to, voids, only),
    ...billPage(sql, outletId, range.from, range.to, only, null),
    paidVoids: voids,
    refunds: refundList(sql, outletId, range.from, range.to, only),
  }
}

/** A later page of the outlet report's settled bills. */
export function outletTransactions(sql: SqlStorage, userId: number, outletId: number, query: ReportQuery): TransactionPage | RestoError {
  const scope = salesScope(sql, userId, outletId, query)
  if ('error' in scope) return scope
  const before = parseId(query.before)
  if (before === null) return { error: 'Kursor tidak valid.', status: 400 }
  return billPage(sql, outletId, scope.range.from, scope.range.to, scope.only, before)
}

type AuditRowSql = { id: number; at: string; outlet_id: number | null; code: string | null; username: string; entity: string; entity_id: string | null; action: string; reason: string | null; detail: string | null }
function auditRows(sql: SqlStorage, where: string, params: SqlStorageValue[], limit: number, before: number | null): AuditPage {
  const rows = sql.exec<AuditRowSql>(`SELECT a.id, a.at, a.outlet_id, o.code, u.username, a.entity, a.entity_id, a.action, a.reason, a.detail
    FROM resto_audit a JOIN users u ON u.id = a.actor_user_id LEFT JOIN resto_outlets o ON o.id = a.outlet_id
    WHERE ${where}${before === null ? '' : ' AND a.id < ?'} ORDER BY a.id DESC LIMIT ${limit + 1}`, ...params, ...(before === null ? [] : [before])).toArray()
  const page = rows.slice(0, limit)
  return {
    rows: page.map(r => ({ id: r.id, at: r.at, outletId: r.outlet_id, outletCode: r.code, actorName: r.username, entity: r.entity, entityId: r.entity_id, action: r.action, reason: r.reason, detail: r.detail })),
    nextBefore: rows.length > limit ? page.at(-1)!.id : null,
  }
}

/** The audit trail of one outlet, newest first. Supervisors of the outlet and company admins. */
export function outletAudit(sql: SqlStorage, userId: number, outletId: number, query: { limit?: string; before?: string }): AuditPage | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  const paging = parseAuditQuery(query.limit, query.before)
  return paging ? auditRows(sql, 'a.outlet_id = ?', [outletId], paging.limit, paging.before) : { error: 'Batas atau kursor tidak valid.', status: 400 }
}

/** The audit trail of the whole company (including company-level events), optionally one outlet. Company admins only. */
export function companyAudit(sql: SqlStorage, userId: number, companyId: number, query: { limit?: string; before?: string; outletId?: string }): AuditPage | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  const paging = parseAuditQuery(query.limit, query.before)
  const only = query.outletId === undefined ? null : parseId(query.outletId)
  if (!paging || (query.outletId !== undefined && only === null)) return { error: 'Batas, kursor, atau outlet tidak valid.', status: 400 }
  if (only !== null && !sql.exec('SELECT 1 FROM resto_outlets WHERE id = ? AND company_id = ?', only, companyId).toArray().length) return notFound
  return auditRows(sql, only === null ? 'a.company_id = ?' : 'a.company_id = ? AND a.outlet_id = ?', only === null ? [companyId] : [companyId, only], paging.limit, paging.before)
}

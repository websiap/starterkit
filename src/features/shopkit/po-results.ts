// Laporan PO (Durable Object only): a period's outcome per partner and product, computed from its paid orders. Selesai
// stores it (`shopkit_po_results`) so comparing periods reads no orders; a later refund or payment stores it again.
import { getSetting } from '@/features/settings/server'
import { poPhase } from './po'
import { MISSING, OFF, poListOn, rowOf, timed, type PoFailure, type PoRow } from './po-admin'
import type { PoAttention, PoDay, PoFigures, PoPeriodReport, PoReport, PoReportQuery } from './po-report'
import { addDays, dayIn, dayStart } from './report'
import type { Table } from './table-file'

const zone = (sql: SqlStorage) => getSetting(sql, 'shopkit.timezone') as string
type Result = {
  period_id: number; member_id: number; item_id: number; qty: number; paid: number; refunded: number
  /** Paid by the period's own deadline, also when refunded later. */
  on_time: number; revenue: number; discount: number
  /** Null when a paid piece has no cost. */
  cost: number | null
}
type Paid = { entry: number; qty: number; price: number; cost: number | null; refunded: number; paid_at: number | null; subtotal: number; off: number }

/** A period's results now. `days`: pieces paid per store day. `unpaid`: the expected value of what is not paid, null before the prices of closing are known. */
function compute(sql: SqlStorage, period: Pick<PoRow, 'id' | 'pay_until'>) {
  const timeZone = zone(sql)
  const orders = new Map<number, Paid[]>()
  for (const line of sql.exec<Paid>(`SELECT i.po_entry_id AS entry, i.qty, i.price, i.cost, o.payment_status = 'refunded' OR i.refund_amount IS NOT NULL AS refunded, o.paid_at, o.subtotal,
      o.discount - (SELECT coalesce(sum(d.amount), 0) FROM shopkit_order_discounts d WHERE d.order_id = o.id AND d.shipping = 1) AS off
    FROM shopkit_po_members m JOIN shopkit_po_entries e ON e.member_id = m.id JOIN shopkit_order_items i ON i.po_entry_id = e.id JOIN shopkit_orders o ON o.id = i.order_id
    WHERE m.period_id = ? AND o.payment_status IN ('paid', 'refund_requested', 'refund_rejected', 'refunded')`, period.id).toArray()) orders.set(line.entry, [...(orders.get(line.entry) ?? []), line])
  const results = new Map<string, Result>(), days = new Map<string, number>()
  let unpaid: number | null = 0, late = 0
  for (const e of sql.exec<{ id: number; member_id: number; item_id: number; qty: number; est_price: number | null; normal_price: number | null }>(`SELECT e.id, e.member_id, e.item_id, e.qty, e.est_price, e.normal_price
      FROM shopkit_po_members m JOIN shopkit_po_entries e ON e.member_id = m.id JOIN shopkit_po_items t ON t.id = e.item_id WHERE m.period_id = ? AND e.qty > 0 AND t.cancelled_at IS NULL ORDER BY e.id`, period.id).toArray()) {
    const key = `${e.member_id}:${e.item_id}`
    const r = results.get(key) ?? { period_id: period.id, member_id: e.member_id, item_id: e.item_id, qty: 0, paid: 0, refunded: 0, on_time: 0, revenue: 0, discount: 0, cost: 0 }
    results.set(key, r)
    r.qty += e.qty
    let paid = 0
    for (const line of orders.get(e.id) ?? []) {
      const day = line.paid_at === null ? null : dayIn(line.paid_at, timeZone), inTime = day !== null && period.pay_until !== null && day <= period.pay_until
      if (inTime) r.on_time += line.qty
      if (line.refunded) { r.refunded += line.qty; continue }
      const revenue = Math.round(line.price * line.qty * (line.subtotal > 0 ? (line.subtotal - line.off) / line.subtotal : 0))
      paid += line.qty
      r.revenue += revenue
      r.discount += Math.max(0, Math.max(e.normal_price ?? 0, line.price) * line.qty - revenue)
      r.cost = r.cost === null || line.cost === null ? null : r.cost + line.cost * line.qty
      if (day !== null) days.set(day, (days.get(day) ?? 0) + line.qty)
      if (!inTime) late += line.qty
    }
    r.paid += paid
    if (paid < e.qty) unpaid = unpaid === null || e.est_price === null ? null : unpaid + (e.qty - paid) * e.est_price
  }
  return { results: [...results.values()], days, late, unpaid }
}

/** At Selesai, and again when an order of a finished period changes. */
export function storePoResults(sql: SqlStorage, period: Pick<PoRow, 'id' | 'pay_until'>) {
  sql.exec('DELETE FROM shopkit_po_results WHERE period_id = ?', period.id)
  for (const r of compute(sql, period).results) sql.exec(`INSERT INTO shopkit_po_results (period_id, member_id, item_id, qty, paid, refunded, on_time, revenue, discount, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    r.period_id, r.member_id, r.item_id, r.qty, r.paid, r.refunded, r.on_time, r.revenue, r.discount, r.cost)
}

/** After an order was paid or refunded, or that was undone: its finished period counts again. */
export function refreshPoResults(sql: SqlStorage, orderId: number) {
  const period = sql.exec<{ id: number; pay_until: string | null }>(`SELECT p.id, p.pay_until FROM shopkit_order_items i JOIN shopkit_po_entries e ON e.id = i.po_entry_id
    JOIN shopkit_po_members m ON m.id = e.member_id JOIN shopkit_po_periods p ON p.id = m.period_id WHERE i.order_id = ? AND p.status = 'finished' LIMIT 1`, orderId).toArray()[0]
  if (period) storePoResults(sql, period)
}

type Member = { id: number; customer_id: number | null; customer: string | null; name: string; group_id: number | null; group_name: string; reduced: number }
type Item = { id: number; code: string; name: string; quota: number | null; max: number | null; cancelled: number; wanted: number }
const membersOf = (sql: SqlStorage, periods: number[]) => new Map(sql.exec<Member>(`SELECT m.id, m.customer_id, c.code AS customer, m.name, m.group_id, m.group_name, m.reduced FROM shopkit_po_members m
  LEFT JOIN shopkit_customers c ON c.id = m.customer_id WHERE m.period_id IN (SELECT value FROM json_each(?))`, JSON.stringify(periods)).toArray().map((m) => [m.id, m]))
const itemsOf = (sql: SqlStorage, periods: number[]) => new Map(sql.exec<Item>(`SELECT i.id, p.code, p.name, i.quota, i.max_per_partner AS max, i.cancelled_at IS NOT NULL AS cancelled,
  (SELECT coalesce(sum(wanted), 0) FROM shopkit_po_entries e WHERE e.item_id = i.id) AS wanted FROM shopkit_po_items i JOIN shopkit_products p ON p.id = i.product_id
  WHERE i.period_id IN (SELECT value FROM json_each(?)) ORDER BY i.period_id, i.position`, JSON.stringify(periods)).toArray().map((i) => [i.id, i]))
const partnerKey = (m: Member) => (m.customer_id === null ? `x:${m.name}` : String(m.customer_id))

function figuresOf(rows: Result[], costs: boolean): PoFigures {
  const sum = (key: 'qty' | 'paid' | 'refunded' | 'revenue' | 'discount') => rows.reduce((n, r) => n + r[key], 0)
  return {
    qty: sum('qty'), paid: sum('paid'), refunded: sum('refunded'), revenue: sum('revenue'), discount: sum('discount'),
    ...(costs ? { profit: { value: rows.reduce((n, r) => n + (r.cost === null ? 0 : r.revenue - r.cost), 0), partial: rows.some((r) => r.cost === null) } } : {}),
  }
}
function grouped<K>(rows: Result[], key: (r: Result) => K): Map<K, Result[]> {
  const map = new Map<K, Result[]>()
  for (const r of rows) { const k = key(r), list = map.get(k); if (list) list.push(r); else map.set(k, [r]) }
  return map
}
const unique = <T>(list: T[], key: (item: T) => unknown) => [...new Map(list.map((item) => [key(item), item])).values()]

/** The finished periods a query covers, with their stored results. */
function finished(sql: SqlStorage, query: PoReportQuery) {
  const timeZone = zone(sql)
  const periods = sql.exec<PoRow>(`SELECT * FROM shopkit_po_periods WHERE status = 'finished' AND closes_at >= ? AND closes_at < ? ORDER BY closes_at, id`,
    dayStart(query.from, timeZone), dayStart(addDays(query.to, 1), timeZone)).toArray()
  const ids = periods.map((p) => p.id)
  const members = membersOf(sql, ids), items = itemsOf(sql, ids)
  const all = sql.exec<Result>('SELECT * FROM shopkit_po_results WHERE period_id IN (SELECT value FROM json_each(?)) ORDER BY member_id, item_id', JSON.stringify(ids)).toArray()
  const rows = all.filter((r) => (query.group === null || members.get(r.member_id)!.group_id === query.group) && (query.product === null || items.get(r.item_id)!.code === query.product))
  return { timeZone, periods, members, items, all, rows }
}

/** Finished periods compared. Without `costs` it holds no profit. */
export function poReport(sql: SqlStorage, query: PoReportQuery, costs: boolean): PoReport | PoFailure {
  if (!poListOn(sql)) return OFF
  const { timeZone, periods, members, items, all, rows } = finished(sql, query)
  const byPeriod = grouped(rows, (r) => r.period_id)
  const partners = [...grouped(rows, (r) => partnerKey(members.get(r.member_id)!)).entries()].map(([key, mine]) => {
    const own = grouped(mine, (r) => r.period_id)
    const history = periods.filter((p) => own.has(p.id)).map((p) => {
      const list = own.get(p.id)!, { qty, paid, revenue } = figuresOf(list, false)
      return { code: p.code, name: p.name, qty, paid, onTime: list.reduce((n, r) => n + r.on_time, 0) >= qty, revenue }
    })
    const member = members.get(mine.at(-1)!.member_id)!
    return {
      key, customer: member.customer, name: member.name, figures: figuresOf(mine, costs), periods: history.length, onTime: history.filter((h) => h.onTime).length,
      reduced: query.product === null ? unique(mine, (r) => r.member_id).reduce((n, r) => n + members.get(r.member_id)!.reduced, 0) : null, history,
    }
  }).sort((a, b) => b.figures.revenue - a.figures.revenue || b.figures.qty - a.figures.qty)
  const seen = all.map((r) => members.get(r.member_id)!).filter((m) => m.group_id !== null)
  return {
    query, figures: figuresOf(rows, costs), partners,
    periods: periods.filter((p) => byPeriod.has(p.id)).map((p) => {
      const list = byPeriod.get(p.id)!, each = [...grouped(list, (r) => r.member_id).values()]
      return { code: p.code, name: p.name, closedOn: dayIn(p.closes_at!, timeZone), partners: each.length, payers: each.filter((l) => l.some((r) => r.paid > 0)).length, figures: figuresOf(list, costs) }
    }),
    running: sql.exec<PoRow>(`SELECT * FROM shopkit_po_periods WHERE status IN ('published', 'payment') ORDER BY closes_at`).toArray().filter((p) => poPhase(timed(p), Date.now()) !== 'scheduled').map(({ code, name }) => ({ code, name })),
    groups: unique(seen, (m) => m.group_id).map((m) => ({ id: m.group_id!, name: m.group_name })).sort((a, b) => a.name.localeCompare(b.name)),
    products: unique(all.map((r) => items.get(r.item_id)!), (i) => i.code).map(({ code, name }) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/** A period with a list to report on: open, closed, in payment, or finished. */
function reportable(sql: SqlStorage, code: string, now: number) {
  if (!poListOn(sql)) return OFF
  const row = rowOf(sql, code)
  if (!row) return MISSING
  const phase = poPhase(timed(row), now)
  return phase === 'draft' || phase === 'scheduled' || phase === 'cancelled' ? MISSING : { row, phase }
}

/** One period. A running one is provisional. Without `costs` it holds no profit. */
export function poPeriodReport(sql: SqlStorage, code: string, costs: boolean, now = Date.now()): PoPeriodReport | PoFailure {
  const at = reportable(sql, code, now)
  if ('error' in at) return at
  const { row, phase } = at, timeZone = zone(sql)
  const { results, days, late, unpaid } = compute(sql, row)
  const members = membersOf(sql, [row.id]), items = itemsOf(sql, [row.id])
  const byItem = grouped(results, (r) => r.item_id)
  const filled = new Map<string, number>()
  for (const e of sql.exec<{ at: number; n: number }>(`SELECT e.at, e.to_qty - e.from_qty AS n FROM shopkit_po_events e JOIN shopkit_po_members m ON m.id = e.member_id WHERE m.period_id = ? AND e.kind = 'qty'`, row.id).toArray()) {
    const day = dayIn(e.at, timeZone)
    filled.set(day, (filled.get(day) ?? 0) + e.n)
  }
  const list = (map: Map<string, number>): PoDay[] => [...map].map(([day, qty]) => ({ day, qty })).sort((a, b) => a.day.localeCompare(b.day))
  // Before the deadline an unpaid list is nothing to look at yet.
  const over = phase === 'finished' || (phase === 'payment' && row.pay_until !== null && dayIn(now, timeZone) > row.pay_until)
  return {
    period: { code: row.code, name: row.name, phase, opensAt: row.opens_at!, closesAt: row.closes_at!, payUntil: row.pay_until, finishedAt: row.finished_at, timeZone },
    provisional: phase !== 'finished', figures: figuresOf(results, costs), unpaidValue: unpaid,
    products: [...items.values()].map((i) => ({ code: i.code, name: i.name, quota: i.quota, wanted: i.wanted, cancelled: !!i.cancelled, figures: figuresOf(byItem.get(i.id) ?? [], costs) })),
    groups: [...grouped(results, (r) => members.get(r.member_id)!.group_name).entries()].map(([name, rows]) => ({ name, figures: figuresOf(rows, costs) })).sort((a, b) => b.figures.revenue - a.figures.revenue || b.figures.qty - a.figures.qty),
    filled: list(filled), paid: list(days), late, attention: attention(sql, row, results, members, items, over),
  }
}

/** Fixed rules, no predictions. */
function attention(sql: SqlStorage, row: PoRow, results: Result[], members: Map<number, Member>, items: Map<number, Item>, over: boolean): PoAttention[] {
  const found: PoAttention[] = []
  for (const w of sql.exec<{ member_id: number; item_id: number; qty: number; wanted: number }>(`SELECT e.member_id, e.item_id, sum(e.qty) AS qty, sum(e.wanted) AS wanted FROM shopkit_po_entries e
      JOIN shopkit_po_members m ON m.id = e.member_id WHERE m.period_id = ? GROUP BY e.member_id, e.item_id HAVING sum(e.wanted) > 0 ORDER BY sum(e.wanted) DESC`, row.id).toArray()) {
    const item = items.get(w.item_id)!
    const left = item.quota === null ? null : item.quota - results.reduce((n, r) => n + (r.item_id === w.item_id ? r.qty : 0), 0)
    if (!item.cancelled && item.max !== null && w.qty >= item.max && left !== 0) found.push({ kind: 'maximum', partner: members.get(w.member_id)!.name, product: item.name, wanted: w.wanted, max: item.max, left })
  }
  if (!over) return found
  for (const [memberId, mine] of grouped(results, (r) => r.member_id)) {
    const member = members.get(memberId)!, qty = mine.reduce((n, r) => n + r.qty - r.paid - r.refunded, 0)
    if (qty <= 0 || member.customer_id === null) continue
    const before = sql.exec<{ owed: number }>(`SELECT sum(r.qty - r.paid - r.refunded) AS owed FROM shopkit_po_members m JOIN shopkit_po_periods p ON p.id = m.period_id JOIN shopkit_po_results r ON r.member_id = m.id
      WHERE m.customer_id = ? AND p.id <> ? AND p.status = 'finished' AND p.closes_at <= ? GROUP BY m.id`, member.customer_id, row.id, row.closes_at).toArray()
    const times = 1 + before.filter((b) => b.owed > 0).length
    if (times > 1) found.push({ kind: 'unpaid', partner: member.name, customer: member.customer, qty, times, periods: before.length + 1 })
  }
  const unsold = results.reduce((n, r) => n + r.qty - r.paid, 0)
  if (unsold > 0) found.push({ kind: 'unsold', qty: unsold })
  return found
}

/** Either report as a file: a row per partner and product. `source`: one period's code, or a query over finished ones. */
export function poReportTable(sql: SqlStorage, source: string | PoReportQuery, costs: boolean): { table: Table } | PoFailure {
  if (!poListOn(sql)) return OFF
  let data: { periods: PoRow[]; members: Map<number, Member>; items: Map<number, Item>; rows: Result[] }
  if (typeof source === 'string') {
    const at = reportable(sql, source, Date.now())
    if ('error' in at) return at
    data = { periods: [at.row], members: membersOf(sql, [at.row.id]), items: itemsOf(sql, [at.row.id]), rows: compute(sql, at.row).results }
  } else data = finished(sql, source)
  const periods = new Map(data.periods.map((p) => [p.id, p]))
  return { table: {
    header: ['Periode', 'Kode', 'Reseller', 'Kode Pelanggan', 'Grup', 'Produk', 'Komitmen', 'Dibayar', 'Direfund', 'Dibayar Tepat Waktu', 'Omzet', 'Diskon', ...(costs ? ['Harga Modal', 'Laba Kotor'] : [])],
    rows: data.rows.map((r) => {
      const p = periods.get(r.period_id)!, m = data.members.get(r.member_id)!
      return [p.name, p.code, m.name, m.customer ?? '', m.group_name, data.items.get(r.item_id)!.name, r.qty, r.paid, r.refunded, r.on_time, r.revenue, r.discount, ...(costs ? [r.cost, r.cost === null ? null : r.revenue - r.cost] : [])]
    }),
  } }
}

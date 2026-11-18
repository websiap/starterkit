// Dashboards and reports (SPEC: "Organizer dashboard", "Event dashboard", "Laporan"). Runs inside the Durable Object;
// reads only. Sales count on the local day they were paid or completed (in each event's time zone); refunds are
// counted with the sale they return.
import { getSetting } from '@/features/settings/read'
import {
  EVENT_REPORTS, EVENT_STATUS_LABELS, ORGANIZER_REPORTS, describePromo, type DiscountScope, type DiscountType,
  type DashboardPeriod, type EventPeriod, type EventReportId, type EventStats, type OrganizerDashboard, type OrganizerReportId,
  type RecentOrder, type Report, type ReportColumn, type ReportRange, type ReportValue, type SalesPoint, type SalesTotals, type UpcomingDate,
} from './contract'
import { toCsv } from './csv'
import { duitkuReady } from './duitku'
import { formatDay, formatTime } from './format'
import { ATTENDING, HOLDS, LISTED, SOLD, SOLD_AT, STATUS_NOW, localDay } from './holds'
import { dayValue, fromUtc, isTimezone, type Timezone } from './recurrence'

const DAY_MS = 86_400_000
const addDays = (day: string, days: number) => new Date(dayValue(day) + days * DAY_MS).toISOString().slice(0, 10)
const span = (from: string, to: string) => Math.round((dayValue(to) - dayValue(from)) / DAY_MS) + 1
const minDay = (a: string, b: string) => (a < b ? a : b)
const maxDay = (a: string, b: string) => (a > b ? a : b)

export type DayRange = { from: string; to: string }

/** The period and the one before it, as local days. "Tahun ini" compares with last year up to the same day. */
export function dashboardRanges(period: DashboardPeriod, today: string): { current: DayRange; previous: DayRange } {
  if (period === 'tahun-ini') {
    const year = Number(today.slice(0, 4))
    const sameDay = `${year - 1}${today.slice(4)}`
    return { current: { from: `${year}-01-01`, to: today }, previous: { from: `${year - 1}-01-01`, to: Number.isNaN(dayValue(sameDay)) ? `${year - 1}-02-28` : sameDay } }
  }
  const days = { 'hari-ini': 1, '7-hari': 7, '30-hari': 30, '90-hari': 90 }[period]
  return { current: { from: addDays(today, 1 - days), to: today }, previous: { from: addDays(today, 1 - 2 * days), to: addDays(today, -days) } }
}

/**
 * An event's period: "Seluruh acara" runs from its first sale (or creation) to its last sale or date, at most today;
 * "N hari pertama" from the first sale; "N hari terakhir" up to today, compared with the N days before.
 */
export function eventRanges(period: EventPeriod, today: string, first: string, last: string): { current: DayRange; previous: DayRange | null } {
  if (period === 'semua') return { current: { from: first, to: maxDay(first, minDay(today, last)) }, previous: null }
  const days = Number(period.split('-')[1])
  if (period.startsWith('awal')) return { current: { from: first, to: maxDay(first, minDay(today, addDays(first, days - 1))) }, previous: null }
  return { current: { from: addDays(today, 1 - days), to: today }, previous: { from: addDays(today, 1 - 2 * days), to: addDays(today, -days) } }
}

/** Orders `o` joined to their event `e`, narrowed to one event or date. Values for the `?`s, in order. */
type Scope = { eventId?: number; dateId?: number }
function scopeWhere(scope: Scope, params: SqlStorageValue[]) {
  let where = ''
  if (scope.eventId !== undefined) { where += ' AND o.event_id = ?'; params.push(scope.eventId) }
  if (scope.dateId !== undefined) { where += ' AND o.date_id = ?'; params.push(scope.dateId) }
  return where
}

const TICKETS = `(SELECT COALESCE(SUM(i.quantity), 0) FROM event_order_items i WHERE i.order_id = o.id AND i.kind = 'ticket')`

function salesTotals(sql: SqlStorage, scope: Scope, range: DayRange): SalesTotals {
  const params: SqlStorageValue[] = [range.from, range.to]
  return sql.exec<SalesTotals>(`SELECT COALESCE(SUM(o.total), 0) AS gross, count(*) AS orders, COALESCE(SUM(${TICKETS}), 0) AS tickets,
      COALESCE(SUM((SELECT count(*) FROM event_attendees a WHERE a.order_id = o.id AND a.status = 'active')), 0) AS attendees,
      COALESCE(SUM(o.tax), 0) AS tax, COALESCE(SUM(o.fee), 0) AS fee, COALESCE(SUM(o.refunded), 0) AS refunded
    FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD} AND ${localDay(SOLD_AT)} BETWEEN ? AND ?${scopeWhere(scope, params)}`, ...params).one()
}

/** Longer than this, the chart shows weeks. */
const MAX_DAILY_BARS = 92
const monday = (day: string) => addDays(day, -((new Date(dayValue(day)).getUTCDay() + 6) % 7))

/** Sales per local day, or per week (keyed by its Monday) when the period is long; every bar present, empty ones as 0. */
function salesSeries(sql: SqlStorage, scope: Scope, range: DayRange): { bucket: 'day' | 'week'; series: SalesPoint[] } {
  const params: SqlStorageValue[] = [range.from, range.to]
  const rows = sql.exec<SalesPoint>(`SELECT ${localDay(SOLD_AT)} AS day, SUM(o.total) AS gross, count(*) AS orders
    FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD} AND ${localDay(SOLD_AT)} BETWEEN ? AND ?${scopeWhere(scope, params)} GROUP BY day`, ...params).toArray()
  const bucket = span(range.from, range.to) > MAX_DAILY_BARS ? 'week' : 'day'
  const key = bucket === 'week' ? monday : (day: string) => day
  const points = new Map<string, SalesPoint>()
  for (let day = key(range.from); day <= range.to; day = addDays(day, bucket === 'week' ? 7 : 1)) points.set(day, { day, gross: 0, orders: 0 })
  for (const row of rows) {
    const point = points.get(key(row.day))
    if (point) { point.gross += row.gross; point.orders += row.orders }
  }
  return { bucket, series: [...points.values()] }
}

function recentOrders(sql: SqlStorage, eventId?: number): RecentOrder[] {
  const params: SqlStorageValue[] = []
  return sql.exec<RecentOrder>(`SELECT o.id, o.code, o.name, ${STATUS_NOW} AS status, o.total, o.created_at, o.event_id, e.title AS event_title,
      (SELECT COALESCE(SUM(i.quantity), 0) FROM event_order_items i WHERE i.order_id = o.id) AS units
    FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${LISTED}${scopeWhere({ eventId }, params)} ORDER BY o.created_at DESC, o.id DESC LIMIT 8`, ...params).toArray()
}

/** The time zone most events use: the organizer's days for dashboards and reports across events. */
function organizerTimezone(sql: SqlStorage): Timezone {
  const zone = sql.exec<{ timezone: string }>(`SELECT timezone FROM events WHERE status != 'archived' GROUP BY timezone ORDER BY count(*) DESC, timezone LIMIT 1`).toArray()[0]?.timezone
  return isTimezone(zone) ? zone : 'Asia/Jakarta'
}

/** `/app`: KPIs for the period against the one before, the sales chart, the next dates, and the latest orders. */
export function organizerDashboard(sql: SqlStorage, env: object, period: DashboardPeriod, now = new Date().toISOString()): OrganizerDashboard {
  const timezone = organizerTimezone(sql)
  const { current, previous } = dashboardRanges(period, fromUtc(now, timezone).day)
  const upcoming = sql.exec<UpcomingDate>(`SELECT e.id AS event_id, e.title, e.status, e.timezone, d.id AS date_id, d.starts_at, d.label, d.capacity,
      (SELECT COALESCE(SUM(i.quantity - i.cancelled), 0) FROM event_orders o JOIN event_order_items i ON i.order_id = o.id WHERE o.date_id = d.id AND i.kind = 'ticket' AND ${HOLDS}) AS sold
    FROM event_dates d JOIN events e ON e.id = d.event_id WHERE d.status = 'active' AND e.status != 'archived' AND d.ends_at >= ? ORDER BY d.starts_at, d.id LIMIT 6`, now, now).toArray()
  return {
    timezone, from: current.from, to: current.to,
    current: salesTotals(sql, {}, current), previous: salesTotals(sql, {}, previous), ...salesSeries(sql, {}, current),
    has_events: sql.exec('SELECT 1 FROM events LIMIT 1').toArray().length > 0,
    setup: {
      profile: !!(getSetting(sql, 'event.organizerAbout') || getSetting(sql, 'event.organizerContact')),
      payments: duitkuReady(sql, env) || !!getSetting(sql, 'event.transferInstructions'),
    },
    upcoming, recent: recentOrders(sql),
  }
}

/** The event dashboard's numbers (or one date's, with `dateId`). Null when the event does not exist. */
export function eventStats(sql: SqlStorage, eventId: number, period: EventPeriod, dateId: number | null, now = new Date().toISOString()): EventStats | null {
  const event = sql.exec<{ timezone: Timezone; created_at: string }>('SELECT timezone, created_at FROM events WHERE id = ?', eventId).toArray()[0]
  if (!event) return null
  const scope: Scope = dateId === null ? { eventId } : { eventId, dateId }
  const params: SqlStorageValue[] = []
  const where = scopeWhere(scope, params)
  const bounds = sql.exec<{ first: string | null; last: string | null }>(`SELECT min(${localDay(SOLD_AT)}) AS first, max(${localDay(SOLD_AT)}) AS last
    FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD}${where}`, ...params).one()
  const lastDate = sql.exec<{ last: string | null }>(`SELECT max(${localDay('d.ends_at')}) AS last FROM event_dates d JOIN events e ON e.id = d.event_id
    WHERE d.event_id = ? AND d.status = 'active'${dateId === null ? '' : ' AND d.id = ?'}`, ...(dateId === null ? [eventId] : [eventId, dateId])).one().last
  const today = fromUtc(now, event.timezone).day
  const first = bounds.first ?? minDay(today, fromUtc(event.created_at, event.timezone).day)
  const { current, previous } = eventRanges(period, today, first, maxDay(bounds.last ?? first, lastDate ?? first))
  const checkinParams: SqlStorageValue[] = [eventId]
  if (dateId !== null) checkinParams.push(dateId)
  const checkin = sql.exec<{ attendees: number; checked_in: number }>(`SELECT count(*) AS attendees,
      COALESCE(SUM(EXISTS (SELECT 1 FROM event_checkins c WHERE c.attendee_id = a.id AND c.action = 'in')), 0) AS checked_in
    FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.event_id = ?${dateId === null ? '' : ' AND a.date_id = ?'} AND ${ATTENDING}`, ...checkinParams).one()
  return {
    from: current.from, to: current.to,
    current: salesTotals(sql, scope, current), previous: previous ? salesTotals(sql, scope, previous) : null, ...salesSeries(sql, scope, current),
    recent: dateId === null ? recentOrders(sql, eventId) : [], checkin,
  }
}

// Reports ---------------------------------------------------------------------------------------------------------

const col = (key: string, label: string, type: ReportColumn['type'] = 'number'): ReportColumn => ({ key, label, type })
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null)

/** Sums the numeric columns (not percents, which are worked out from their parts by `finish`). */
function sumRows(columns: ReportColumn[], rows: Record<string, ReportValue>[], label: string): Record<string, ReportValue> {
  const total: Record<string, ReportValue> = { [columns[0]!.key]: label }
  for (const column of columns.slice(1)) {
    total[column.key] = column.type === 'number' || column.type === 'money' ? rows.reduce((sum, row) => sum + (Number(row[column.key]) || 0), 0) : null
  }
  return total
}

/** `AND <local day of column> BETWEEN …` for the range's set ends. */
function rangeWhere(column: string, range: ReportRange, params: SqlStorageValue[]) {
  let where = ''
  if (range.from) { where += ` AND ${localDay(column)} >= ?`; params.push(range.from) }
  if (range.to) { where += ` AND ${localDay(column)} <= ?`; params.push(range.to) }
  return where
}

type DayRow = { day: string; orders: number; tickets: number; gross: number; discount: number; tax: number; fee: number; refunded: number }

/** Sales per day of payment, newest first: one event's, or every event's. */
function dailySales(sql: SqlStorage, range: ReportRange, eventId?: number): Omit<Report, 'title' | 'description'> {
  const params: SqlStorageValue[] = []
  const where = rangeWhere(SOLD_AT, range, params) + scopeWhere({ eventId }, params)
  const rows = sql.exec<DayRow>(`SELECT ${localDay(SOLD_AT)} AS day, count(*) AS orders, SUM(${TICKETS}) AS tickets, SUM(o.total) AS gross,
      SUM(o.discount) AS discount, SUM(o.tax) AS tax, SUM(o.fee) AS fee, SUM(o.refunded) AS refunded
    FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD}${where} GROUP BY day ORDER BY day DESC`, ...params).toArray()
  const columns = [col('day', 'Tanggal', 'text'), col('orders', 'Pesanan'), col('tickets', 'Tiket'), col('gross', 'Penjualan kotor', 'money'), col('discount', 'Diskon', 'money'),
    col('tax', 'Pajak', 'money'), col('fee', 'Biaya', 'money'), col('refunded', 'Refund', 'money'), col('net', 'Setelah refund', 'money')]
  const items = rows.map((row) => ({ ...row, net: row.gross - row.refunded }))
  return { columns, rows: items, total: items.length ? sumRows(columns, items, 'Total') : null }
}

type DateSummaryRow = { title: string; timezone: Timezone; starts_at: string; label: string | null; status: string; capacity: number | null
  sold: number; orders: number; sales: number; attendees: number; checked_in: number }

/** Per date (by its local start day): sales, held units, attendees, and how many came in. */
function dateSummaries(sql: SqlStorage, range: ReportRange, eventId: number | undefined, now: string): DateSummaryRow[] {
  const params: SqlStorageValue[] = [now]
  let where = rangeWhere('d.starts_at', range, params)
  if (eventId !== undefined) { where += ' AND d.event_id = ?'; params.push(eventId) } else where += ` AND d.status = 'active'`
  return sql.exec<DateSummaryRow>(`SELECT e.title, e.timezone, d.starts_at, d.label, d.status, d.capacity,
      (SELECT COALESCE(SUM(i.quantity - i.cancelled), 0) FROM event_orders o JOIN event_order_items i ON i.order_id = o.id WHERE o.date_id = d.id AND i.kind = 'ticket' AND ${HOLDS}) AS sold,
      (SELECT count(*) FROM event_orders o WHERE o.date_id = d.id AND ${SOLD}) AS orders,
      (SELECT COALESCE(SUM(o.total - o.refunded), 0) FROM event_orders o WHERE o.date_id = d.id AND ${SOLD}) AS sales,
      (SELECT count(*) FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.date_id = d.id AND ${ATTENDING}) AS attendees,
      (SELECT count(*) FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.date_id = d.id AND ${ATTENDING}
        AND EXISTS (SELECT 1 FROM event_checkins c WHERE c.attendee_id = a.id AND c.action = 'in')) AS checked_in
    FROM event_dates d JOIN events e ON e.id = d.event_id WHERE 1 = 1${where} ORDER BY d.starts_at, d.id`, ...params).toArray()
}

const dateText = (row: { starts_at: string; label: string | null; timezone: Timezone }) =>
  `${formatDay(row.starts_at, row.timezone)} ${formatTime(row.starts_at, row.timezone)}${row.label ? ` · ${row.label}` : ''}`

function eventReportBody(sql: SqlStorage, id: EventReportId, eventId: number, range: ReportRange, now: string): Omit<Report, 'title' | 'description'> {
  if (id === 'harian') return dailySales(sql, range, eventId)
  if (id === 'promo') {
    const params: SqlStorageValue[] = []
    const where = rangeWhere(SOLD_AT, range, params)
    params.push(eventId)
    const rows = sql.exec<{ code: string; discount_type: DiscountType; discount_scope: DiscountScope; amount: number; ticket_type_ids: string | null; orders: number; discount: number; sales: number }>(`SELECT p.code,
        p.discount_type, p.discount_scope, p.amount, p.ticket_type_ids, count(s.id) AS orders, COALESCE(SUM(s.discount), 0) AS discount, COALESCE(SUM(s.total), 0) AS sales
      FROM event_promo_codes p LEFT JOIN (SELECT o.* FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD}${where}) s ON s.promo_code_id = p.id
      WHERE p.event_id = ? GROUP BY p.id ORDER BY orders DESC, p.code`, ...params).toArray()
    const columns = [col('code', 'Kode', 'text'), col('kind', 'Jenis', 'text'), col('orders', 'Pesanan'), col('discount', 'Diskon', 'money'), col('sales', 'Penjualan', 'money')]
    const items = rows.map((row) => ({ code: row.code, kind: describePromo({ ...row, ticket_type_ids: null }), orders: row.orders, discount: row.discount, sales: row.sales }))
    return { columns, rows: items, total: items.length ? sumRows(columns, items, 'Total') : null }
  }
  if (id === 'tiket') {
    const params: SqlStorageValue[] = []
    const where = rangeWhere(SOLD_AT, range, params)
    params.push(eventId)
    const rows = sql.exec<{ name: string; kind: string; units: number; orders: number; sales: number; discount: number; tax: number; fee: number }>(`SELECT t.name, t.kind,
        COALESCE(SUM(s.quantity), 0) AS units, count(DISTINCT s.order_id) AS orders, COALESCE(SUM(s.unit_price * s.quantity), 0) AS sales,
        COALESCE(SUM(s.discount), 0) AS discount, COALESCE(SUM(s.tax), 0) AS tax, COALESCE(SUM(s.fee), 0) AS fee
      FROM event_ticket_types t
      JOIN event_ticket_categories c ON c.id = t.category_id
      LEFT JOIN (SELECT i.* FROM event_order_items i JOIN event_orders o ON o.id = i.order_id JOIN events e ON e.id = o.event_id WHERE ${SOLD}${where}) s ON s.ticket_type_id = t.id
      WHERE t.event_id = ? GROUP BY t.id ORDER BY c.sort, t.sort, t.id`, ...params).toArray()
    const columns = [col('name', 'Tiket', 'text'), col('kind', 'Jenis', 'text'), col('units', 'Terjual'), col('orders', 'Pesanan'), col('sales', 'Penjualan', 'money'),
      col('discount', 'Diskon', 'money'), col('tax', 'Pajak', 'money'), col('fee', 'Biaya', 'money'), col('total', 'Total', 'money')]
    const items = rows.map((row) => ({ ...row, kind: row.kind === 'product' ? 'Produk' : 'Tiket', total: row.sales - row.discount + row.tax + row.fee }))
    const total = items.length ? sumRows(columns, items, 'Total') : null
    if (total) total.orders = null // an order can hold several tickets: their sum would count it more than once
    return { columns, rows: items, total }
  }
  const rows = dateSummaries(sql, range, eventId, now)
  const columns = [col('date', 'Jadwal', 'text'), col('status', 'Status', 'text'), col('capacity', 'Kapasitas'), col('sold', 'Terjual'), col('orders', 'Pesanan'),
    col('sales', 'Penjualan bersih', 'money'), col('attendees', 'Peserta'), col('checked_in', 'Check-in'), col('rate', 'Kehadiran', 'percent')]
  const items = rows.map((row) => ({ date: dateText(row), status: row.status === 'cancelled' ? 'Dibatalkan' : 'Aktif', capacity: row.capacity, sold: row.sold, orders: row.orders,
    sales: row.sales, attendees: row.attendees, checked_in: row.checked_in, rate: ratio(row.checked_in, row.attendees) }))
  const total = items.length ? sumRows(columns, items, 'Total') : null
  if (total) { total.capacity = null; total.rate = ratio(Number(total.checked_in), Number(total.attendees)) }
  return { columns, rows: items, total }
}

function organizerReportBody(sql: SqlStorage, id: OrganizerReportId, range: ReportRange, now: string): Omit<Report, 'title' | 'description'> {
  if (id === 'pendapatan') return dailySales(sql, range)
  if (id === 'pajak') {
    const params: SqlStorageValue[] = []
    const where = rangeWhere(SOLD_AT, range, params)
    const rows = sql.exec<{ name: string; kind: string; orders: number; amount: number }>(`SELECT c.name, c.kind, count(DISTINCT o.id) AS orders, SUM(c.amount) AS amount
      FROM event_order_item_charges c JOIN event_order_items i ON i.id = c.order_item_id JOIN event_orders o ON o.id = i.order_id JOIN events e ON e.id = o.event_id
      WHERE ${SOLD}${where} GROUP BY c.kind, c.name ORDER BY c.kind DESC, c.name COLLATE NOCASE`, ...params).toArray()
    const columns = [col('name', 'Nama', 'text'), col('kind', 'Jenis', 'text'), col('orders', 'Pesanan'), col('amount', 'Jumlah', 'money')]
    const items = rows.map((row) => ({ ...row, kind: row.kind === 'tax' ? 'Pajak' : 'Biaya' }))
    const total = items.length ? sumRows(columns, items, 'Total') : null
    if (total) total.orders = null
    return { columns, rows: items, total }
  }
  if (id === 'checkin') {
    const rows = dateSummaries(sql, range, undefined, now)
    const columns = [col('event', 'Acara', 'text'), col('date', 'Jadwal', 'text'), col('attendees', 'Peserta'), col('checked_in', 'Check-in'), col('absent', 'Belum hadir'),
      col('rate', 'Kehadiran', 'percent')]
    const items = rows.map((row) => ({ event: row.title, date: dateText(row), attendees: row.attendees, checked_in: row.checked_in,
      absent: row.attendees - row.checked_in, rate: ratio(row.checked_in, row.attendees) }))
    const total = items.length ? sumRows(columns, items, 'Total') : null
    if (total) { total.date = null; total.rate = ratio(Number(total.checked_in), Number(total.attendees)) }
    return { columns, rows: items, total }
  }
  const params: SqlStorageValue[] = []
  const where = rangeWhere(SOLD_AT, range, params)
  const bounded = range.from !== null || range.to !== null
  const rows = sql.exec<{ title: string; status: keyof typeof EVENT_STATUS_LABELS; orders: number | null; tickets: number | null; gross: number | null; refunded: number | null
    attendees: number; checked_in: number }>(`SELECT e.title, e.status, s.orders, s.tickets, s.gross, s.refunded,
      (SELECT count(*) FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.event_id = e.id AND ${ATTENDING}) AS attendees,
      (SELECT count(*) FROM event_attendees a JOIN event_orders o ON o.id = a.order_id WHERE a.event_id = e.id AND ${ATTENDING}
        AND EXISTS (SELECT 1 FROM event_checkins c WHERE c.attendee_id = a.id AND c.action = 'in')) AS checked_in
    FROM events e LEFT JOIN (SELECT o.event_id, count(*) AS orders, SUM(${TICKETS}) AS tickets, SUM(o.total) AS gross, SUM(o.refunded) AS refunded
      FROM event_orders o JOIN events e ON e.id = o.event_id WHERE ${SOLD}${where} GROUP BY o.event_id) s ON s.event_id = e.id
    ${bounded ? 'WHERE s.orders IS NOT NULL' : ''} ORDER BY COALESCE(s.gross, 0) DESC, e.title COLLATE NOCASE`, ...params).toArray()
  const columns = [col('title', 'Acara', 'text'), col('status', 'Status', 'text'), col('orders', 'Pesanan'), col('tickets', 'Tiket'), col('gross', 'Penjualan kotor', 'money'),
    col('refunded', 'Refund', 'money'), col('net', 'Setelah refund', 'money'), col('attendees', 'Peserta'), col('checked_in', 'Check-in'), col('rate', 'Kehadiran', 'percent')]
  const items = rows.map((row) => ({ title: row.title, status: EVENT_STATUS_LABELS[row.status], orders: row.orders ?? 0, tickets: row.tickets ?? 0, gross: row.gross ?? 0,
    refunded: row.refunded ?? 0, net: (row.gross ?? 0) - (row.refunded ?? 0), attendees: row.attendees, checked_in: row.checked_in, rate: ratio(row.checked_in, row.attendees) }))
  const total = items.length ? sumRows(columns, items, 'Total') : null
  if (total) total.rate = ratio(Number(total.checked_in), Number(total.attendees))
  return { columns, rows: items, total }
}

/** One event's report. Null when the event does not exist. */
export function eventReport(sql: SqlStorage, eventId: number, id: EventReportId, range: ReportRange, now = new Date().toISOString()): Report | null {
  if (!sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length) return null
  return { ...EVENT_REPORTS[id], ...eventReportBody(sql, id, eventId, range, now) }
}

export function organizerReport(sql: SqlStorage, id: OrganizerReportId, range: ReportRange, now = new Date().toISOString()): Report {
  return { ...ORGANIZER_REPORTS[id], ...organizerReportBody(sql, id, range, now) }
}

/** A report as CSV: money as whole rupiah, percents as numbers with "(%)" in the header, the total row last. */
export function reportCsv(report: Report): string {
  const value = (column: ReportColumn, v: ReportValue) => column.type === 'percent' ? (v === null ? null : Math.round(Number(v) * 1000) / 10) : v
  return toCsv([
    report.columns.map((c) => (c.type === 'percent' ? `${c.label} (%)` : c.type === 'money' ? `${c.label} (Rp)` : c.label)),
    ...report.rows.map((row) => report.columns.map((c) => value(c, row[c.key] ?? null))),
    ...(report.total ? [report.columns.map((c) => value(c, report.total![c.key] ?? null))] : []),
  ])
}

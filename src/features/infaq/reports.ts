import type { Flow, TxRow, TxStatus } from './payments';
import { type Sql, clampInt, now, placeholders, wibDay, wibDayStart, wibString } from './sql';

/** Paid, real (non-voucher) money: the only rows that count toward totals. */
const REAL_PAID = "status = 'paid' AND flow != 'voucher'";
/** Payments a reader actually attempted (voucher tests excluded). */
const REAL = "flow != 'voucher'";

export interface Range {
  /** Inclusive epoch ms. */
  from?: number;
  /** Exclusive epoch ms. */
  to?: number;
}

function rangeWhere(r: Range, col = 'created_at'): { w: string; args: number[] } {
  const parts: string[] = [];
  const args: number[] = [];
  if (r.from !== undefined) {
    parts.push(`${col} >= ?`);
    args.push(r.from);
  }
  if (r.to !== undefined) {
    parts.push(`${col} < ?`);
    args.push(r.to);
  }
  return { w: parts.length ? ` AND ${parts.join(' AND ')}` : '', args };
}

export interface Summary {
  paidSum: number;
  paidCount: number;
  attempts: number;
  conversion: number | null;
  avgPaid: number | null;
  medianPaid: number | null;
}

export function summary(sql: Sql, r: Range = {}): Summary {
  const { w, args } = rangeWhere(r);
  const s = sql
    .exec<{ paid_sum: number | null; paid_count: number; attempts: number }>(
      `SELECT sum(CASE WHEN status = 'paid' THEN amount END) AS paid_sum,
              sum(status = 'paid') AS paid_count, count(*) AS attempts
       FROM transactions WHERE ${REAL}${w}`,
      ...args
    )
    .one();
  const paidCount = s.paid_count ?? 0;
  let medianPaid: number | null = null;
  if (paidCount > 0) {
    medianPaid = sql
      .exec<{ amount: number }>(`SELECT amount FROM transactions WHERE ${REAL_PAID}${w} ORDER BY amount LIMIT 1 OFFSET ?`, ...args, Math.floor((paidCount - 1) / 2))
      .one().amount;
  }
  return {
    paidSum: s.paid_sum ?? 0,
    paidCount,
    attempts: s.attempts,
    conversion: s.attempts ? paidCount / s.attempts : null,
    avgPaid: paidCount ? Math.round((s.paid_sum ?? 0) / paidCount) : null,
    medianPaid,
  };
}

export interface MonthPoint {
  month: string; // YYYY-MM (WIB)
  paidSum: number;
  paidCount: number;
  attempts: number;
}

/** Per-month totals in WIB. Months with no transactions inside the span are filled with zeros. */
export function monthly(sql: Sql, r: Range = {}): MonthPoint[] {
  const { w, args } = rangeWhere(r);
  const rows = sql
    .exec<{ m: string; paid_sum: number | null; paid_count: number; attempts: number }>(
      `SELECT strftime('%Y-%m', created_at / 1000 + 7 * 3600, 'unixepoch') AS m,
              sum(CASE WHEN status = 'paid' THEN amount END) AS paid_sum, sum(status = 'paid') AS paid_count, count(*) AS attempts
       FROM transactions WHERE ${REAL}${w} GROUP BY m ORDER BY m`,
      ...args
    )
    .toArray();
  if (rows.length === 0) return [];
  const byMonth = new Map(rows.map((x) => [x.m, x]));
  const out: MonthPoint[] = [];
  let [y, mo] = rows[0]!.m.split('-').map(Number) as [number, number];
  const last = rows[rows.length - 1]!.m;
  for (;;) {
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    const x = byMonth.get(key);
    out.push({ month: key, paidSum: x?.paid_sum ?? 0, paidCount: x?.paid_count ?? 0, attempts: x?.attempts ?? 0 });
    if (key === last) break;
    mo++;
    if (mo > 12) {
      mo = 1;
      y++;
    }
  }
  return out;
}

export interface DayPoint {
  day: string;
  paidSum: number;
  paidCount: number;
}

export function daily(sql: Sql, days: number, at = now()): DayPoint[] {
  const today = wibDay(at);
  const from = wibDayStart(today) - (days - 1) * 86_400_000;
  const rows = sql
    .exec<{ d: string; paid_sum: number; paid_count: number }>(
      `SELECT strftime('%Y-%m-%d', created_at / 1000 + 7 * 3600, 'unixepoch') AS d, sum(amount) AS paid_sum, count(*) AS paid_count
       FROM transactions WHERE ${REAL_PAID} AND created_at >= ? GROUP BY d`,
      from
    )
    .toArray();
  const by = new Map(rows.map((x) => [x.d, x]));
  return Array.from({ length: days }, (_, i) => {
    const d = wibDay(from + i * 86_400_000 + 3_600_000);
    const x = by.get(d);
    return { day: d, paidSum: x?.paid_sum ?? 0, paidCount: x?.paid_count ?? 0 };
  });
}

export interface MethodStat {
  flow: Flow;
  attempts: number;
  paidCount: number;
  paidSum: number;
}

export function byMethod(sql: Sql, r: Range = {}): MethodStat[] {
  const { w, args } = rangeWhere(r);
  return sql
    .exec<{ flow: Flow; attempts: number; paid_count: number; paid_sum: number | null }>(
      `SELECT flow, count(*) AS attempts, sum(status = 'paid') AS paid_count, sum(CASE WHEN status = 'paid' THEN amount END) AS paid_sum
       FROM transactions WHERE ${REAL}${w} GROUP BY flow ORDER BY paid_sum DESC`,
      ...args
    )
    .toArray()
    .map((x) => ({ flow: x.flow, attempts: x.attempts, paidCount: x.paid_count, paidSum: x.paid_sum ?? 0 }));
}

export function byAmount(sql: Sql, r: Range = {}): { amount: number; count: number }[] {
  const { w, args } = rangeWhere(r);
  return sql
    .exec<{ amount: number; count: number }>(
      `SELECT amount, count(*) AS count FROM transactions WHERE ${REAL_PAID}${w} GROUP BY amount ORDER BY count DESC, amount LIMIT 12`,
      ...args
    )
    .toArray();
}

export interface LinkStat {
  linkId: string | null;
  title: string;
  targetUrl: string;
  paidCount: number;
  paidSum: number;
}

/** Top sources of infaq. Unlinked payments group by their target URL. */
export function topLinks(sql: Sql, r: Range = {}, limit = 10): LinkStat[] {
  const { w, args } = rangeWhere(r, 't.created_at');
  return sql
    .exec<{ link_id: string | null; title: string | null; target_url: string; paid_count: number; paid_sum: number }>(
      `SELECT t.link_id, l.title, t.target_url, count(*) AS paid_count, sum(t.amount) AS paid_sum
       FROM transactions t LEFT JOIN links l ON l.id = t.link_id
       WHERE t.status = 'paid' AND t.flow != 'voucher'${w}
       GROUP BY COALESCE(t.link_id, t.target_url) ORDER BY paid_sum DESC LIMIT ?`,
      ...args,
      limit
    )
    .toArray()
    .map((x) => ({ linkId: x.link_id, title: x.title ?? '', targetUrl: x.target_url, paidCount: x.paid_count, paidSum: x.paid_sum }));
}

// ---------- Transaction list ----------

export interface TxFilter extends Range {
  status?: TxStatus[];
  flow?: Flow[];
  linkId?: string | null; // '' = without link
  /** Archived transactions are left out unless this is set. */
  includeArchived?: boolean;
  q?: string;
  minAmount?: number;
  maxAmount?: number;
  sort?: 'created_at' | 'amount';
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface TxListItem {
  id: string;
  created_at: number;
  amount: number;
  flow: Flow;
  status: TxStatus;
  reference: string;
  link_id: string | null;
  link_title: string | null;
  target_url: string;
  city: string | null;
  region: string | null;
  paid_at: number | null;
}

function txWhere(f: TxFilter) {
  const parts: string[] = [];
  const args: unknown[] = [];
  if (!f.includeArchived) parts.push('t.archived_at IS NULL');
  if (f.from !== undefined) {
    parts.push('t.created_at >= ?');
    args.push(f.from);
  }
  if (f.to !== undefined) {
    parts.push('t.created_at < ?');
    args.push(f.to);
  }
  if (f.status?.length) {
    parts.push(`t.status IN (${placeholders(f.status.length)})`);
    args.push(...f.status);
  }
  if (f.flow?.length) {
    parts.push(`t.flow IN (${placeholders(f.flow.length)})`);
    args.push(...f.flow);
  }
  if (f.linkId === '') parts.push('t.link_id IS NULL');
  else if (f.linkId) {
    parts.push('t.link_id = ?');
    args.push(f.linkId);
  }
  if (f.minAmount !== undefined) {
    parts.push('t.amount >= ?');
    args.push(f.minAmount);
  }
  if (f.maxAmount !== undefined) {
    parts.push('t.amount <= ?');
    args.push(f.maxAmount);
  }
  if (f.q?.trim()) {
    const like = `%${f.q.trim()}%`;
    parts.push('(t.id LIKE ? OR t.reference LIKE ? OR l.title LIKE ? OR t.target_url LIKE ?)');
    args.push(like, like, like, like);
  }
  return { w: parts.length ? `WHERE ${parts.join(' AND ')}` : '', args };
}

export function listTransactions(sql: Sql, f: TxFilter = {}) {
  const { w, args } = txWhere(f);
  const limit = clampInt(f.limit, 25, 1, 200);
  const offset = clampInt(f.offset, 0, 0, 1_000_000);
  const sortCol = f.sort === 'amount' ? 't.amount' : 't.created_at';
  const order = f.order === 'asc' ? 'ASC' : 'DESC';
  const agg = sql
    .exec<{ n: number; paid_sum: number | null; paid_count: number | null }>(
      `SELECT count(*) AS n, sum(CASE WHEN t.status = 'paid' AND t.flow != 'voucher' THEN t.amount END) AS paid_sum,
              sum(t.status = 'paid' AND t.flow != 'voucher') AS paid_count
       FROM transactions t LEFT JOIN links l ON l.id = t.link_id ${w}`,
      ...args
    )
    .one();
  const counts = Object.fromEntries(
    sql
      .exec<{ status: TxStatus; n: number }>(
        `SELECT t.status, count(*) AS n FROM transactions t LEFT JOIN links l ON l.id = t.link_id ${txWhere({ ...f, status: [] }).w} GROUP BY t.status`,
        ...txWhere({ ...f, status: [] }).args
      )
      .toArray()
      .map((x) => [x.status, x.n])
  ) as Partial<Record<TxStatus, number>>;
  const data = sql
    .exec<TxListItem>(
      `SELECT t.id, t.created_at, t.amount, t.flow, t.status, t.reference, t.link_id, l.title AS link_title, t.target_url,
              t.city, t.region, t.paid_at
       FROM transactions t LEFT JOIN links l ON l.id = t.link_id ${w}
       ORDER BY ${sortCol} ${order}, t.id ${order} LIMIT ? OFFSET ?`,
      ...args,
      limit,
      offset
    )
    .toArray();
  const archived = sql.exec<{ n: number }>('SELECT count(*) AS n FROM transactions WHERE archived_at IS NOT NULL').one().n;
  return { data, total: agg.n, paidSum: agg.paid_sum ?? 0, paidCount: agg.paid_count ?? 0, statusCounts: counts, archived, limit, offset };
}

export interface TxDetail extends TxRow {
  link_title: string | null;
}

export function txDetail(sql: Sql, id: string): TxDetail | null {
  return (
    sql
      .exec<TxDetail>('SELECT t.*, l.title AS link_title FROM transactions t LEFT JOIN links l ON l.id = t.link_id WHERE t.id = ?', id)
      .toArray()[0] ?? null
  );
}

export interface ExportRow {
  id: string;
  created_at: string;
  paid_at: string;
  amount: number;
  flow: Flow;
  status: TxStatus;
  reference: string;
  payment_code: string;
  link_id: string | null;
  link_title: string | null;
  target_url: string;
  city: string | null;
  region: string | null;
  country: string | null;
}

/** Rows for CSV/Excel export (times in WIB), capped to keep a single DO call bounded. */
export function exportTransactions(sql: Sql, f: TxFilter, cap = 20_000): ExportRow[] {
  const { w, args } = txWhere(f);
  return sql
    .exec<Omit<ExportRow, 'created_at' | 'paid_at'> & { created_at: number; paid_at: number | null }>(
      `SELECT t.id, t.created_at, t.paid_at, t.amount, t.flow, t.status, t.reference, t.payment_code, t.link_id, l.title AS link_title,
              t.target_url, t.city, t.region, t.country
       FROM transactions t LEFT JOIN links l ON l.id = t.link_id ${w} ORDER BY t.created_at DESC LIMIT ?`,
      ...args,
      cap
    )
    .toArray()
    .map((r) => ({
      ...r,
      created_at: wibString(r.created_at),
      paid_at: r.paid_at ? wibString(r.paid_at) : '',
    }));
}

// ---------- Gate views ----------

export function recordGateView(sql: Sql, linkId: string | null, at = now()) {
  const id = linkId && sql.exec('SELECT 1 FROM links WHERE id = ?', linkId).toArray().length ? linkId : '';
  sql.exec(
    'INSERT INTO gate_views (day, link_id, views) VALUES (?, ?, 1) ON CONFLICT(day, link_id) DO UPDATE SET views = views + 1',
    wibDay(at),
    id
  );
}

export function viewsTotal(sql: Sql, r: Range = {}): { views: number; since: string | null } {
  const fromDay = r.from !== undefined ? wibDay(r.from) : null;
  const toDay = r.to !== undefined ? wibDay(r.to - 1) : null;
  const parts: string[] = [];
  const args: string[] = [];
  if (fromDay) {
    parts.push('day >= ?');
    args.push(fromDay);
  }
  if (toDay) {
    parts.push('day <= ?');
    args.push(toDay);
  }
  const w = parts.length ? `WHERE ${parts.join(' AND ')}` : '';
  const x = sql.exec<{ v: number | null; since: string | null }>(`SELECT sum(views) AS v, min(day) AS since FROM gate_views ${w}`, ...args).one();
  return { views: x.v ?? 0, since: x.since };
}

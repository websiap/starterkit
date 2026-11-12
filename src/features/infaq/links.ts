import { type Sql, clampInt, UserError, now } from './sql';

export interface LinkRow {
  id: string;
  title: string;
  url: string;
  active: number;
  created_at: number;
  updated_at: number;
}

export interface Link {
  id: string;
  title: string;
  url: string;
  active: boolean;
}

const toLink = (r: LinkRow): Link => ({ id: r.id, title: r.title, url: r.url, active: Boolean(r.active) });

/** 15 uppercase alphanumerics, the legacy short-link id shape. */
export function newLinkId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => chars[b % chars.length]).join('');
}

export function getLink(sql: Sql, id: string): Link | null {
  const r = sql.exec<LinkRow>('SELECT * FROM links WHERE id = ?', id).toArray()[0];
  return r ? toLink(r) : null;
}

/** Public list for /links: active links, newest first, id and title only. */
export function listPublicLinks(sql: Sql, limit: number, offset: number) {
  const total = sql.exec<{ n: number }>('SELECT count(*) AS n FROM links WHERE active = 1').one().n;
  const data = sql
    .exec<{ id: string; title: string }>(
      'SELECT id, title FROM links WHERE active = 1 ORDER BY created_at DESC, id LIMIT ? OFFSET ?',
      limit,
      offset
    )
    .toArray();
  return { data, total, limit, offset };
}

export function validUrl(url: string): string {
  const u = url.trim();
  try {
    const p = new URL(u);
    if (p.protocol !== 'https:' && p.protocol !== 'http:') throw new Error();
  } catch {
    throw new UserError('URL tujuan harus diawali https://');
  }
  return u;
}

export function createLink(sql: Sql, input: { id?: string; title: string; url: string }): Link {
  const title = input.title.trim();
  if (!title) throw new UserError('Judul wajib diisi.');
  const url = validUrl(input.url);
  const id = (input.id ?? '').trim().toUpperCase() || newLinkId();
  if (!/^[A-Z0-9-]{3,40}$/.test(id)) throw new UserError('ID hanya boleh huruf, angka, dan tanda minus (3–40 karakter).');
  if (getLink(sql, id)) throw new UserError('ID link sudah dipakai.');
  const at = now();
  sql.exec('INSERT INTO links (id, title, url, active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)', id, title, url, at, at);
  return getLink(sql, id)!;
}

export function updateLink(sql: Sql, id: string, input: { title?: string; url?: string; active?: boolean }): Link {
  const cur = getLink(sql, id);
  if (!cur) throw new UserError('Link tidak ditemukan.');
  const title = input.title === undefined ? cur.title : input.title.trim();
  if (!title) throw new UserError('Judul wajib diisi.');
  const url = input.url === undefined ? cur.url : validUrl(input.url);
  const active = input.active === undefined ? cur.active : input.active;
  sql.exec('UPDATE links SET title = ?, url = ?, active = ?, updated_at = ? WHERE id = ?', title, url, active ? 1 : 0, now(), id);
  return getLink(sql, id)!;
}

export type LinkSort = 'paid_sum' | 'created_at' | 'title' | 'views';

export interface AdminLinkItem extends Link {
  created_at: number;
  paid_count: number;
  paid_sum: number;
  views: number;
  /** Paid count / views since views started being counted; null without views. */
  conversion: number | null;
}

/** Links with their infaq totals and gate views. Voucher (internal test) payments are excluded. */
export function adminListLinks(
  sql: Sql,
  f: { active?: boolean; q?: string; sort?: LinkSort; order?: 'asc' | 'desc'; limit?: number; offset?: number } = {}
) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.active !== undefined) {
    where.push('l.active = ?');
    args.push(f.active ? 1 : 0);
  }
  if (f.q?.trim()) {
    where.push('(l.title LIKE ? OR l.id LIKE ? OR l.url LIKE ?)');
    const like = `%${f.q.trim()}%`;
    args.push(like, like, like);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sortCol = { paid_sum: 'paid_sum', created_at: 'l.created_at', title: 'l.title', views: 'views' }[f.sort ?? 'paid_sum'];
  const order = f.order === 'asc' ? 'ASC' : 'DESC';
  const limit = clampInt(f.limit, 50, 1, 200);
  const offset = clampInt(f.offset, 0, 0, 1_000_000);
  const total = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM links l ${w}`, ...args).one().n;
  const rows = sql
    .exec<LinkRow & { paid_count: number; paid_sum: number; views: number }>(
      `SELECT l.*,
         COALESCE(t.paid_count, 0) AS paid_count, COALESCE(t.paid_sum, 0) AS paid_sum, COALESCE(v.views, 0) AS views
       FROM links l
       LEFT JOIN (SELECT link_id, count(*) AS paid_count, sum(amount) AS paid_sum FROM transactions
                  WHERE status = 'paid' AND flow != 'voucher' GROUP BY link_id) t ON t.link_id = l.id
       LEFT JOIN (SELECT link_id, sum(views) AS views FROM gate_views GROUP BY link_id) v ON v.link_id = l.id
       ${w}
       ORDER BY ${sortCol} ${order}, l.created_at DESC
       LIMIT ? OFFSET ?`,
      ...args,
      limit,
      offset
    )
    .toArray();
  const data: AdminLinkItem[] = rows.map((r) => ({
    ...toLink(r),
    created_at: r.created_at,
    paid_count: r.paid_count,
    paid_sum: r.paid_sum,
    views: r.views,
    conversion: r.views > 0 ? viewsConversion(sql, r.id, r.views) : null,
  }));
  return { data, total, limit, offset };
}

/** Paid count since the first counted view, over views, so payments from before tracking do not inflate it. */
function viewsConversion(sql: Sql, linkId: string, views: number): number {
  const firstDay = sql.exec<{ d: string | null }>('SELECT min(day) AS d FROM gate_views WHERE link_id = ?', linkId).one().d;
  if (!firstDay) return 0;
  const since = Date.parse(`${firstDay}T00:00:00+07:00`);
  const paid = sql
    .exec<{ n: number }>(
      "SELECT count(*) AS n FROM transactions WHERE link_id = ? AND status = 'paid' AND flow != 'voucher' AND created_at >= ?",
      linkId,
      since
    )
    .one().n;
  return paid / views;
}

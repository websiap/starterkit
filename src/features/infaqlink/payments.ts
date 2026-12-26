import { type Sql, UserError, now, placeholders, wibString } from './sql';

export type Flow = 'qris' | 'pop' | 'voucher';
export type TxStatus = 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
export const FINAL_STATUSES: readonly TxStatus[] = ['paid', 'expired', 'failed', 'cancelled'];
export type EventSource = 'create' | 'webhook' | 'expiry' | 'recheck' | 'admin' | 'import';

export interface TxRow {
  id: string;
  link_id: string | null;
  target_url: string;
  amount: number;
  flow: Flow;
  status: TxStatus;
  reference: string;
  payment_code: string;
  qr_string: string;
  voucher_code: string | null;
  created_at: number;
  expires_at: number;
  paid_at: number | null;
  updated_at: number;
  ip_masked: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
  archived_at: number | null;
}

export interface NewTx {
  id: string;
  linkId: string | null;
  targetUrl: string;
  amount: number;
  flow: Flow;
  status: 'pending' | 'paid';
  reference: string;
  paymentCode: string;
  qrString: string;
  voucherCode?: string | null;
  createdAt: number;
  expiresAt: number;
  ipMasked: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
}

/** Public status payload; same shape the legacy `/api/payment-status/:id` returned, which the gate reads. */
export interface PaymentStatus {
  id?: string;
  datetime?: string;
  status: TxStatus | 'not_found';
  amount?: string;
  reference?: string;
  notes?: string;
  link?: string;
  qrString?: string;
  flow?: Flow;
  expiresAt?: string;
  paymentCode?: string;
  linkId?: string | null;
  /** Duitku Pop script for the current mode; only set for pending `pop` transactions. */
  popScriptUrl?: string;
}

/** Merchant order id: UTC `YYYYMMDDHHmmss` + 4 random chars, same shape as the legacy ids. */
export function newOrderId(at = now()): string {
  const iso = new Date(at).toISOString();
  const stamp = iso.slice(0, 10).replace(/-/g, '') + iso.slice(11, 19).replace(/:/g, '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const rnd = crypto.getRandomValues(new Uint8Array(4));
  return stamp + Array.from(rnd, (b) => chars[b % chars.length]).join('');
}

export function logEvent(
  sql: Sql,
  e: { txId: string; source: EventSource; from: TxStatus | null; to: TxStatus | null; note?: string | undefined; raw?: unknown; at?: number }
) {
  sql.exec(
    'INSERT INTO payment_events (transaction_id, at, source, status_from, status_to, note, raw) VALUES (?, ?, ?, ?, ?, ?, ?)',
    e.txId,
    e.at ?? now(),
    e.source,
    e.from,
    e.to,
    e.note ?? '',
    e.raw === undefined ? null : JSON.stringify(e.raw)
  );
}

export function insertTransaction(sql: Sql, t: NewTx) {
  const at = now();
  sql.exec(
    `INSERT INTO transactions (id, link_id, target_url, amount, flow, status, reference, payment_code, qr_string, voucher_code,
       created_at, expires_at, paid_at, updated_at, ip_masked, country, city, region)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    t.id, t.linkId, t.targetUrl, t.amount, t.flow, t.status, t.reference, t.paymentCode, t.qrString, t.voucherCode ?? null,
    t.createdAt, t.expiresAt, t.status === 'paid' ? t.createdAt : null, at, t.ipMasked, t.country, t.city, t.region
  );
  logEvent(sql, { txId: t.id, source: 'create', from: null, to: t.status, note: t.flow, at: t.createdAt });
}

export function getTx(sql: Sql, id: string): TxRow | null {
  return sql.exec<TxRow>('SELECT * FROM transactions WHERE id = ?', id).toArray()[0] ?? null;
}

export function toPaymentStatus(t: TxRow | null): PaymentStatus {
  if (!t) return { status: 'not_found' };
  return {
    id: t.id,
    datetime: wibString(t.created_at),
    status: t.status,
    amount: String(t.amount),
    reference: t.reference,
    notes: `Donasi ${t.amount.toLocaleString('id-ID')}`,
    link: t.target_url,
    qrString: t.status === 'pending' ? t.qr_string : '',
    flow: t.flow,
    expiresAt: wibString(t.expires_at),
    paymentCode: t.payment_code,
    linkId: t.link_id,
  };
}

/** Sets a transaction's status, logging the change. Returns false if nothing changed. */
export function setStatus(
  sql: Sql,
  t: TxRow,
  to: TxStatus,
  e: { source: EventSource; note?: string | undefined; raw?: unknown; paymentCode?: string; reference?: string }
): boolean {
  if (t.status === to) {
    logEvent(sql, { txId: t.id, source: e.source, from: t.status, to, note: e.note || 'Status sudah sama, diabaikan', raw: e.raw });
    return false;
  }
  const at = now();
  sql.exec(
    `UPDATE transactions SET status = ?, updated_at = ?, qr_string = CASE WHEN ? = 'pending' THEN qr_string ELSE '' END,
       paid_at = CASE WHEN ? = 'paid' THEN ? ELSE paid_at END,
       archived_at = CASE WHEN ? = 'paid' THEN NULL ELSE archived_at END,
       payment_code = COALESCE(NULLIF(?, ''), payment_code),
       reference = COALESCE(NULLIF(?, ''), reference)
     WHERE id = ?`,
    to, at, to, to, at, to, e.paymentCode ?? '', e.reference ?? '', t.id
  );
  logEvent(sql, { txId: t.id, source: e.source, from: t.status, to, note: e.note, raw: e.raw, at });
  return true;
}

export interface CallbackInput {
  merchantOrderId: string;
  amount: string;
  resultCode: string;
  paymentCode?: string;
  reference?: string;
  raw: Record<string, string>;
}

export type CallbackOutcome =
  | { kind: 'unknown_order' }
  | { kind: 'amount_mismatch'; expected: number; got: string }
  | { kind: 'ignored'; status: TxStatus }
  | { kind: 'updated'; status: TxStatus };

/**
 * Applies a verified (signature already checked) Duitku callback. Idempotent: a repeat is logged and ignored.
 * A late payment still counts after local expiry, since the money did arrive; a paid transaction never goes back.
 */
export function applyCallback(sql: Sql, c: CallbackInput, source: 'webhook' | 'recheck' = 'webhook'): CallbackOutcome {
  const t = getTx(sql, c.merchantOrderId);
  if (!t) {
    logEvent(sql, { txId: c.merchantOrderId, source, from: null, to: null, note: 'Transaksi tidak dikenal', raw: c.raw });
    return { kind: 'unknown_order' };
  }
  if (Number(c.amount) !== t.amount) {
    logEvent(sql, { txId: t.id, source, from: t.status, to: t.status, note: `Nominal tidak cocok: ${c.amount}`, raw: c.raw });
    return { kind: 'amount_mismatch', expected: t.amount, got: c.amount };
  }
  const to: TxStatus = c.resultCode === '00' ? 'paid' : 'failed';
  if (t.status === 'paid' || (to === 'failed' && t.status !== 'pending')) {
    logEvent(sql, { txId: t.id, source, from: t.status, to: t.status, note: 'Diabaikan, status sudah final', raw: c.raw });
    return { kind: 'ignored', status: t.status };
  }
  setStatus(sql, t, to, {
    source,
    note: to === 'paid' ? (t.status === 'expired' ? 'Dibayar setelah kedaluwarsa' : 'Dibayar') : `Gagal (kode ${c.resultCode})`,
    raw: c.raw,
    ...(c.paymentCode ? { paymentCode: c.paymentCode } : {}),
    ...(c.reference ? { reference: c.reference } : {}),
  });
  return { kind: 'updated', status: to };
}

/** Marks every pending transaction past its expiry. Returns the ids that changed. */
export function expireDue(sql: Sql, at = now()): string[] {
  const due = sql
    .exec<TxRow>("SELECT * FROM transactions WHERE status = 'pending' AND expires_at <= ?", at)
    .toArray();
  for (const t of due) setStatus(sql, t, 'expired', { source: 'expiry', note: 'Masa berlaku habis' });
  return due.map((t) => t.id);
}

/** Expired transactions only become archivable this long after expiry, so a late Duitku callback still finds them in the list. */
export const ARCHIVE_AFTER_MS = 7 * 86_400_000;

/** How many expired transactions `archiveExpired` would hide now. */
export function archivableCount(sql: Sql, at = now()): number {
  return sql
    .exec<{ n: number }>("SELECT count(*) AS n FROM transactions WHERE status = 'expired' AND archived_at IS NULL AND expires_at <= ?", at - ARCHIVE_AFTER_MS)
    .one().n;
}

/** Hides expired transactions older than `ARCHIVE_AFTER_MS` from the admin list. Returns how many were archived. */
export function archiveExpired(sql: Sql, at = now()): number {
  // Counted separately: rowsWritten would include index writes.
  const n = archivableCount(sql, at);
  sql.exec("UPDATE transactions SET archived_at = ? WHERE status = 'expired' AND archived_at IS NULL AND expires_at <= ?", at, at - ARCHIVE_AFTER_MS);
  return n;
}

/** The earliest expiry among pending transactions, for the DO alarm. */
export function nextExpiry(sql: Sql): number | null {
  return sql.exec<{ t: number | null }>("SELECT min(expires_at) AS t FROM transactions WHERE status = 'pending'").one().t ?? null;
}

export function cancelByAdmin(sql: Sql, id: string, reason: string): TxRow {
  const t = getTx(sql, id);
  if (!t) throw new UserError('Transaksi tidak ditemukan.');
  if (!reason.trim()) throw new UserError('Tulis alasan pembatalan.');
  if (t.status === 'cancelled') throw new UserError('Transaksi sudah dibatalkan.');
  if (t.status === 'paid' && t.flow !== 'voucher') throw new UserError('Infaq yang sudah dibayar tidak bisa dibatalkan.');
  setStatus(sql, t, 'cancelled', { source: 'admin', note: reason.trim() });
  return getTx(sql, id)!;
}

export interface TxEvent {
  id: number;
  at: number;
  source: EventSource;
  status_from: TxStatus | null;
  status_to: TxStatus | null;
  note: string;
}

export function txEvents(sql: Sql, id: string): TxEvent[] {
  return sql
    .exec<TxEvent>(
      'SELECT id, at, source, status_from, status_to, note FROM payment_events WHERE transaction_id = ? ORDER BY at, id',
      id
    )
    .toArray();
}

/** Resolves which link a payment belongs to: the short-link id if valid, else an active material with exactly this URL. */
export function resolveLinkId(sql: Sql, linkId: string | null | undefined, targetUrl: string): string | null {
  if (linkId) {
    const hit = sql.exec<{ id: string }>('SELECT id FROM links WHERE id = ?', linkId).toArray()[0];
    if (hit) return hit.id;
  }
  if (!targetUrl) return null;
  return sql.exec<{ id: string }>('SELECT id FROM links WHERE url = ? AND active = 1 ORDER BY created_at LIMIT 1', targetUrl).toArray()[0]?.id ?? null;
}

export function pendingIds(sql: Sql, ids: string[]): string[] {
  if (ids.length === 0) return [];
  return sql
    .exec<{ id: string }>(`SELECT id FROM transactions WHERE status = 'pending' AND id IN (${placeholders(ids.length)})`, ...ids)
    .toArray()
    .map((r) => r.id);
}

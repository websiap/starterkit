import { parseWib } from '../src/features/infaqlink/sql';

export interface LegacyLink {
  id: string;
  title: string;
  link: string;
  createdAt: number;
  updatedAt: number;
}

export interface LegacyTransaction {
  id: string;
  datetime: string;
  status: string;
  amount: number;
  reference: string | null;
  notes: string | null;
  link: string | null;
  qrString: string | null;
  flow: string | null;
  expiresAt: string | null;
  paymentCode: string | null;
  ipAddress: string | null;
  countryCode: string | null;
  city: string | null;
  region: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LinkRow {
  id: string;
  title: string;
  url: string;
  active: 1;
  created_at: number;
  updated_at: number;
}

export interface TransactionRow {
  id: string;
  link_id: string | null;
  target_url: string;
  amount: number;
  flow: 'qris' | 'pop' | 'voucher';
  status: 'pending' | 'paid' | 'expired' | 'failed';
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
}

export interface EventRow {
  transaction_id: string;
  at: number;
  source: 'import';
  status_from: null;
  status_to: string;
  note: string;
  raw: null;
}

export interface ImportReport {
  links: number;
  transactions: number;
  byStatus: Record<string, number>;
  byFlow: Record<string, number>;
  byStatusFlow: Record<string, number>;
  paidSumExclVoucher: number;
  paidCountExclVoucher: number;
  matchedToLink: number;
  unmatchedTargets: { url: string; count: number }[];
  skipped: { id: string; reason: string }[];
}

export interface ImportPayload {
  links: LinkRow[];
  transactions: TransactionRow[];
  events: EventRow[];
}

const STATUSES = new Set(['pending', 'paid', 'expired', 'failed']);
const FLOWS = new Set(['qris', 'pop', 'voucher']);
const QRIS_DEFAULT_EXPIRY_MS = 10 * 60 * 1000;
export const LEGACY_VOUCHER_CODE = 'DAKWAH2026';

export function chunk<T>(arr: T[], size: number): T[][] {
  if (size <= 0) throw new Error('size must be > 0');
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * The old worker built times with toLocaleString('sv-SE'), which sometimes produced a one-digit hour
 * (`2026-03-20 0:17:17`). Zero-pad hour/minute/second before parsing.
 */
export function normalizeLegacyWib(s: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(s.trim());
  if (!m) return s.trim();
  const pad = (x: string) => x.padStart(2, '0');
  return `${m[1]} ${pad(m[2]!)}:${pad(m[3]!)}:${pad(m[4]!)}`;
}

const bump = (m: Record<string, number>, k: string, n = 1) => {
  m[k] = (m[k] ?? 0) + n;
};

export function convert(
  legacyLinks: LegacyLink[],
  legacyTransactions: LegacyTransaction[],
  now: number
): ImportPayload & { report: ImportReport } {
  const links: LinkRow[] = legacyLinks.map((l) => ({
    id: l.id,
    title: l.title,
    url: l.link,
    active: 1,
    created_at: l.createdAt,
    updated_at: l.updatedAt,
  }));
  const linkByUrl = new Map<string, string>();
  for (const l of links) if (!linkByUrl.has(l.url)) linkByUrl.set(l.url, l.id);

  const transactions: TransactionRow[] = [];
  const events: EventRow[] = [];
  const skipped: ImportReport['skipped'] = [];
  const unmatched = new Map<string, number>();

  for (const t of legacyTransactions) {
    if (!STATUSES.has(t.status)) {
      skipped.push({ id: t.id, reason: `status tidak dikenal: ${t.status}` });
      continue;
    }
    const amount = Math.round(Number(t.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      skipped.push({ id: t.id, reason: `nominal tidak valid: ${t.amount}` });
      continue;
    }
    let createdAt: number;
    try {
      createdAt = parseWib(normalizeLegacyWib(t.datetime));
    } catch {
      skipped.push({ id: t.id, reason: `datetime tidak valid: ${t.datetime}` });
      continue;
    }
    let expiresAt = createdAt + QRIS_DEFAULT_EXPIRY_MS;
    if (t.expiresAt && t.expiresAt.trim()) {
      try {
        expiresAt = parseWib(normalizeLegacyWib(t.expiresAt));
      } catch {
        skipped.push({ id: t.id, reason: `expiresAt tidak valid: ${t.expiresAt}` });
        continue;
      }
    }
    const flow = (t.flow && FLOWS.has(t.flow) ? t.flow : 'qris') as TransactionRow['flow'];
    const status = t.status as TransactionRow['status'];
    const target = t.link ?? '';
    const linkId = target ? (linkByUrl.get(target) ?? null) : null;
    if (target && !linkId) unmatched.set(target, (unmatched.get(target) ?? 0) + 1);

    transactions.push({
      id: t.id,
      link_id: linkId,
      target_url: target,
      amount,
      flow,
      status,
      reference: t.reference ?? '',
      payment_code: t.paymentCode ?? '',
      qr_string: status === 'pending' ? (t.qrString ?? '') : '',
      voucher_code: flow === 'voucher' ? LEGACY_VOUCHER_CODE : null,
      created_at: createdAt,
      expires_at: expiresAt,
      paid_at: status === 'paid' ? t.updatedAt : null,
      updated_at: t.updatedAt,
      ip_masked: t.ipAddress ?? null,
      country: t.countryCode ?? null,
      city: t.city ?? null,
      region: t.region ?? null,
    });
    events.push({
      transaction_id: t.id,
      at: now,
      source: 'import',
      status_from: null,
      status_to: status,
      note: 'Diimpor dari Turso',
      raw: null,
    });
  }

  const report = summarize(links.length, transactions, skipped);
  report.unmatchedTargets = [...unmatched.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([url, count]) => ({ url, count }));
  return { links, transactions, events, report };
}

export function summarize(linkCount: number, txs: TransactionRow[], skipped: ImportReport['skipped'] = []): ImportReport {
  const r: ImportReport = {
    links: linkCount,
    transactions: txs.length,
    byStatus: {},
    byFlow: {},
    byStatusFlow: {},
    paidSumExclVoucher: 0,
    paidCountExclVoucher: 0,
    matchedToLink: 0,
    unmatchedTargets: [],
    skipped,
  };
  for (const t of txs) {
    bump(r.byStatus, t.status);
    bump(r.byFlow, t.flow);
    bump(r.byStatusFlow, `${t.status}/${t.flow}`);
    if (t.link_id) r.matchedToLink++;
    if (t.status === 'paid' && t.flow !== 'voucher') {
      r.paidSumExclVoucher += t.amount;
      r.paidCountExclVoucher++;
    }
  }
  return r;
}

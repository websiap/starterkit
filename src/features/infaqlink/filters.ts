import type { Flow, TxStatus } from "@/features/infaqlink/payments";
import type { TxFilter } from "@/features/infaqlink/reports";
import { wibDayStart } from "@/features/infaqlink/sql";

/** URL state of the transaction page. Keys are Indonesian so links read naturally. */
export interface TxQuery {
  status: TxStatus[];
  flow: Flow[];
  dari: string; // YYYY-MM-DD (WIB), inclusive
  sampai: string; // YYYY-MM-DD (WIB), inclusive
  materi: string; // link id, "-" = tanpa materi, "" = semua
  min: number | null;
  max: number | null;
  q: string;
  urut: "waktu" | "nominal";
  arah: "asc" | "desc";
  hal: number; // 1-based
  id: string; // open detail
}

export const PAGE_SIZE = 25;

const STATUSES: TxStatus[] = ["pending", "paid", "expired", "failed", "cancelled"];
const FLOWS: Flow[] = ["qris", "pop", "voucher"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const list = <T extends string>(raw: string | null, allowed: readonly T[]) =>
  (raw ?? "").split(",").filter((x): x is T => (allowed as readonly string[]).includes(x));

const int = (raw: string | null) => {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

export function parseTxQuery(query: string | URLSearchParams): TxQuery {
  const p = typeof query === "string" ? new URLSearchParams(query) : query;
  const day = (k: string) => {
    const v = p.get(k) ?? "";
    return DAY.test(v) ? v : "";
  };
  return {
    status: list(p.get("status"), STATUSES),
    flow: list(p.get("metode"), FLOWS),
    dari: day("dari"),
    sampai: day("sampai"),
    materi: (p.get("materi") ?? "").slice(0, 40),
    min: int(p.get("min")),
    max: int(p.get("max")),
    q: (p.get("q") ?? "").slice(0, 100),
    urut: p.get("urut") === "nominal" ? "nominal" : "waktu",
    arah: p.get("arah") === "asc" ? "asc" : "desc",
    hal: Math.max(int(p.get("hal")) ?? 1, 1),
    id: (p.get("id") ?? "").slice(0, 40),
  };
}

/** Back to a query string; defaults are left out so URLs stay short. */
export function txQueryString(q: Partial<TxQuery>): string {
  const p = new URLSearchParams();
  if (q.status?.length) p.set("status", q.status.join(","));
  if (q.flow?.length) p.set("metode", q.flow.join(","));
  if (q.dari) p.set("dari", q.dari);
  if (q.sampai) p.set("sampai", q.sampai);
  if (q.materi) p.set("materi", q.materi);
  if (q.min != null) p.set("min", String(q.min));
  if (q.max != null) p.set("max", String(q.max));
  if (q.q) p.set("q", q.q);
  if (q.urut && q.urut !== "waktu") p.set("urut", q.urut);
  if (q.arah && q.arah !== "desc") p.set("arah", q.arah);
  if (q.hal && q.hal > 1) p.set("hal", String(q.hal));
  if (q.id) p.set("id", q.id);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Range of days (WIB, inclusive) as epoch ms [from, to). */
export function dayRange(dari: string, sampai: string): { from?: number; to?: number } {
  const r: { from?: number; to?: number } = {};
  if (dari) r.from = wibDayStart(dari);
  if (sampai) r.to = wibDayStart(sampai) + 86_400_000;
  return r;
}

/** The ledger filter for a query. `withStatus: false` drops the status tab (for counts across tabs). */
export function toTxFilter(q: TxQuery, opts: { paged?: boolean } = { paged: true }): TxFilter {
  const f: TxFilter = { ...dayRange(q.dari, q.sampai), sort: q.urut === "nominal" ? "amount" : "created_at", order: q.arah };
  if (q.status.length) f.status = q.status;
  if (q.flow.length) f.flow = q.flow;
  if (q.materi === "-") f.linkId = "";
  else if (q.materi) f.linkId = q.materi;
  if (q.min != null) f.minAmount = q.min;
  if (q.max != null) f.maxAmount = q.max;
  if (q.q) f.q = q.q;
  if (opts.paged) {
    f.limit = PAGE_SIZE;
    f.offset = (q.hal - 1) * PAGE_SIZE;
  }
  return f;
}

/** Number of active filter chips (status tab and search not counted). */
export function activeFilterCount(q: TxQuery) {
  return [q.flow.length > 0, Boolean(q.dari || q.sampai), Boolean(q.materi), q.min != null || q.max != null].filter(Boolean).length;
}

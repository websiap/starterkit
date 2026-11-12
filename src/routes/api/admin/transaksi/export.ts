import { csvResponse, toCsv } from "@/features/infaq/csv";
import { parseTxQuery, toTxFilter } from "@/features/infaq/filters";
import { FLOW_LABEL, STATUS_LABEL } from "@/features/infaq/format";
import { database, route } from "@/features/infaq/http";
import { wibDay } from "@/features/infaq/sql";

const COLUMNS = [
  ["id", "ID transaksi"],
  ["created_at", "Waktu dibuat (WIB)"],
  ["paid_at", "Waktu dibayar (WIB)"],
  ["amount", "Nominal (Rp)"],
  ["flow", "Metode"],
  ["status", "Status"],
  ["reference", "Referensi Duitku"],
  ["payment_code", "Kode pembayaran"],
  ["link_id", "ID materi"],
  ["link_title", "Judul materi"],
  ["target_url", "URL tujuan"],
  ["city", "Kota"],
  ["region", "Provinsi"],
  ["country", "Negara"],
] as const;

/** CSV of the transactions matching the page's filters (all pages, newest first). */
export const GET = route(async c => {
  const q = parseTxQuery(new URL(c.req.url).searchParams);
  const rows = (await database(c.env).exportTransactions(toTxFilter(q, { paged: false }))) as unknown as Record<string, unknown>[];
  const labeled: Record<string, unknown>[] = rows.map((r) => ({
    ...r,
    flow: FLOW_LABEL[String(r.flow)] ?? r.flow,
    status: STATUS_LABEL[String(r.status)] ?? r.status,
  }));
  return csvResponse(toCsv(COLUMNS, labeled), `transaksi-infaq-${wibDay(Date.now())}.csv`);
});

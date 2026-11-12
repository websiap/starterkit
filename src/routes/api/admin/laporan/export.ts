import { csvResponse, toCsv } from "@/features/infaq/csv";
import { monthLabel } from "@/features/infaq/format";
import { parsePeriod, periodRange } from "@/features/infaq/period";
import { database, route } from "@/features/infaq/http";
import { wibDay } from "@/features/infaq/sql";

/** `?jenis=bulanan|materi&periode=…` → CSV of the report tables. */
export const GET = route(async c => {
  const p = new URL(c.req.url).searchParams;
  const period = parsePeriod(p.get("periode"));
  const range = periodRange(period);
  const [d, links] = await Promise.all([database(c.env).dashboard(range), database(c.env).linkReport(range)]);
  const stamp = wibDay(Date.now());
  if (p.get("jenis") === "materi") {
    const rows = links.map((l) => ({ id: l.linkId ?? "", title: l.title, url: l.targetUrl, count: l.paidCount, sum: l.paidSum }));
    return csvResponse(
      toCsv(
        [
          ["id", "ID materi"],
          ["title", "Judul"],
          ["url", "URL tujuan"],
          ["count", "Jumlah infaq berhasil"],
          ["sum", "Infaq berhasil (Rp)"],
        ],
        rows
      ),
      `laporan-materi-${period}-${stamp}.csv`
    );
  }
  const rows = d.monthly.map((m) => ({
    month: monthLabel(m.month, true),
    sum: m.paidSum,
    count: m.paidCount,
    attempts: m.attempts,
    conversion: m.attempts ? `${((m.paidCount / m.attempts) * 100).toFixed(1).replace(".", ",")}%` : "",
  }));
  return csvResponse(
    toCsv(
      [
        ["month", "Bulan"],
        ["sum", "Infaq berhasil (Rp)"],
        ["count", "Jumlah transaksi berhasil"],
        ["attempts", "Pembayaran dibuat"],
        ["conversion", "Konversi"],
      ],
      rows
    ),
    `laporan-bulanan-${period}-${stamp}.csv`
  );
});

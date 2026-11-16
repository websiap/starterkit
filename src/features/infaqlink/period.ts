import { wibDay, wibDayStart } from "@/features/infaqlink/sql";
import type { Range } from "@/features/infaqlink/reports";
import { monthLabel } from "./format";

export type PeriodKey = "semua" | "bulan-ini" | "30-hari" | "tahun-ini" | "tahun-lalu";

export function parsePeriod(raw: string | null): PeriodKey {
  return raw === "bulan-ini" || raw === "30-hari" || raw === "tahun-ini" || raw === "tahun-lalu" ? raw : "semua";
}

/** Epoch-ms range in WIB for a period key. */
export function periodRange(p: PeriodKey, at = Date.now()): Range {
  const today = wibDay(at);
  const y = Number(today.slice(0, 4));
  switch (p) {
    case "bulan-ini":
      return { from: wibDayStart(`${today.slice(0, 7)}-01`) };
    case "30-hari":
      return { from: wibDayStart(today) - 29 * 86_400_000 };
    case "tahun-ini":
      return { from: wibDayStart(`${y}-01-01`) };
    case "tahun-lalu":
      return { from: wibDayStart(`${y - 1}-01-01`), to: wibDayStart(`${y}-01-01`) };
    default:
      return {};
  }
}

export function periodLabel(p: PeriodKey, at = Date.now()) {
  const today = wibDay(at);
  const y = Number(today.slice(0, 4));
  return {
    semua: "Semua waktu",
    "bulan-ini": monthLabel(today.slice(0, 7), true),
    "30-hari": "30 hari terakhir",
    "tahun-ini": `Tahun ${y}`,
    "tahun-lalu": `Tahun ${y - 1}`,
  }[p];
}

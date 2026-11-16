/** Semicolon: Excel with Indonesian regional settings splits on `;`, and Google Sheets detects it. */
export const SEP = ";";

/** One CSV cell: quoted when it holds a separator, comma, quote, or newline; formulas are neutralized for Excel. */
export function csvCell(v: unknown): string {
  if (v == null) return "";
  let s = typeof v === "number" ? String(v) : String(v);
  // Cells starting with = + - @ run as formulas in Excel/Sheets (CSV injection).
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";,\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Semicolon-separated CSV with a UTF-8 BOM (so Excel reads Indonesian text correctly) and CRLF line ends.
 * `columns` maps row keys to header labels, in order.
 */
export function toCsv<T extends Record<string, unknown>>(columns: ReadonlyArray<readonly [keyof T & string, string]>, rows: readonly T[]): string {
  const lines = [columns.map(([, label]) => csvCell(label)).join(SEP)];
  for (const r of rows) lines.push(columns.map(([k]) => csvCell(r[k])).join(SEP));
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function csvResponse(csv: string, filename: string) {
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

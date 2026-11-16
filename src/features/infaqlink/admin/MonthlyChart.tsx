/** @jsxImportSource react */
import type { MonthPoint } from "@/features/infaqlink/reports";
import { monthLabel, monthShort, rupiah } from "@/features/infaqlink/format";

/** A round axis maximum above `max` (1, 2, 2.5, 5 × 10ⁿ). */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

function short(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString("id-ID")} rb`;
  return String(n);
}

/** Bar chart of paid infaq per month, drawn as plain SVG on one scale. The current (partial) month is highlighted. */
export function MonthlyChart({ points, currentMonth }: { points: MonthPoint[]; currentMonth?: string }) {
  if (points.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">Belum ada data.</p>;
  const W = 640;
  const H = 210;
  const L = 48;
  const R = 8;
  const T = 18;
  const B = 26;
  const pw = W - L - R;
  const ph = H - T - B;
  const max = niceMax(Math.max(...points.map((p) => p.paidSum)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const step = pw / points.length;
  const bw = Math.min(step * 0.62, 44);
  const labelEvery = points.length > 14 ? Math.ceil(points.length / 12) : 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Grafik infaq berhasil per bulan">
      {ticks.map((v) => {
        const y = T + ph - (v / max) * ph;
        return (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} />
            <text x={L - 6} y={y + 3} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
              {short(v)}
            </text>
          </g>
        );
      })}
      {points.map((p, i) => {
        const h = (p.paidSum / max) * ph;
        const x = L + i * step + (step - bw) / 2;
        const y = T + ph - h;
        const cur = p.month === currentMonth;
        return (
          <g key={p.month}>
            <title>{`${monthLabel(p.month, true)}: ${rupiah(p.paidSum)} dari ${p.paidCount} transaksi${cur ? " (bulan berjalan)" : ""}`}</title>
            {p.paidSum > 0 && <rect x={x} y={y} width={bw} height={h} rx={3} fill={cur ? "#0caff3" : "var(--primary)"} />}
            {i % labelEvery === 0 && (
              <text x={x + bw / 2} y={H - 9} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                {monthShort(p.month)}
                {p.month.endsWith("-01") || i === 0 ? ` ${p.month.slice(2, 4)}` : ""}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

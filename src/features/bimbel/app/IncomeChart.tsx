/** @jsxImportSource react */
import { niceMax } from '@/ui/BarChart'
import { MONTH_NAMES, rupiah, type MonthPoint } from '../contract'

const compact = (value: number) => value >= 1_000_000 ? `${+(value / 1_000_000).toFixed(1)} jt` : value >= 1000 ? `${Math.round(value / 1000)} rb` : String(value)

/** Six months of income and expense as paired bars: plain SVG, a table for screen readers, no chart library. */
export function IncomeChart({ points }: { points: MonthPoint[] }) {
  const top = niceMax(Math.max(...points.flatMap(point => [point.income, point.expense])))
  const width = 600; const height = 220; const pad = { left: 44, right: 8, top: 8, bottom: 26 }
  const plotW = width - pad.left - pad.right; const plotH = height - pad.top - pad.bottom
  const slot = plotW / points.length; const bar = Math.min(18, slot / 3)
  const y = (value: number) => pad.top + plotH - (value / top) * plotH
  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Pemasukan dan pengeluaran enam bulan terakhir">
        {[0, 0.25, 0.5, 0.75, 1].map(step => (
          <g key={step}><line x1={pad.left} x2={width - pad.right} y1={y(top * step)} y2={y(top * step)} className="stroke-border" strokeDasharray={step === 0 ? undefined : '3 3'} /><text x={pad.left - 6} y={y(top * step) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">{compact(top * step)}</text></g>
        ))}
        {points.map((point, index) => {
          const cx = pad.left + slot * index + slot / 2
          return (
            <g key={`${point.year}-${point.month}`}>
              <rect x={cx - bar - 1} y={y(point.income)} width={bar} height={pad.top + plotH - y(point.income)} rx={2} className="fill-primary"><title>{`${MONTH_NAMES[point.month]} ${point.year}: masuk ${rupiah(point.income)}`}</title></rect>
              <rect x={cx + 1} y={y(point.expense)} width={bar} height={pad.top + plotH - y(point.expense)} rx={2} className="fill-amber-500"><title>{`${MONTH_NAMES[point.month]} ${point.year}: keluar ${rupiah(point.expense)}`}</title></rect>
              <text x={cx} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[10px]">{MONTH_NAMES[point.month]!.slice(0, 3)}</text>
            </g>
          )
        })}
      </svg>
      <figcaption className="flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-primary" />Pemasukan</span><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-amber-500" />Pengeluaran</span></figcaption>
      <table className="sr-only"><caption>Pemasukan dan pengeluaran per bulan</caption><thead><tr><th>Bulan</th><th>Masuk</th><th>Keluar</th></tr></thead>
        <tbody>{points.map(point => <tr key={`${point.year}-${point.month}`}><td>{MONTH_NAMES[point.month]} {point.year}</td><td>{rupiah(point.income)}</td><td>{rupiah(point.expense)}</td></tr>)}</tbody></table>
    </figure>
  )
}

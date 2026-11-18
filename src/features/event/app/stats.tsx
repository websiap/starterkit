/** @jsxImportSource react */
// Pieces the organizer and event dashboards share: the period select, KPI tiles, the sales chart, and latest orders.
import type { ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { BarChart } from '@/ui/BarChart'
import { StatCard, change } from '@/ui/StatCard'
import { ORDER_STATUS_LABELS, type RecentOrder, type SalesSummary, type SalesTotals } from '../contract'
import { fromNow } from './format'
import { rupiah } from './money'

export function PeriodSelect<T extends string>({ value, options, onChange, label = 'Periode' }: { value: T; options: Record<T, string>; onChange: (value: T) => void; label?: string }) {
  return <Select value={value} onValueChange={(v) => onChange(v as T)}>
    <SelectTrigger className="w-44" aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>{(Object.keys(options) as T[]).map((key) => <SelectItem key={key} value={key}>{options[key]}</SelectItem>)}</SelectContent>
  </Select>
}

export type Kpi = { key: keyof SalesTotals; label: string; money?: boolean; icon?: ComponentType<{ className?: string }> }

const count = new Intl.NumberFormat('id-ID')

/** One tile per KPI, with the change against the previous period when there is one. */
export function Kpis({ kpis, summary, loading }: { kpis: Kpi[]; summary: SalesSummary | undefined; loading: boolean }) {
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {kpis.map((kpi) => {
      const value = summary?.current[kpi.key] ?? 0
      const delta = summary?.previous ? change(value, summary.previous[kpi.key]) : null
      return <StatCard key={kpi.key} label={kpi.label} icon={kpi.icon} loading={loading}
        value={kpi.money ? rupiah(value) : count.format(value)}
        delta={delta} hint={delta !== null ? 'vs periode lalu' : summary?.previous && value > 0 ? 'Baru di periode ini' : undefined} />
    })}
  </div>
}

const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const fullDay = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const at = (day: string) => new Date(`${day}T00:00:00Z`)

/** Gross sales per day (or week) of the period. */
export function SalesChart({ summary }: { summary: SalesSummary }) {
  const weekly = summary.bucket === 'week'
  return <section className="rounded-xl border bg-card p-5" aria-labelledby="sales-chart-title">
    <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="sales-chart-title" className="font-semibold">Penjualan {weekly ? 'per minggu' : 'per hari'}</h2>
      <p className="text-sm text-muted-foreground">{fullDay.format(at(summary.from))} – {fullDay.format(at(summary.to))}</p>
    </div>
    <BarChart label={`Penjualan kotor ${weekly ? 'per minggu' : 'per hari'}`} empty="Belum ada penjualan pada periode ini."
      format={(value) => `Rp${compact.format(value)}`}
      data={summary.series.map((point) => ({
        label: weekly ? `Mgg ${dayLabel.format(at(point.day))}` : dayLabel.format(at(point.day)),
        value: point.gross,
        detail: `${point.orders} pesanan`,
      }))} />
  </section>
}

/** The latest orders, newest first, each linking to its event's orders. */
export function RecentOrders({ orders, title, more, showEvent = false }: { orders: RecentOrder[]; title: string; more?: string; showEvent?: boolean }) {
  return <section className="rounded-xl border bg-card" aria-labelledby="recent-title">
    <header className="flex items-center justify-between gap-2 border-b px-5 py-3">
      <h2 id="recent-title" className="font-semibold">{title}</h2>
      {more && <Link to={more} className="text-sm text-muted-foreground hover:text-foreground">Lihat semua →</Link>}
    </header>
    {orders.length === 0
      ? <p className="px-5 py-6 text-sm text-muted-foreground">Belum ada pesanan.</p>
      : <ul className="divide-y">{orders.map((order) => <li key={order.id}>
        <Link to={`/app/acara/${order.event_id}/pesanan`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{order.name || 'Tanpa nama'} <span className="font-mono text-xs text-muted-foreground">{order.code}</span></p>
            <p className="truncate text-sm text-muted-foreground">{showEvent ? `${order.event_title} · ` : ''}{order.units} item · {fromNow(order.created_at)}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="text-sm font-medium tabular-nums">{rupiah(order.total)}</span>
            <Badge variant={order.status === 'completed' ? 'success' : order.status === 'needs_refund' ? 'destructive' : order.status.startsWith('awaiting') ? 'warning' : 'secondary'}>{ORDER_STATUS_LABELS[order.status]}</Badge>
          </div>
        </Link>
      </li>)}</ul>}
  </section>
}

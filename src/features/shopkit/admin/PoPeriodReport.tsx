/** @jsxImportSource react */
// PO List > Laporan PO > one period (`/admin/po/report/PO-xxxxx`): how it did, what needs attention, and when it filled
// and was paid. A running period is provisional.
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { dateLabel, formatNumber, rupiah } from '@/features/shopkit/format'
import type { PoAttention, PoDay, PoPeriodReport } from '@/features/shopkit/po-report'
import { addDays, dayIn, daysBetween } from '@/features/shopkit/report'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { BarChart } from '@/ui/BarChart'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { allowed } from '../access-client'
import { PoBadge } from './PoList'
import { Card, percent, profitText, ProfitStat, ReportActions, Stat, TABLE, WIDE } from './PoReport'

const BACK = { to: '/admin/po/report', label: 'Laporan PO' }
const DAY_LABEL = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
/** Every day from the first to the last one, or only the days with something when they lie far apart. */
function series(days: PoDay[]) {
  const by = new Map(days.map((d) => [d.day, d.qty]))
  const all = !days.length ? [] : daysBetween(days[0]!.day, days.at(-1)!.day) > 60 ? days.map((d) => d.day) : Array.from({ length: daysBetween(days[0]!.day, days.at(-1)!.day) + 1 }, (_, i) => addDays(days[0]!.day, i))
  return all.map((day) => ({ label: DAY_LABEL.format(new Date(`${day}T00:00:00Z`)), value: by.get(day) ?? 0 }))
}

export default function PoPeriodReportPage() {
  const { code } = useParams()
  const url = `/api/admin/shopkit/po-report/${code}`
  const { data, error } = useQuery<PoPeriodReport>({ queryKey: [url] })
  if (error) return <div className="space-y-6"><PageHeader title="Laporan PO" back={BACK} /><EmptyState title="Laporan tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  const { period, figures } = data, day = (ms: number) => dateLabel(dayIn(ms, period.timeZone))
  const unpaid = figures.qty - figures.paid, profit = !!figures.profit
  return <div className="space-y-6">
    <PageHeader title={period.name} back={BACK} description={<>Pengisian {day(period.opensAt)} sampai {day(period.closesAt)}{period.payUntil && `, batas bayar ${dateLabel(period.payUntil)}`}{period.finishedAt !== null && `, selesai ${day(period.finishedAt)}`}.
      {allowed('po.view') && <> <Link className="text-primary hover:underline print:hidden" to={`/admin/po/detail/${period.code}`}>Lihat rekap</Link></>}</>}
      actions={<><PoBadge phase={period.phase} /><ReportActions href={url} /></>} />
    {data.provisional && <Alert><AlertDescription><strong>Sementara.</strong> Periode ini belum selesai, jadi angkanya masih bisa berubah dan belum ikut di perbandingan.</AlertDescription></Alert>}
    <div className={cn('grid gap-3 sm:grid-cols-2', profit ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
      <Stat label="List dibayar" value={percent(figures)} note={`${formatNumber(figures.paid)} dari ${formatNumber(figures.qty)} barang`} />
      <Stat label="Omzet" value={rupiah(figures.revenue)} note={`Diskon ${rupiah(figures.discount)} dari harga normal`} />
      {figures.profit && <ProfitStat figures={figures} profit={figures.profit} />}
      <Stat label={data.provisional ? 'Belum dibayar' : 'Tidak dibayar'} value={`${formatNumber(unpaid)} barang`} note={<>{data.unpaidValue !== null && unpaid > 0 && `Senilai ${rupiah(data.unpaidValue)}`}{figures.refunded > 0 && ` (${formatNumber(figures.refunded)} direfund)`}</>} />
    </div>
    {data.attention.length > 0 && <Card title="Perlu diperhatikan"><ul className="divide-y rounded-xl border bg-card">{data.attention.map((a, i) => <li key={i} className="p-4 text-sm"><Note item={a} code={period.code} /></li>)}</ul></Card>}
    <Card title="Produk"><div className="overflow-hidden rounded-xl border bg-card"><table className={TABLE}>
      <thead><tr><th>Produk</th><th className="text-right">Dibayar</th><th className={cn('text-right', WIDE)}>Tidak tertampung</th><th className="text-right">Omzet</th>{profit && <th className={cn('text-right', WIDE)}>Laba kotor</th>}</tr></thead>
      <tbody className="divide-y">{data.products.map((p) => <tr key={p.code}>
        <td><span className="font-medium">{p.name}</span>{p.cancelled ? <p className="text-xs text-destructive">Dibatalkan toko, tidak dihitung</p>
          : p.figures.qty > 0 && <div className="mt-1.5 h-1.5 rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${(p.figures.paid / p.figures.qty) * 100}%` }} /></div>}
          {p.wanted > 0 && <p className="mt-1 text-xs text-muted-foreground sm:hidden print:hidden">Tidak tertampung {formatNumber(p.wanted)}</p>}</td>
        <td className="text-right tabular-nums whitespace-nowrap">{p.cancelled ? '–' : `${formatNumber(p.figures.paid)} / ${formatNumber(p.figures.qty)}`}</td>
        <td className={cn('text-right tabular-nums', WIDE)}>{p.wanted ? formatNumber(p.wanted) : '–'}</td>
        <td className="text-right font-medium tabular-nums whitespace-nowrap">{p.cancelled ? '–' : rupiah(p.figures.revenue)}</td>
        {profit && <td className={cn('text-right tabular-nums', WIDE)}>{p.cancelled ? '–' : <Profit figures={p.figures} />}</td>}</tr>)}</tbody>
    </table></div></Card>
    {data.groups.length > 0 && <Card title="Grup reseller" note={period.phase === 'open' ? undefined : 'Menurut grup saat pengisian ditutup.'}><div className="overflow-hidden rounded-xl border bg-card"><table className={TABLE}>
      <thead><tr><th>Grup</th><th className="text-right">Dibayar</th><th className={cn('text-right', WIDE)}>Diskon</th><th className="text-right">Omzet</th>{profit && <th className={cn('text-right', WIDE)}>Laba kotor</th>}</tr></thead>
      <tbody className="divide-y">{data.groups.map((g) => <tr key={g.name}><td className="font-medium">{g.name || 'Tanpa grup'}</td>
        <td className="text-right tabular-nums whitespace-nowrap">{formatNumber(g.figures.paid)} / {formatNumber(g.figures.qty)}</td><td className={cn('text-right tabular-nums', WIDE)}>{rupiah(g.figures.discount)}</td>
        <td className="text-right font-medium tabular-nums whitespace-nowrap">{rupiah(g.figures.revenue)}</td>{profit && <td className={cn('text-right tabular-nums', WIDE)}><Profit figures={g.figures} /></td>}</tr>)}</tbody>
    </table></div></Card>}
    <div className="grid gap-6 lg:grid-cols-2">
      <Chart title="Kapan list terisi" label="Barang yang diisi per hari" days={data.filled} empty="Belum ada yang mengisi." note="Barang per hari, setelah pengurangan." />
      <Chart title="Kapan dibayar" label="Barang yang dibayar per hari" days={data.paid} empty="Belum ada yang dibayar." note={data.late > 0 ? `${formatNumber(data.late)} barang dibayar setelah batas bayar.` : 'Barang per hari.'} />
    </div>
  </div>
}

const Profit = ({ figures: { profit, revenue } }: { figures: PoPeriodReport['figures'] }) => !profit ? null
  : <>{profitText(profit)}{profit.partial ? <span className="block text-xs text-amber-700 dark:text-amber-400">belum lengkap</span> : revenue > 0 && <span className="block text-xs text-muted-foreground">{Math.round((profit.value / revenue) * 100)}%</span>}</>

const Chart = ({ title, label, days, note, empty }: { title: string; label: string; days: PoDay[]; note: string; empty: string }) => <section className="break-inside-avoid space-y-3 rounded-xl border bg-card p-4">
  <div><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{note}</p></div><BarChart label={label} format={formatNumber} height={180} empty={empty} data={series(days)} /></section>

function Note({ item: a, code }: { item: PoAttention; code: string }) {
  const link = (to: string, text: string): ReactNode => <Link className="mt-1 inline-block text-primary hover:underline print:hidden" to={to}>{text}</Link>
  switch (a.kind) {
    case 'maximum': return <><p><strong>{a.partner}</strong> masih butuh {formatNumber(a.wanted)} {a.product}, tertahan maksimal {formatNumber(a.max)} per reseller.{a.left !== null && ` Kuota masih sisa ${formatNumber(a.left)}.`}</p>
      {allowed('po.view') && link(`/admin/po/edit/${code}`, 'Lihat batas per reseller')}</>
    case 'unpaid': return <><p><strong>{a.partner}</strong> tidak membayar {formatNumber(a.qty)} barang. Sudah {formatNumber(a.times)} dari {formatNumber(a.periods)} periode yang tidak dibayar penuh.</p>
      {a.customer && allowed('customer.view') && link(`/admin/customer/${a.customer}/detail`, 'Lihat pelanggan')}</>
    case 'unsold': return <><p>{formatNumber(a.qty)} barang dibuat tanpa pembayar.</p>{allowed('product.view') && link('/admin/product/inventory', 'Masukkan ke stok toko')}</>
  }
}

/** @jsxImportSource react */
// PO List > Laporan PO (`/admin/po/report`): finished periods compared, to decide on the next one: how much of the
// commitments was paid, the revenue, the trend, and each partner's record.
import { Fragment, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'
import { ChevronDown, ChevronRight, Loader2, Printer } from 'lucide-react'
import { dateLabel, formatNumber, rupiah } from '@/features/shopkit/format'
import { poShare, type PoFigures, type PoProfit, type PoReport, type PoReportPartner } from '@/features/shopkit/po-report'
import { addDays } from '@/features/shopkit/report'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { BarChart } from '@/ui/BarChart'
import { EmptyState, PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { DownloadMenu } from './ExportMenu'
import { PO_LINKS, SectionNav } from './SectionNav'

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) }
const API = '/api/admin/shopkit/po-report'
/** A period on the chart's axis: the month it closed in; its name is in the tooltip. */
const MONTH = new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' })
export const percent = (f: Pick<PoFigures, 'qty' | 'paid'>) => { const share = poShare(f); return share === null ? '–' : `${share}%` }
export const shortRupiah = (v: number) => v >= 1_000_000 ? `Rp${formatNumber(Math.round(v / 100_000) / 10)} jt` : v >= 1000 ? `Rp${formatNumber(Math.round(v / 1000))} rb` : rupiah(v)

const METRICS = {
  qty: { label: 'Jumlah barang', of: (f: PoFigures) => f.paid, format: formatNumber, note: 'Barang yang dibayar.' },
  revenue: { label: 'Omzet', of: (f: PoFigures) => f.revenue, format: shortRupiah, note: 'Setelah diskon, tanpa ongkir.' },
  share: { label: '% dibayar', of: (f: PoFigures) => poShare(f) ?? 0, format: (v: number) => `${formatNumber(v)}%`, note: 'Bagian komitmen yang dibayar.' },
} as const
type Metric = keyof typeof METRICS

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="break-inside-avoid rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">{label}</p>
    <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>{note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}</div>
}
/** A dash when no paid product has a cost. */
export const profitText = (p: PoProfit) => (p.partial && p.value === 0 ? '–' : rupiah(p.value))
export function ProfitStat({ figures, profit }: { figures: PoFigures; profit: PoProfit }) {
  return <Stat label="Laba kotor" value={profitText(profit)} note={profit.partial ? <span className="text-amber-700 dark:text-amber-400">Belum lengkap: ada produk tanpa harga modal</span>
    : figures.revenue > 0 ? `${Math.round((profit.value / figures.revenue) * 100)}% dari omzet` : undefined} />
}
export const ReportActions = ({ href }: { href: string }) => <div className="flex flex-wrap gap-2 print:hidden"><Button variant="outline" onClick={() => window.print()}><Printer />Cetak</Button><DownloadMenu href={href} /></div>
export const TABLE = 'w-full text-sm [&_td]:px-4 [&_td]:py-2.5 [&_th]:px-4 [&_th]:py-2 [&_th]:font-medium [&_thead]:border-b [&_thead]:bg-muted/40 [&_thead]:text-left [&_thead]:text-muted-foreground'
export const Card = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => <section className="space-y-3"><div><h2 className="font-semibold">{title}</h2>{note && <p className="text-sm text-muted-foreground">{note}</p>}</div>{children}</section>
/** Columns that a phone has no room for. */
export const WIDE = 'hidden sm:table-cell print:table-cell'

export default function PoReportPage() {
  const [to, setTo] = useState(today)
  const [from, setFrom] = useState(() => addDays(today(), -365))
  const [group, setGroup] = useState(''), [product, setProduct] = useState('')
  const [metric, setMetric] = useState<Metric>('share')
  const url = `${API}?${new URLSearchParams({ from, to, ...(group ? { group } : {}), ...(product ? { product } : {}) })}`
  const { data, error, isFetching } = useQuery<PoReport>({ queryKey: [url], placeholderData: keepPreviousData })
  const m = METRICS[metric]
  return <div className="space-y-6">
    <PageHeader title="Laporan PO" description="Perbandingan periode yang sudah selesai." actions={data && data.periods.length > 0 && <ReportActions href={url} />} />
    <div className="print:hidden"><SectionNav links={PO_LINKS} label="PO List" /></div>
    <section className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-1.5"><Label htmlFor="from">Ditutup dari</Label><Input id="from" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
      <div className="space-y-1.5"><Label htmlFor="to">Sampai</Label><Input id="to" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
      <Filter id="group" label="Grup" all="Semua grup" value={group} onChange={setGroup} options={(data?.groups ?? []).map((g) => [String(g.id), g.name])} />
      <Filter id="product" label="Produk" all="Semua produk" value={product} onChange={setProduct} options={(data?.products ?? []).map((p) => [p.code, p.name])} />
    </section>
    {error ? <EmptyState title="Laporan tidak bisa dimuat" description={error.message} />
      : !data ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : <div className={cn('space-y-6 transition-opacity', isFetching && 'opacity-60')}>
        {data.running.length > 0 && <p className="text-sm text-muted-foreground">Belum selesai, jadi tidak ikut dihitung: {data.running.map((p, i) => <Fragment key={p.code}>{i > 0 && ', '}<Link className="text-primary hover:underline" to={`/admin/po/report/${p.code}`}>{p.name}</Link></Fragment>)}.</p>}
        {!data.periods.length ? <EmptyState title="Belum ada periode selesai" description="Tidak ada periode PO selesai yang cocok dengan filter ini." /> : <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="List dibayar" value={percent(data.figures)} note={`${formatNumber(data.figures.paid)} dari ${formatNumber(data.figures.qty)} barang`} />
            <Stat label="Omzet" value={rupiah(data.figures.revenue)} note="Setelah diskon, tanpa ongkir" />
            {data.figures.profit && <ProfitStat figures={data.figures} profit={data.figures.profit} />}
            <Stat label="Reseller ikut" value={formatNumber(data.partners.length)} note={`${formatNumber(data.periods.at(-1)!.payers)} membayar di periode terakhir`} />
          </div>
          {data.periods.length < 3 && <Alert><AlertDescription>Baru {formatNumber(data.periods.length)} periode selesai. Tren belum bisa disimpulkan sebelum ada tiga.</AlertDescription></Alert>}
          <section className="space-y-3 rounded-xl border bg-card p-4 break-inside-avoid">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Tren per periode</h2><p className="text-sm text-muted-foreground">{m.label}. {m.note}</p></div>
              <div className="flex gap-1 print:hidden">{(Object.keys(METRICS) as Metric[]).map((key) => <button key={key} type="button" aria-pressed={key === metric} onClick={() => setMetric(key)}
                className={cn('rounded-md px-3 py-1.5 text-sm', key === metric ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>{METRICS[key].label}</button>)}</div></div>
            <BarChart label={`${m.label} per periode`} format={m.format} height={200} empty="Belum ada yang dibayar."
              data={data.periods.map((p) => ({ label: MONTH.format(new Date(`${p.closedOn}T00:00:00Z`)), value: m.of(p.figures), detail: <>{p.name}<br />{formatNumber(p.figures.paid)} dari {formatNumber(p.figures.qty)} barang · {rupiah(p.figures.revenue)}</> }))} />
          </section>
          <Card title="Periode">
            <div className="overflow-hidden rounded-xl border bg-card"><table className={TABLE}>
              <thead><tr><th>Periode</th><th className={cn('text-right', WIDE)}>Reseller</th><th className={cn('text-right', WIDE)}>Komitmen</th><th className="text-right">Dibayar</th><th className="text-right">Omzet</th></tr></thead>
              <tbody className="divide-y">{[...data.periods].reverse().map((p) => <tr key={p.code}>
                <td><Link className="font-medium hover:text-primary hover:underline" to={`/admin/po/report/${p.code}`}>{p.name}</Link><p className="text-xs text-muted-foreground">Ditutup {dateLabel(p.closedOn)}</p></td>
                <td className={cn('text-right tabular-nums', WIDE)}>{formatNumber(p.partners)}</td><td className={cn('text-right tabular-nums', WIDE)}>{formatNumber(p.figures.qty)}</td>
                <td className="text-right tabular-nums">{percent(p.figures)}</td><td className="text-right font-medium tabular-nums whitespace-nowrap">{rupiah(p.figures.revenue)}</td></tr>)}</tbody>
            </table></div>
          </Card>
          <Card title="Reseller" note="Buka satu baris untuk riwayatnya di setiap periode. Lunas lewat perpanjangan dihitung terlambat.">
            <div className="overflow-hidden rounded-xl border bg-card"><table className={TABLE}>
              <thead><tr><th>Reseller</th><th className={cn('text-right', WIDE)}>Tepat waktu</th><th className={cn('text-right', WIDE)}>Dikurangi</th><th className="text-right">Dibayar</th><th className="text-right">Omzet</th></tr></thead>
              <tbody className="divide-y">{data.partners.map((p) => <PartnerRow key={p.key} partner={p} />)}</tbody>
            </table></div>
          </Card>
        </>}
      </div>}
  </div>
}

function PartnerRow({ partner: p }: { partner: PoReportPartner }) {
  const [open, setOpen] = useState(false)
  const onTime = `${formatNumber(p.onTime)} dari ${formatNumber(p.periods)}`
  return <>
    <tr>
      <td><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-start gap-1.5 text-left font-medium hover:text-primary">
        {open ? <ChevronDown className="mt-0.5 size-4 shrink-0" /> : <ChevronRight className="mt-0.5 size-4 shrink-0" />}{p.name}</button>
        <p className="pl-5.5 text-xs text-muted-foreground sm:hidden print:hidden">Tepat waktu {onTime}</p></td>
      <td className={cn('text-right tabular-nums', WIDE)}>{onTime}</td><td className={cn('text-right tabular-nums', WIDE)}>{p.reduced === null ? '–' : formatNumber(p.reduced)}</td>
      <td className="text-right tabular-nums">{percent(p.figures)}</td><td className="text-right font-medium tabular-nums whitespace-nowrap">{rupiah(p.figures.revenue)}</td>
    </tr>
    {open && <tr className="bg-muted/30"><td colSpan={5}><ul className="space-y-2 pl-5.5">{p.history.map((h) => <li key={h.code} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
      <Link className="hover:text-primary hover:underline" to={`/admin/po/report/${h.code}`}>{h.name}</Link>
      <span className="text-muted-foreground tabular-nums">{formatNumber(h.paid)} dari {formatNumber(h.qty)} dibayar · {rupiah(h.revenue)} · {h.onTime ? 'tepat waktu' : h.paid >= h.qty ? 'terlambat' : 'tidak lunas tepat waktu'}</span></li>)}
      {p.customer && allowed('customer.view') && <li><AdminLink className="text-sm text-primary hover:underline" to={`/admin/customer/${p.customer}/detail`}>Lihat pelanggan</AdminLink></li>}</ul></td></tr>}
  </>
}

function Filter({ id, label, all, value, options, onChange }: { id: string; label: string; all: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>
    <select id={id} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all}</option>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></div>
}

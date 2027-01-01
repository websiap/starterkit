/** @jsxImportSource react */
// Laporan > Penjualan (`/admin/report/sales`) and a product's report (`/admin/product/detail/:code`): period, Data,
// filters, the chart, and breakdowns by product, variation, customer, and province.
import { allowed, balanceOn, balanceUsed, useBalanceState } from '../access-client'
import { AdminLink } from './RequireAccess'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ExternalLink, Loader2 } from 'lucide-react'
import type { Product } from '@/features/shopkit/contract'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import {
  addDays, REPORT_DATA_LABELS, REPORT_METHOD_LABELS, REPORT_PAYMENT_LABELS, REPORT_SHIPPING_LABELS,
  type ReportData, type ReportMethod, type ReportPayment, type ReportRow, type ReportShipping, type SalesReport,
} from '@/features/shopkit/report'
import { BarChart } from '@/ui/BarChart'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { LabelFilter } from './OrderLabels'
import { REPORT_LINKS, SectionNav } from './SectionNav'

const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) }
const PRESETS: { label: string; range: (today: string) => [string, string] }[] = [
  { label: '7 hari', range: (t) => [addDays(t, -6), t] },
  { label: '30 hari', range: (t) => [addDays(t, -29), t] },
  { label: 'Bulan ini', range: (t) => [`${t.slice(0, 8)}01`, t] },
  { label: 'Bulan lalu', range: (t) => { const end = addDays(`${t.slice(0, 8)}01`, -1); return [`${end.slice(0, 8)}01`, end] } },
  { label: '90 hari', range: (t) => [addDays(t, -89), t] },
  { label: 'Tahun ini', range: (t) => [`${t.slice(0, 4)}-01-01`, t] },
]
const DAY_LABEL = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const MONTH_LABEL = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const pointLabel = (key: string) => key.length === 7 ? MONTH_LABEL.format(new Date(`${key}-01T00:00:00Z`)) : DAY_LABEL.format(new Date(`${key}T00:00:00Z`))

const { profit: _profit, ...rest } = REPORT_DATA_LABELS
const dataWithoutProfit = rest as typeof REPORT_DATA_LABELS

export default function SalesReportPage() {
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  return <div className="space-y-6">
    <PageHeader title="Laporan Penjualan" description={variationsOn ? 'Penjualan toko per periode, dengan rincian per produk, variasi, pelanggan, dan provinsi.' : 'Penjualan toko per periode, dengan rincian per produk, pelanggan, dan provinsi.'} />
    <SectionNav links={REPORT_LINKS} label="Laporan" />
    <Report product={null} />
  </div>
}

/** A product's report: its sales, by variation and customer. */
export function ProductReportPage() {
  const { code = '' } = useParams()
  const { data: product, error } = useQuery<Product>({ queryKey: [`/api/admin/shopkit/products/${code}`] })
  const back = { to: '/admin/product/list', label: 'Produk' }
  if (error) return <div className="space-y-6"><PageHeader title="Laporan Produk" back={back} /><EmptyState title="Produk tidak ditemukan" description={error.message} /></div>
  return <div className="space-y-6">
    <PageHeader title={product ? `Laporan ${product.name}` : 'Laporan Produk'} back={back}
      description={<>{code}{allowed('product.view') && <> · <AdminLink className="text-primary hover:underline" to={`/admin/product/edit/${code}`}>Edit produk</AdminLink></>}{product && product.visibility !== 'hidden' && !product.archivedAt && <> · <a className="inline-flex items-center gap-1 text-primary hover:underline" href={`/produk/${product.slug}`} target="_blank" rel="noopener noreferrer">Lihat di toko<ExternalLink className="size-3.5" /></a></>}</>} />
    <Report product={code} />
  </div>
}

function Report({ product }: { product: string | null }) {
  useBalanceState()
  const showBalanceMethod = balanceOn() || balanceUsed()
  const methodLabels = showBalanceMethod
    ? REPORT_METHOD_LABELS
    : (Object.fromEntries(Object.entries(REPORT_METHOD_LABELS).filter(([k]) => k !== 'balance')) as typeof REPORT_METHOD_LABELS)
  const today = localToday()
  const [[from, to], setRange] = useState<[string, string]>(() => PRESETS[1]!.range(today))
  const [data, setData] = useState<ReportData>('products')
  const [payment, setPayment] = useState<ReportPayment>('valid')
  const [shipping, setShipping] = useState<ReportShipping>('all')
  const [method, setMethod] = useState<ReportMethod>('all')
  const [label, setLabel] = useState('')
  const [tab, setTab] = useState(() => (product ? 'variation' : 'product'))
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  const params = new URLSearchParams({ from, to, data, payment, shipping, method, ...(product ? { product } : {}), ...(label ? { label } : {}) })
  const { data: report, error, isFetching } = useQuery<SalesReport>({ queryKey: [`/api/admin/shopkit/reports/sales?${params}`], placeholderData: keepPreviousData })
  const showVariations = variationsOn || (!!report && report.byVariation.some((row) => !row.key.endsWith('|')))
  const activeTab = tab === 'variation' && !showVariations ? (product ? 'customer' : 'product') : tab
  const money = data !== 'orders'
  const fmt = (v: number) => money ? rupiah(v) : formatNumber(v)
  const short = (v: number) => !money ? formatNumber(v) : v >= 1_000_000 ? `${formatNumber(Math.round(v / 100_000) / 10)} jt` : v >= 1000 ? `${formatNumber(Math.round(v / 1000))} rb` : formatNumber(v)

  return <div className="space-y-6">
    <section className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap gap-1">{PRESETS.map((p) => { const [f, t] = p.range(today); const on = f === from && t === to
        return <button key={p.label} type="button" onClick={() => setRange([f, t])} aria-pressed={on}
          className={cn('rounded-md px-3 py-1.5 text-sm', on ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>{p.label}</button> })}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[9.5rem_9.5rem_minmax(12rem,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="space-y-1.5"><Label htmlFor="from">Dari</Label><Input id="from" type="date" value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} /></div>
        <div className="space-y-1.5"><Label htmlFor="to">Sampai</Label><Input id="to" type="date" value={to} min={from} onChange={(e) => e.target.value && setRange([from, e.target.value])} /></div>
        <Select id="data" label="Data" value={data} labels={allowed('product.cost') ? REPORT_DATA_LABELS : dataWithoutProfit} onChange={setData} />
        <Select id="payment" label="Status Pembayaran" value={payment} labels={REPORT_PAYMENT_LABELS} onChange={setPayment} />
        <Select id="shipping" label="Status Pengiriman" value={shipping} labels={REPORT_SHIPPING_LABELS} onChange={setShipping} />
        <Select id="method" label="Metode" value={method} labels={methodLabels} onChange={setMethod} />
      </div>
      <LabelFilter value={label} onChange={setLabel} className="h-9 w-full sm:w-64" />
    </section>

    {error ? <EmptyState title="Laporan tidak bisa dimuat" description={error.message} />
      : !report ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : <div className={cn('space-y-6 transition-opacity', isFetching && 'opacity-60')}>
        <div className={cn('grid gap-3 sm:grid-cols-2', !product && report.totals.balanceUsed > 0 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
          <Stat label={REPORT_DATA_LABELS[data]} value={fmt(report.totals.value)} strong />
          <Stat label="Order" value={formatNumber(report.totals.orders)} note={`${formatNumber(report.totals.qty)} barang`} />
          <Stat label={product ? 'Penjualan produk' : 'Harga Total'} value={rupiah(report.totals.total)} note={product ? 'Setelah diskon' : 'Termasuk ongkir dan kode unik'} />
          {!product && report.totals.balanceUsed > 0 && <Stat label="Dibayar dengan saldo" value={rupiah(report.totals.balanceUsed)} note="Termasuk dalam Harga Total" />}
          {allowed('product.cost') && <Stat label="Laba dikurangi Diskon" value={rupiah(report.totals.profit)} note="Dari barang yang punya harga modal" />}
        </div>
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="font-medium">{REPORT_DATA_LABELS[data]} per {report.bucket === 'day' ? 'hari' : 'bulan'}</h2>
          <BarChart label={`${REPORT_DATA_LABELS[data]} per ${report.bucket === 'day' ? 'hari' : 'bulan'}`} format={short} height={220} empty="Belum ada penjualan di periode ini."
            data={report.series.map((p) => ({ label: pointLabel(p.key), value: p.value, detail: <>{fmt(p.value)} · {formatNumber(p.orders)} order</> }))} />
        </section>
        <Tabs value={activeTab} onValueChange={setTab} className="space-y-3">
          <TabsList>
            {!product && <TabsTrigger value="product">Produk</TabsTrigger>}
            {showVariations && <TabsTrigger value="variation">Variasi</TabsTrigger>}
            <TabsTrigger value="customer">Pelanggan</TabsTrigger>
            <TabsTrigger value="province">Provinsi</TabsTrigger>
          </TabsList>
          {!product && <TabsContent value="product"><Breakdown rows={report.byProduct} fmt={fmt} head="Produk" link={(row) => row.key.startsWith('P-') ? `/admin/product/detail/${row.key}` : null} /></TabsContent>}
          {showVariations && <TabsContent value="variation"><Breakdown rows={report.byVariation} fmt={fmt} head="Variasi" /></TabsContent>}
          <TabsContent value="customer"><Breakdown rows={report.byCustomer} fmt={fmt} head="Pelanggan" link={(row) => row.key.startsWith('C-') ? `/admin/customer/${row.key}/detail` : null} /></TabsContent>
          <TabsContent value="province"><Breakdown rows={report.byProvince} fmt={fmt} head="Provinsi" /></TabsContent>
        </Tabs>
      </div>}
  </div>
}

function Select<T extends string>({ id, label, value, labels, onChange }: { id: string; label: string; value: T; labels: Record<T, string>; onChange: (value: T) => void }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>
    <select id={id} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {(Object.keys(labels) as T[]).map((key) => <option key={key} value={key}>{labels[key]}</option>)}
    </select></div>
}

function Stat({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return <div className={cn('rounded-xl border bg-card p-4', strong && 'border-primary/40')}>
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className={cn('mt-1 text-xl font-semibold tabular-nums', strong && 'text-primary')}>{value}</p>
    {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
  </div>
}

function Breakdown({ rows, fmt, head, link }: { rows: ReportRow[]; fmt: (v: number) => string; head: string; link?: (row: ReportRow) => string | null }) {
  if (!rows.length) return <EmptyState title="Belum ada data" description="Tidak ada penjualan yang cocok dengan periode dan filter ini." />
  const max = Math.max(...rows.map((r) => r.value), 1)
  return <div className="overflow-hidden rounded-xl border bg-card">
    <table className="w-full text-sm">
      <thead className="border-b bg-muted/40 text-left text-muted-foreground"><tr>
        <th className="px-3 py-2 font-medium sm:px-4">{head}</th><th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Barang</th>
        <th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Order</th><th className="px-3 py-2 text-right font-medium sm:px-4">Nilai</th>
      </tr></thead>
      <tbody className="divide-y">{rows.map((row) => { const to = link?.(row)
        return <tr key={row.key}>
          <td className="px-3 py-2 sm:px-4 sm:py-2.5"><div className="min-w-0 space-y-1">{to ? <Link className="break-words font-medium hover:underline" to={to}>{row.label}</Link> : <span className="break-words font-medium">{row.label}</span>}
            <p className="text-xs text-muted-foreground sm:hidden">{formatNumber(row.qty)} barang · {formatNumber(row.orders)} order</p>
            <div className="h-1 rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} /></div></div></td>
          <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{formatNumber(row.qty)}</td>
          <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{formatNumber(row.orders)}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right align-top font-medium tabular-nums sm:px-4 sm:py-2.5 sm:align-middle">{fmt(row.value)}</td>
        </tr> })}</tbody>
    </table>
  </div>
}

/** @jsxImportSource react */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Banknote, Eye, MousePointerClick, PackageCheck } from 'lucide-react'
import { BarChart } from '@/ui/BarChart'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { formatNumber } from '@/ui/number'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { rp } from '../product'
import { conversion, readPeriod, STAT_PERIODS, type StatPeriod, type Stats } from '../stat'
import { BLOCK_LABELS } from './labels'
import { PeriodTabs } from './PeriodTabs'

const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const count = (n: number) => formatNumber(n)
// The chart's axis halves its top, which may leave a fraction; counts are whole.
const axis = (n: number) => (Number.isInteger(n) ? formatNumber(n) : '')

// Statistik (SPEC 13): `?hari=7|30|90`, and `?blok=<id>` for one block, opened from its menu in Halaman Saya.
export default function Statistik() {
  const [params, setParams] = useSearchParams()
  const period = readPeriod(params.get('hari'))
  const blockId = params.get('blok')
  const query = new URLSearchParams({ hari: String(period), ...(blockId === null ? {} : { blok: blockId }) })
  const { data, error } = useQuery<Stats>({ queryKey: [`/api/admin/kios/statistik?${query}`], placeholderData: keepPreviousData })
  const choose = (p: StatPeriod) => setParams((old) => { old.set('hari', String(p)); return old }, { replace: true })
  const showAll = () => setParams((old) => { old.delete('blok'); return old })

  const block = blockId === null ? null : data?.block
  // Only a product has views and sales of its own; another block has clicks.
  const product = !block || block.type === 'product'
  return <div className="space-y-6">
    <PageHeader title="Statistik" description={block ? `${BLOCK_LABELS[block.type].label}: ${block.name || 'tanpa judul'}` : 'Pengunjung dan penjualan toko.'}
      actions={<><PeriodTabs value={period} options={STAT_PERIODS} onChange={choose} />{blockId !== null && <Button variant="outline" onClick={showAll}>Semua statistik</Button>}</>} />
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>
      : <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {product && <StatCard label="Dilihat" icon={Eye} value={count(data.totals.views)} />}
          <StatCard label="Klik" icon={MousePointerClick} value={count(data.totals.clicks)} />
          {product && <StatCard label="Terjual" icon={PackageCheck} value={count(data.totals.sold)} hint={`${count(data.totals.orders)} pesanan lunas`} />}
          {product && <StatCard label="Pendapatan" icon={Banknote} value={rp(data.totals.revenue)} />}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          {product && <Days title="Dilihat per hari" data={data} value="views" />}
          <Days title="Klik per hari" data={data} value="clicks" />
        </div>
        {!block && <Clicks data={data} />}
        {product && <Products data={data} />}
      </>}
  </div>
}

function Days({ title, data, value }: { title: string; data: Stats; value: 'views' | 'clicks' }) {
  return <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
    <h2 className="font-semibold">{title}</h2>
    <BarChart label={title} format={axis} height={160} data={data.days.map((d) => ({ label: dayLabel.format(Date.parse(d.day)), value: d[value] }))} />
  </section>
}

function Clicks({ data: { blocks, deletedClicks } }: { data: Stats }) {
  const rows = [
    ...blocks.map((b) => ({ key: String(b.id), name: b.name || BLOCK_LABELS[b.type].label, type: BLOCK_LABELS[b.type].label, clicks: b.clicks })),
    ...(deletedClicks ? [{ key: 'deleted', name: 'Blok yang sudah dihapus', type: '', clicks: deletedClicks }] : []),
  ]
  const max = Math.max(1, ...rows.map((r) => r.clicks))
  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <h2 className="font-semibold">Klik per blok</h2>
    {rows.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada klik.</p> : <ul className="space-y-3">
      {rows.map((r) => <li key={r.key} className="space-y-1">
        <div className="flex items-baseline gap-3 text-sm">
          <span className="min-w-0 flex-1 truncate">{r.name}{r.type && r.type !== r.name && <span className="text-muted-foreground"> · {r.type}</span>}</span>
          <span className="font-medium tabular-nums">{count(r.clicks)}</span>
        </div>
        <div className="h-1.5 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${(r.clicks / max) * 100}%` }} /></div>
      </li>)}
    </ul>}
  </section>
}

function Products({ data: { products } }: { data: Stats }) {
  if (!products.length) return <section className="space-y-4 rounded-xl border bg-card p-5"><h2 className="font-semibold">Produk</h2><p className="text-sm text-muted-foreground">Belum ada produk.</p></section>
  const right = 'px-4 py-3 text-right tabular-nums whitespace-nowrap'
  return <section className="space-y-2">
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-xl text-sm">
        <caption className="sr-only">Statistik per produk</caption>
        <thead className="border-b text-muted-foreground"><tr>
          <th scope="col" className="px-4 py-3 text-left font-medium">Produk</th>
          {['Dilihat', 'Terjual', 'Jumlah', 'Konversi'].map((h) => <th key={h} scope="col" className="px-4 py-3 text-right font-medium">{h}</th>)}
        </tr></thead>
        <tbody className="divide-y">{products.map((p) => <tr key={p.id}>
          <td className="px-4 py-3">{p.title}{p.deleted && <span className="text-muted-foreground"> (dihapus)</span>}</td>
          <td className={right}>{count(p.views)}</td><td className={right}>{count(p.sold)}</td><td className={right}>{rp(p.amount)}</td><td className={right}>{conversion(p)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="text-xs text-muted-foreground">Konversi: pesanan lunas dibanding jumlah halaman produk dilihat.</p>
  </section>
}

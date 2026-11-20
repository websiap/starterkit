/** @jsxImportSource react */
// The reports plugin's part of the home page (F6 S6): profit and the twelve-month chart above the plugins' own cards,
// what falls due soon and what was posted last below them.
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { BarChart, type BarDatum } from '@/ui/BarChart'
import { StatCard } from '@/ui/StatCard'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import type { Dashboard, DueItem } from '../contract'

const useDashboard = () => useQuery<Dashboard | null>({ queryKey: ['/api/reports/dashboard'], retry: false })

const MONTH = new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const monthLabel = (month: string) => MONTH.format(new Date(`${month}-01T00:00:00Z`))
const COMPACT = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const TIME = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })

/** Net profit this month against last month, and income against expense for twelve months. Nothing while it cannot load. */
export function ProfitAndChart() {
  const { format } = useMoney()
  const { data, isPending } = useDashboard()
  if (isPending) return <Skeleton className="h-64 w-full" />
  if (!data) return null
  const { profit } = data
  const diff = profit.thisMonth - profit.lastMonth
  // The change is relative to the size of last month's profit, so a loss that shrinks reads as an improvement.
  const delta = profit.lastMonth === 0 ? null : diff / Math.abs(profit.lastMonth)
  const series = (pick: 'income' | 'expense'): BarDatum[] => data.months.map((month) => ({ label: monthLabel(month.month), value: Math.max(0, month[pick]), detail: format(month[pick]) }))
  const monthly = `/app/reports/profit-loss?from=${profit.thisPeriod.from}&to=${profit.thisPeriod.to}&compare=monthly`

  return <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3">
      <Link to={`/app/reports/profit-loss?from=${profit.thisPeriod.from}&to=${profit.thisPeriod.to}`} className="rounded-lg transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <StatCard label="Laba bulan ini" value={<span className={profit.thisMonth < 0 ? 'text-destructive' : undefined}>{format(profit.thisMonth)}</span>} delta={delta}
          hint={<>Bulan lalu {format(profit.lastMonth)} ({diff >= 0 ? '+' : '−'}{format(Math.abs(diff))})</>} />
      </Link>
      <Card className="sm:col-span-2">
        <CardHeader>
          <CardTitle><Link to={monthly} className="hover:text-primary hover:underline">Pendapatan dan beban</Link></CardTitle>
          <CardDescription>12 bulan terakhir, dalam rupiah. Beban: harga pokok, beban operasional, dan beban lain-lain.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1"><p className="text-xs font-medium text-muted-foreground">Pendapatan</p><BarChart data={series('income')} label="Pendapatan per bulan" format={(value) => COMPACT.format(value)} height={140} /></div>
          <div className="space-y-1"><p className="text-xs font-medium text-muted-foreground">Beban</p><BarChart data={series('expense')} label="Beban per bulan" format={(value) => COMPACT.format(value)} height={140} /></div>
        </CardContent>
      </Card>
    </div>
  </div>
}

function DueList({ title, items, count, path }: { title: string; items: DueItem[]; count: number; path: string }) {
  const { format } = useMoney()
  return <Card>
    <CardHeader><CardTitle>{title}</CardTitle><CardDescription>Jatuh tempo dari hari ini sampai 7 hari ke depan.</CardDescription></CardHeader>
    <CardContent>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> : <ul className="divide-y text-sm">
        {items.map((item) => <li key={item.id}>
          <Link to={`${path}?view=${item.id}`} className="flex items-center justify-between gap-4 py-2 hover:text-primary">
            <span className="min-w-0"><span className="font-medium">{item.number}</span> <span className="text-muted-foreground">{item.contact_name}</span>
              <span className="block text-xs text-muted-foreground">Jatuh tempo {formatDate(item.due_date)}</span></span>
            <span className="tabular-nums">{format(item.balance)}</span>
          </Link>
        </li>)}
      </ul>}
      {count > items.length && <p className="pt-2 text-sm"><Link className="underline-offset-2 hover:underline" to={path}>Lihat semua {count}</Link></p>}
    </CardContent>
  </Card>
}

/** Invoices and bills due in the next seven days, and the ten sources posted last. */
export function ActivityLists() {
  const { format } = useMoney()
  const { data, isPending } = useDashboard()
  if (isPending) return <Skeleton className="h-48 w-full" />
  if (!data) return null
  return <div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-2">
      <DueList title="Faktur segera jatuh tempo" items={data.dueSoon.invoices} count={data.dueSoon.invoiceCount} path="/app/invoices" />
      <DueList title="Tagihan segera jatuh tempo" items={data.dueSoon.bills} count={data.dueSoon.billCount} path="/app/bills" />
    </div>
    <Card>
      <CardHeader><CardTitle>Aktivitas terakhir</CardTitle><CardDescription>Transaksi yang terakhir dicatat atau diubah.</CardDescription></CardHeader>
      <CardContent>
        {data.recent.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada transaksi.</p> : <ul className="divide-y text-sm">
          {data.recent.map((item) => {
            const source = sourceLink(item.source_type, item.source_id)
            const row = <>
              <span className="min-w-0"><span className="font-medium">{item.number ?? source.label}</span> <span className="text-muted-foreground">{source.label}</span>
                <span className="block text-xs text-muted-foreground">Tanggal {formatDate(item.date)} · dicatat {TIME.format(new Date(item.posted_at))}</span></span>
              <span className="tabular-nums">{format(item.amount)}</span>
            </>
            return <li key={`${item.source_type}:${item.source_id}`}>
              {source.href ? <Link to={source.href} className="flex items-center justify-between gap-4 py-2 hover:text-primary">{row}</Link> : <div className="flex items-center justify-between gap-4 py-2">{row}</div>}
            </li>
          })}
        </ul>}
      </CardContent>
    </Card>
  </div>
}

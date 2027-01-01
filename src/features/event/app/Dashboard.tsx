/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Banknote, CalendarPlus, CheckCircle2, Circle, Plus, Receipt, ShoppingCart, Ticket, Users, Wallet } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { DASHBOARD_PERIODS, isDashboardPeriod, type OrganizerDashboard, type UpcomingDate } from '../contract'
import { CreateEventDialog } from './CreateEventDialog'
import { formatDay, formatTime, fromNow, useCanManage } from './format'
import { Kpis, PeriodSelect, RecentOrders, SalesChart, type Kpi } from './stats'
import { AllRefunds } from './WaitingRefunds'

const KPIS: Kpi[] = [
  { key: 'gross', label: 'Penjualan kotor', money: true, icon: Banknote },
  { key: 'orders', label: 'Pesanan', icon: ShoppingCart },
  { key: 'attendees', label: 'Peserta', icon: Users },
  { key: 'tickets', label: 'Tiket terjual', icon: Ticket },
  { key: 'tax', label: 'Pajak', money: true, icon: Receipt },
  { key: 'fee', label: 'Biaya', money: true, icon: Wallet },
]

/** `/app` (SPEC: "Organizer dashboard"): KPIs for a period against the one before, sales, next dates, latest orders. */
export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const wanted = params.get('periode')
  const period = isDashboardPeriod(wanted) ? wanted : '30-hari'
  const { data, error, isPending } = useQuery<OrganizerDashboard>({ queryKey: [`/api/acara/dasbor?periode=${period}`], placeholderData: (previous) => previous })

  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (data && !data.has_events) return <div className="space-y-6">
    <PageHeader title="Dasbor" description="Ringkasan penjualan dan acara mendatang Anda." />
    <Welcome data={data} />
  </div>

  return <div className="space-y-6">
    <PageHeader title="Dasbor" description="Ringkasan penjualan dan acara mendatang Anda."
      actions={<PeriodSelect value={period} options={DASHBOARD_PERIODS} onChange={(value) => setParams(value === '30-hari' ? {} : { periode: value }, { replace: true })} />} />
    <AllRefunds />
    <Kpis kpis={KPIS} summary={data} loading={isPending} />
    {data ? <SalesChart summary={data} /> : <Skeleton className="h-72 w-full rounded-xl" />}
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      {data ? <Upcoming dates={data.upcoming} /> : <Skeleton className="h-64 rounded-xl" />}
      {data ? <RecentOrders title="Pesanan terbaru" orders={data.recent} showEvent /> : <Skeleton className="h-64 rounded-xl" />}
    </div>
  </div>
}

/** First run: what to do before the first event sells. */
function Welcome({ data }: { data: OrganizerDashboard }) {
  const canManage = useCanManage()
  const [creating, setCreating] = useState(false)
  const steps = [
    { done: data.setup.profile, title: 'Lengkapi profil penyelenggara', text: 'Tentang dan kontak tampil di halaman depan.', to: '/admin/settings' },
    { done: data.setup.payments, title: 'Siapkan pembayaran', text: 'Duitku untuk pembayaran online, atau instruksi transfer manual.', to: '/admin/pembayaran' },
  ]
  return <section className="rounded-xl border bg-card p-6" aria-labelledby="welcome-title">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted"><CalendarPlus className="size-5 text-muted-foreground" /></div>
        <div className="space-y-1">
          <h2 id="welcome-title" className="text-lg font-semibold">Selamat datang</h2>
          <p className="max-w-prose text-sm text-muted-foreground">Buat acara pertama Anda: tambahkan tiket, atur halamannya, lalu publikasikan. Penjualan dan peserta akan tampil di sini.</p>
        </div>
      </div>
      {canManage && <Button onClick={() => setCreating(true)}><Plus />Buat acara</Button>}
    </div>
    {canManage && <ol className="mt-6 divide-y border-t">
      {steps.map((step) => <li key={step.title} className="flex items-center justify-between gap-4 py-3">
        <div className="flex items-start gap-3">
          {step.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-label="Selesai" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label="Belum" />}
          <div><p className={cn('text-sm font-medium', step.done && 'text-muted-foreground')}>{step.title}</p><p className="text-sm text-muted-foreground">{step.text}</p></div>
        </div>
        {!step.done && <Button size="sm" variant="outline" asChild><Link to={step.to}>Atur</Link></Button>}
      </li>)}
    </ol>}
    <CreateEventDialog open={creating} onOpenChange={setCreating} />
  </section>
}

function Upcoming({ dates }: { dates: UpcomingDate[] }) {
  return <section className="rounded-xl border bg-card" aria-labelledby="upcoming-title">
    <header className="flex items-center justify-between gap-2 border-b px-5 py-3">
      <h2 id="upcoming-title" className="font-semibold">Acara mendatang</h2>
      <Link to="/app/acara" className="text-sm text-muted-foreground hover:text-foreground">Lihat semua →</Link>
    </header>
    {dates.length === 0
      ? <p className="px-5 py-6 text-sm text-muted-foreground">Belum ada jadwal mendatang.</p>
      : <ul className="divide-y">{dates.map((date) => {
        const share = date.capacity ? Math.min(1, date.sold / date.capacity) : null
        return <li key={date.date_id}>
          <Link to={`/app/acara/${date.event_id}`} className="block space-y-2 px-5 py-3 hover:bg-muted/50">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{date.title}</p>
                <p className="text-sm text-muted-foreground">{formatDay(date.starts_at, date.timezone)} · {formatTime(date.starts_at, date.timezone)}{date.label ? ` · ${date.label}` : ''} · {fromNow(date.starts_at)}</p>
              </div>
              {date.status === 'draft' && <Badge variant="outline">Draf</Badge>}
            </div>
            <div className="flex items-center gap-3">
              {share !== null && <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} /></div>}
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{date.capacity !== null ? `${date.sold} dari ${date.capacity} terjual` : `${date.sold} terjual`}</span>
            </div>
          </Link>
        </li>
      })}</ul>}
  </section>
}

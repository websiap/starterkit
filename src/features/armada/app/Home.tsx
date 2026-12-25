/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { CalendarClock, CalendarPlus, Car, ClipboardCheck, KeyRound, Timer } from 'lucide-react'
import type { Home as Answer } from '@/features/armada/contract'
import { durationText, MINUTE } from '@/features/armada/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { StatCard } from '@/ui/StatCard'
import { AreaLink } from './AreaLink'
import { BookingStatus } from './BookingStatus'
import { useOffice } from './office'

export default function Home() {
  const { user } = useOutletContext<Workspace>(), office = useOffice()
  const { data, error } = useQuery<Answer>({ queryKey: ['/api/armada/home'] })
  const figures = data?.figures, loading = !data && !error
  return <div className="space-y-6">
    <PageHeader title={`Halo, ${user.display_name || user.username}`} description="Pemesanan mobil kantor." actions={<Button asChild><AreaLink to="/app/pesan"><CalendarPlus />Pesan Mobil</AreaLink></Button>} />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!!data?.waiting && <AreaLink to="/app/semua-pesanan" className="flex items-center gap-3 rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm font-medium hover:bg-warning/10">
      <ClipboardCheck className="size-5 text-warning" />{data.waiting} pesanan menunggu persetujuan</AreaLink>}
    <Card>
      <CardHeader><CardTitle>Pesanan Anda</CardTitle></CardHeader>
      <CardContent>
        {loading && <Skeleton className="h-16 w-full" />}
        {data && !data.own.length && <p className="text-sm text-muted-foreground">Belum ada pesanan yang berjalan atau akan datang.</p>}
        {!!data?.own.length && <ul className="divide-y">{data.own.map((booking) => <li key={booking.id}>
          <AreaLink to={`/app/pesanan/${booking.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm hover:text-primary">
            <span><span className="block font-medium">{booking.car.name}</span><span className="text-muted-foreground">{office.range(booking.starts_at, booking.ends_at)}</span></span>
            <BookingStatus booking={booking} />
          </AreaLink>
        </li>)}</ul>}
      </CardContent>
    </Card>
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Total mobil" icon={Car} loading={loading} value={figures?.cars ?? '—'} />
      <StatCard label="Sedang dipakai" icon={KeyRound} loading={loading} value={figures?.in_use ?? '—'} />
      <StatCard label="Pesanan mendatang" icon={CalendarClock} loading={loading} value={figures?.upcoming ?? '—'} />
      <StatCard label="Rata-rata durasi" icon={Timer} loading={loading} hint="30 hari terakhir"
        value={<span className="text-lg">{figures && figures.average_minutes !== null ? durationText(figures.average_minutes * MINUTE) : '—'}</span>} />
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Card><CardHeader><CardTitle>Mobil terpopuler</CardTitle><p className="text-sm text-muted-foreground">Jumlah pesanan, 30 hari terakhir</p></CardHeader>
        <CardContent>{figures ? <Bars empty="Belum ada pesanan." items={figures.popular.map((car) => ({ label: car.name, note: car.plate, value: car.bookings }))} /> : loading && <Skeleton className="h-48 w-full" />}</CardContent></Card>
      <Card><CardHeader><CardTitle>Status mobil</CardTitle><p className="text-sm text-muted-foreground">Saat ini</p></CardHeader>
        <CardContent>{figures ? <Bars empty="Belum ada mobil." items={[{ label: 'Dipakai', value: figures.in_use }, { label: 'Tersedia', value: figures.free }, { label: 'Tidak tersedia', value: figures.cars - figures.in_use - figures.free }]} /> : loading && <Skeleton className="h-48 w-full" />}</CardContent></Card>
    </div>
  </div>
}

/** A bar per name. The names stand above their bars, so long ones fit a phone (the starter's BarChart puts them on an axis). */
function Bars({ items, empty }: { items: { label: string; note?: string; value: number }[]; empty: string }) {
  const most = Math.max(...items.map((item) => item.value), 0)
  if (!most) return <p className="text-sm text-muted-foreground">{empty}</p>
  return <ul className="space-y-4">{items.map((item) => <li key={item.label + item.note} className="space-y-1.5 text-sm">
    <div className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.label} {item.note && <span className="text-muted-foreground">{item.note}</span>}</span><span className="font-medium tabular-nums">{item.value}</span></div>
    <div className="h-2 rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${(item.value / most) * 100}%` }} /></div>
  </li>)}</ul>
}

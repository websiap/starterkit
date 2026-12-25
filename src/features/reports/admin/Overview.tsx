/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarOff, Clock, UserCheck, UserX } from 'lucide-react'
import { dayOf, longDate } from '@/features/attendance/app/format'
import type { DashboardSummary } from '@/features/reports/contract'
import type { UserStats } from '@/features/auth/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import type { Workspace } from '@/ui/shared'

function Tile({ to, label, value, hint, icon: Icon }: { to: string; label: string; value: number | undefined; hint?: string; icon: typeof UserCheck }) {
  return <Link to={to} className="group block rounded-xl outline-offset-4">
    <Card className="h-full transition-colors group-hover:bg-accent/40">
      <CardHeader>
        <CardDescription className="flex items-center gap-2"><Icon className="size-4" />{label}</CardDescription>
        <CardTitle className="text-3xl tabular-nums">{value ?? <Skeleton className="h-9 w-16" />}</CardTitle>
        {hint && <CardDescription>{hint}</CardDescription>}
      </CardHeader>
    </Card>
  </Link>
}

/** The accounts at a glance (the starter's dashboard tiles), linked to /admin/users. */
const USER_TILES: { key: keyof UserStats; label: string }[] = [
  { key: 'total', label: 'Total pengguna' },
  { key: 'admins', label: 'Admin' },
  { key: 'inactive', label: 'Nonaktif' },
  { key: 'mustChange', label: 'Wajib ganti sandi' },
]

/** Today's attendance at a glance. Refreshes by itself every minute. */
export default function Overview() {
  const { user } = useOutletContext<Workspace>()
  const { data, error } = useQuery<DashboardSummary>({ queryKey: ['/api/admin/dashboard'], refetchInterval: 60_000 })
  const { data: stats } = useQuery<UserStats>({ queryKey: ['/api/admin/users/stats'] })
  const day = (query = '') => `/admin/reports?from=${data?.from ?? ''}&to=${data?.to ?? ''}${query}`

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <p className="text-sm text-muted-foreground">Halo, {user.username}. {data ? <>Ringkasan {longDate.format(dayOf(data.date))}, dari {data.total} karyawan aktif.{data.day_off && ` Hari ini libur: ${data.day_off}.`}</> : 'Memuat ringkasan hari ini…'}</p>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Tile to={day()} label="Hadir" value={data?.present} hint={data ? [`${data.still_in} belum pulang`, data.waiting > 0 && `${data.waiting} menunggu persetujuan`].filter(Boolean).join(', ') : undefined} icon={UserCheck} />
      <Tile to={day('&status=late')} label="Terlambat" value={data?.late} icon={Clock} />
      <Tile to="/admin/leave?status=approved" label="Izin hari ini" value={data?.on_leave} icon={CalendarOff} />
      <Tile to="/admin/employees" label="Belum hadir" value={data?.absent} hint={data && data.off > 0 ? `${data.off} libur` : undefined} icon={UserX} />
    </div>

    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Belum hadir hari ini</CardTitle><CardDescription>Belum check-in, tidak sedang izin, dan tidak libur. Jam shift bisa saja belum dimulai.</CardDescription></CardHeader>
        <CardContent>
          {!data && !error && <Skeleton className="h-24" />}
          {data && data.absent_list.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada: karyawan aktif sudah hadir, sedang izin, atau libur.</p>}
          {data && data.absent_list.length > 0 && <>
            <ul className="divide-y text-sm" aria-label="Karyawan yang belum hadir">
              {data.absent_list.map((employee) => <li key={employee.user_id} className="flex items-center justify-between gap-3 py-2">
                <span className="font-medium">{employee.name}</span>
                <span className="text-muted-foreground tabular-nums">{employee.shift ? `${employee.shift} · ${employee.start_time}` : 'Belum ada shift'}</span>
              </li>)}
            </ul>
            {data.absent > data.absent_list.length && <p className="mt-3 text-xs text-muted-foreground">Dan {data.absent - data.absent_list.length} lainnya.</p>}
          </>}
        </CardContent>
      </Card>

      <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Perlu dicek</CardTitle><CardDescription>{data ? (data.review ? `${data.review} hal menunggu: absen di luar area, laporan karyawan, atau lembur yang belum diselesaikan.` : 'Tidak ada yang menunggu.') : 'Memuat…'}</CardDescription></CardHeader>
        <CardContent>
          <Link to="/admin/review" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Buka Perlu dicek<ArrowRight className="size-4" /></Link>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Izin menunggu keputusan</CardTitle><CardDescription>{data ? `${data.pending_leave} pengajuan perlu ditinjau.` : 'Memuat…'}</CardDescription></CardHeader>
        <CardContent>
          <Link to="/admin/leave?status=pending" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Tinjau pengajuan<ArrowRight className="size-4" /></Link>
        </CardContent>
      </Card>
      </div>
    </div>

    <section className="space-y-3" aria-label="Pengguna">
      <h2 className="text-sm font-medium text-muted-foreground">Pengguna</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {USER_TILES.map(({ key, label }) => <Link key={key} to="/admin/users" className="group block rounded-xl outline-offset-4">
          <Card className="h-full transition-colors group-hover:bg-accent/40"><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-3xl tabular-nums">{stats ? stats[key] : <Skeleton className="h-9 w-16" />}</CardTitle></CardHeader></Card>
        </Link>)}
      </div>
    </section>
  </div>
}

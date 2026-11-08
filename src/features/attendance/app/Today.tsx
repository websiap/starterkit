/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock, LogIn, LogOut, MapPin, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { distanceMeters, MAX_ACCURACY_M, type AttendanceRecord, type Position, type TodayStatus } from '@/features/attendance/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { request, type Workspace } from '@/ui/shared'
import { clock, clockWithSeconds, dayOf, duration, longDate } from './format'

type Fix = { position: Position | null; error: string | null }

/** Follows the device position while the page is open, so the button always uses the fix the user can see. */
function usePosition(enabled: boolean): Fix {
  const [fix, setFix] = useState<Fix>({ position: null, error: null })
  useEffect(() => {
    if (!enabled) return
    if (!navigator.geolocation) { setFix({ position: null, error: 'Peramban ini tidak mendukung lokasi.' }); return }
    const id = navigator.geolocation.watchPosition(
      (p) => setFix({ position: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }, error: null }),
      (e) => setFix((previous) => ({ ...previous, error: e.code === e.PERMISSION_DENIED ? 'Akses lokasi ditolak. Izinkan lokasi di pengaturan peramban lalu muat ulang halaman.' : 'Tidak bisa membaca lokasi. Coba lagi sebentar.' })),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [enabled])
  return fix
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [])
  return now
}

function Notice({ children }: { children: string }) {
  return <Alert role="status"><TriangleAlert /><AlertDescription>{children}</AlertDescription></Alert>
}

function RecordSummary({ record, timeZone, now }: { record: AttendanceRecord; timeZone: string; now: number }) {
  const time = clock(timeZone)
  return <dl className="grid grid-cols-2 gap-4 text-sm">
    <div><dt className="text-muted-foreground">Masuk</dt><dd className="flex items-center gap-2 text-xl font-semibold tabular-nums">{time.format(new Date(record.check_in_at))}{record.late && <Badge variant="destructive">Terlambat</Badge>}</dd></div>
    <div><dt className="text-muted-foreground">Pulang</dt><dd className="text-xl font-semibold tabular-nums">{record.check_out_at ? time.format(new Date(record.check_out_at)) : '–'}</dd></div>
    <div><dt className="text-muted-foreground">Lokasi</dt><dd>{record.location_name ?? '–'}</dd></div>
    <div><dt className="text-muted-foreground">Durasi</dt><dd className="tabular-nums">{duration(record.check_in_at, record.check_out_at ?? now)}{!record.check_out_at && ' (berjalan)'}</dd></div>
  </dl>
}

export default function Today() {
  const { user } = useOutletContext<Workspace>()
  const { data: today, error } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const ready = Boolean(today?.employee?.shift && today.employee.locations.length)
  const fix = usePosition(ready)
  const now = useNow()
  const [busy, setBusy] = useState(false)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!today) return <Skeleton className="h-96 max-w-xl" />

  const { employee, record } = today
  const zone = today.timezone
  if (!employee) return <div className="max-w-xl space-y-4">
    <h1 className="text-2xl font-semibold tracking-tight">Absen</h1>
    <Notice>{user.role === 'admin' ? 'Akun admin hanya mengelola data. Absen dilakukan oleh karyawan.' : 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.'}</Notice>
  </div>

  const open = record !== null && record.check_out_at === null
  const done = record !== null && record.check_out_at !== null
  const nearest = fix.position ? employee.locations.map((location) => ({ location, distance: distanceMeters(fix.position!, location) })).sort((a, b) => a.distance - b.distance)[0] : undefined
  const inside = nearest !== undefined && nearest.distance <= nearest.location.radius_m
  const weak = fix.position?.accuracy != null && fix.position.accuracy > MAX_ACCURACY_M

  async function submit() {
    if (!fix.position || busy) return
    setBusy(true)
    try {
      const body = { latitude: fix.position.latitude, longitude: fix.position.longitude, accuracy: fix.position.accuracy }
      await request(open ? '/api/attendance/check-out' : '/api/attendance/check-in', 'POST', body)
      toast.success(open ? 'Check-out berhasil dicatat.' : 'Check-in berhasil dicatat.')
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mencatat absen.') }
    finally { setBusy(false) }
  }

  return <div className="max-w-xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Halo, {employee.name}.</h1>
      <p className="text-sm text-muted-foreground">{longDate.format(dayOf(today.date))}</p>
    </div>

    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2"><Clock className="size-4" />{employee.shift ? `${employee.shift.name}, ${employee.shift.start_time}–${employee.shift.end_time}` : 'Belum ada shift'}</CardDescription>
        <CardTitle className="text-5xl font-semibold tabular-nums" aria-label="Jam sekarang">{clockWithSeconds(zone).format(now)}</CardTitle>
        <CardDescription>Toleransi terlambat {today.late_tolerance_min} menit.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!employee.shift && <Notice>Anda belum punya shift. Hubungi admin.</Notice>}
        {employee.shift && !employee.locations.length && <Notice>Anda belum ditugaskan di lokasi kerja. Hubungi admin.</Notice>}
        {ready && !done && <p className="flex items-start gap-2 text-sm" aria-live="polite">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {fix.error ? <span className="text-destructive">{fix.error}</span>
            : !nearest ? <span className="text-muted-foreground">Mencari lokasi Anda…</span>
            : <span>
                {inside ? <strong className="text-primary">Di dalam radius {nearest.location.name}</strong> : <strong className="text-destructive">Di luar radius</strong>}
                <span className="text-muted-foreground"> · {Math.round(nearest.distance)} m dari {nearest.location.name} (radius {nearest.location.radius_m} m)</span>
                {weak && <span className="block text-destructive">Sinyal GPS lemah (akurasi {Math.round(fix.position!.accuracy!)} m). Pindah ke tempat terbuka.</span>}
              </span>}
        </p>}
        {record && <RecordSummary record={record} timeZone={zone} now={now} />}
        {ready && (done
          ? <Button className="w-full" size="lg" disabled>Absen hari ini selesai</Button>
          : <Button className="w-full" size="lg" variant={open ? 'outline' : 'default'} disabled={busy || !fix.position || weak} onClick={() => void submit()}>
              {open ? <LogOut /> : <LogIn />}{busy ? 'Mencatat…' : open ? 'Check-out' : 'Check-in'}
            </Button>)}
        <p className="text-xs text-muted-foreground">Lokasi dibaca dari perangkat Anda dan hanya dikirim saat Anda menekan tombol.</p>
      </CardContent>
    </Card>
  </div>
}

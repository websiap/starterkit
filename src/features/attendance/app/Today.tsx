/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, LogIn, LogOut, MapPin, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { distanceMeters, MAX_ACCURACY_M, type Position, type TodayStatus } from '@/features/attendance/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Skeleton } from '@/ui/components/skeleton'
import { request, type Workspace } from '@/ui/shared'
import { clock, clockWithSeconds, dayOf, duration, longDate } from './format'
import { SelfieDialog } from './SelfieDialog'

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

const tile = 'relative flex h-32 flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center font-semibold transition-all duration-300 enabled:hover:scale-105 disabled:cursor-not-allowed'

export default function Today() {
  const { user } = useOutletContext<Workspace>()
  const { data: today, error } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const ready = Boolean(today?.employee?.shift && today.employee.locations.length)
  const fix = usePosition(ready)
  const now = useNow()
  const [pending, setPending] = useState<'check-in' | 'check-out' | null>(null)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!today) return <Skeleton className="h-96" />

  const { employee, record } = today
  const zone = today.timezone
  if (!employee) return <div className="space-y-4 pt-3">
    <h1 className="text-2xl font-bold">Absen</h1>
    <Notice>{user.role === 'admin' ? 'Akun admin hanya mengelola data. Absen dilakukan oleh karyawan.' : 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.'}</Notice>
  </div>

  const checkedIn = record !== null
  const open = checkedIn && record.check_out_at === null
  const done = checkedIn && record.check_out_at !== null
  const nearest = fix.position ? employee.locations.map((location) => ({ location, distance: distanceMeters(fix.position!, location) })).sort((a, b) => a.distance - b.distance)[0] : undefined
  const inside = nearest !== undefined && nearest.distance <= nearest.location.radius_m
  const weak = fix.position?.accuracy != null && fix.position.accuracy > MAX_ACCURACY_M
  const canAct = ready && fix.position !== null && !weak
  const status = !checkedIn ? { text: 'Anda belum check-in hari ini.', tone: 'text-muted-foreground' }
    : done ? { text: 'Absensi hari ini sudah selesai.', tone: 'text-green-600 dark:text-green-400' }
    : record.late ? { text: 'Anda tercatat terlambat hari ini.', tone: 'text-destructive' }
    : { text: 'Anda tercatat masuk tepat waktu.', tone: 'text-green-600 dark:text-green-400' }

  /** Sends position and selfie. Failures are thrown so the selfie dialog can show them next to the photo. */
  async function submit(kind: 'check-in' | 'check-out', photo: string) {
    if (!fix.position) throw new Error('Lokasi belum terbaca. Tunggu sebentar lalu coba lagi.')
    await request(`/api/attendance/${kind}`, 'POST', { latitude: fix.position.latitude, longitude: fix.position.longitude, accuracy: fix.position.accuracy, photo })
    toast.success(kind === 'check-in' ? 'Check-in berhasil dicatat.' : 'Check-out berhasil. Selamat beristirahat!')
    setPending(null)
  }

  return <div className="space-y-6 pt-3">
    <div>
      <h1 className="text-2xl font-bold">Halo, {employee.name}!</h1>
      <p className="text-muted-foreground">{employee.shift ? `Shift ${employee.shift.name}, ${employee.shift.start_time}–${employee.shift.end_time}` : 'Selamat datang kembali.'}</p>
    </div>

    <section className="rounded-3xl bg-card p-6 text-center shadow-sm" aria-label="Status absen">
      <p className="text-sm text-muted-foreground">Waktu Saat Ini</p>
      <p className="my-2 text-5xl font-bold tabular-nums" aria-label="Jam sekarang">{clockWithSeconds(zone).format(now)}</p>
      <p className="text-sm text-muted-foreground">{longDate.format(dayOf(today.date))}</p>
      <p className={`mt-4 font-semibold ${status.tone}`}>{status.text}</p>
      {record && <p className="mt-1 text-sm text-muted-foreground tabular-nums">
        Masuk: {clock(zone).format(new Date(record.check_in_at))}
        {record.check_out_at ? ` · Pulang: ${clock(zone).format(new Date(record.check_out_at))}` : ''}
        {' · '}{duration(record.check_in_at, record.check_out_at ?? now)}
      </p>}
      {record?.location_name && <p className="text-xs text-muted-foreground">{record.location_name}</p>}
    </section>

    {!employee.shift && <Notice>Anda belum punya shift. Hubungi admin.</Notice>}
    {employee.shift && !employee.locations.length && <Notice>Anda belum ditugaskan di lokasi kerja. Hubungi admin.</Notice>}

    {ready && !done && <p className="flex items-start gap-2 text-sm" aria-live="polite">
      <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      {fix.error ? <span className="text-destructive">{fix.error}</span>
        : !nearest ? <span className="text-muted-foreground">Mencari lokasi Anda…</span>
        : weak ? <span className="text-destructive">
            <strong>Sinyal GPS terlalu lemah (akurasi {Math.round(fix.position!.accuracy!)} m).</strong> Pindah ke tempat terbuka, atau pakai ponsel dengan lokasi akurat. Laptop dan peramban desktop biasanya hanya memberi perkiraan kasar.
          </span>
        : <span>
            {inside ? <strong className="text-green-600 dark:text-green-400">Di dalam radius {nearest.location.name}</strong> : <strong className="text-destructive">Di luar radius</strong>}
            <span className="text-muted-foreground"> · {Math.round(nearest.distance)} m dari {nearest.location.name} (radius {nearest.location.radius_m} m)</span>
          </span>}
    </p>}

    <div className="grid grid-cols-2 gap-4">
      <button type="button" disabled={checkedIn || !canAct} onClick={() => setPending('check-in')}
        className={`${tile} ${checkedIn ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' : canAct ? 'bg-gradient-to-br from-green-500 to-green-600 text-white shadow-lg' : 'bg-muted text-muted-foreground'}`}>
        {checkedIn && <CheckCircle className="absolute top-2 right-2 size-5 rounded-full bg-green-500 p-0.5 text-white" aria-hidden />}
        <LogIn />Check In
      </button>
      <button type="button" disabled={!open || !canAct} onClick={() => setPending('check-out')}
        className={`${tile} ${done ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' : open && canAct ? 'bg-gradient-to-br from-red-500 to-red-600 text-white shadow-lg' : 'bg-muted text-muted-foreground'}`}>
        {done && <CheckCircle className="absolute top-2 right-2 size-5 rounded-full bg-green-500 p-0.5 text-white" aria-hidden />}
        <LogOut />Check Out
      </button>
    </div>
    <p className="text-center text-xs text-muted-foreground">Lokasi dan foto selfie dikirim hanya saat Anda menekan tombol kirim.</p>
    {pending && <SelfieDialog allowUpload={today.allow_photo_upload} title={pending === 'check-in' ? 'Foto check-in' : 'Foto check-out'} description="Ambil foto selfie wajah Anda sebagai bukti absen."
      submit={pending === 'check-in' ? 'Kirim check-in' : 'Kirim check-out'} onCancel={() => setPending(null)} onConfirm={(photo) => submit(pending, photo)} />}
  </div>
}

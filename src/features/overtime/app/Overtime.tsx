/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, LogIn, LogOut, MapPin, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import { PhotoDialog } from '@/features/attendance/app/PhotoDialog'
import { usePosition } from '@/features/attendance/app/Today'
import { MAX_ACCURACY_M, distanceMeters, type TodayStatus } from '@/features/attendance/contract'
import { SELFIE } from '@/features/files/contract'
import type { ListPage } from '@/features/list/contract'
import { OVERTIME_LIMITS, type OvertimeRecord } from '@/features/overtime/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

type Today = { date: string; record: OvertimeRecord | null }

/** The employee's own incidental overtime: start with an instruction and a selfie, finish with a selfie. */
export default function Overtime() {
  const queryClient = useQueryClient()
  const { data: status } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const { data: today, error } = useQuery<Today>({ queryKey: ['/api/overtime/today'] })
  const { data: history } = useQuery<ListPage<OvertimeRecord>>({ queryKey: ['/api/overtime?size=30'] })
  const employee = status?.employee ?? null
  const fix = usePosition(Boolean(employee?.locations.length))
  const [pending, setPending] = useState<'start' | 'finish' | null>(null)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!status || !today) return <Skeleton className="h-96" />
  if (!employee) return <Alert role="status"><TriangleAlert /><AlertDescription>Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.</AlertDescription></Alert>

  const zone = status.timezone
  const time = clock(zone)
  const record = today.record
  const open = record !== null && record.end_at === null
  const done = record !== null && record.end_at !== null
  const nearest = fix.position ? employee.locations.map((location) => ({ location, distance: distanceMeters(fix.position!, location) })).sort((a, b) => a.distance - b.distance)[0] : undefined
  const weak = fix.position?.accuracy != null && fix.position.accuracy > MAX_ACCURACY_M
  const needsFace = status.face.required && !status.face.enrolled
  const canAct = employee.locations.length > 0 && fix.position !== null && !weak && !needsFace

  async function submit(kind: 'start' | 'finish', photo: string, note: string, face: number[] | null) {
    if (!fix.position) throw new Error('Lokasi belum terbaca. Tunggu sebentar lalu coba lagi.')
    await request(`/api/overtime/${kind}`, 'POST', { latitude: fix.position.latitude, longitude: fix.position.longitude, accuracy: fix.position.accuracy, photo, ...(kind === 'start' ? { instruction: note } : {}), ...(face ? { face } : {}) })
    toast.success(kind === 'start' ? 'Lembur dimulai.' : 'Lembur selesai dicatat.')
    setPending(null)
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['/api/overtime/today'] }), queryClient.invalidateQueries({ queryKey: ['/api/overtime?size=30'] })])
  }

  return <div className="space-y-6 pt-3">
    <div><h1 className="text-2xl font-bold">Lembur insidental</h1><p className="text-muted-foreground">Lembur di luar jam kerja yang diminta atasan. Lembur setelah jam shift dan di hari libur sudah dihitung otomatis dari absen.</p></div>

    <section className="rounded-3xl bg-card p-6 text-center shadow-sm" aria-label="Status lembur">
      <p className={`font-semibold ${done ? 'text-green-600 dark:text-green-400' : open ? 'text-blue-600 dark:text-blue-400' : 'text-muted-foreground'}`}>
        {done ? 'Lembur hari ini sudah selesai.' : open ? 'Lembur sedang berjalan.' : 'Belum ada lembur hari ini.'}
      </p>
      {record && <p className="mt-1 text-sm text-muted-foreground tabular-nums">
        {record.start_at ? `Mulai: ${time.format(new Date(record.start_at))}` : ''}{record.end_at ? ` · Selesai: ${time.format(new Date(record.end_at))}` : ''}
        {record.start_at ? ` · ${duration(record.start_at, record.end_at ?? Date.now())}` : ''}
      </p>}
      {record?.instruction && <p className="mt-2 text-sm italic break-words text-muted-foreground">“{record.instruction}”</p>}
    </section>

    {needsFace && <Alert role="status"><TriangleAlert /><AlertDescription>Admin mewajibkan verifikasi wajah. Daftarkan wajah Anda di menu Akun sebelum lembur.</AlertDescription></Alert>}
    {!employee.locations.length && <Alert role="status"><TriangleAlert /><AlertDescription>Anda belum ditugaskan di lokasi kerja. Hubungi admin.</AlertDescription></Alert>}
    {employee.locations.length > 0 && !done && <p className="flex items-start gap-2 text-sm" aria-live="polite">
      <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      {fix.error ? <span className="text-destructive">{fix.error}</span>
        : !nearest ? <span className="text-muted-foreground">Mencari lokasi Anda…</span>
        : weak ? <span className="text-destructive"><strong>Sinyal GPS terlalu lemah (akurasi {Math.round(fix.position!.accuracy!)} m).</strong> Pindah ke tempat terbuka.</span>
        : <span>{nearest.distance <= nearest.location.radius_m ? <strong className="text-green-600 dark:text-green-400">Di dalam radius {nearest.location.name}</strong> : <strong className="text-destructive">Di luar radius</strong>}
            <span className="text-muted-foreground"> · {Math.round(nearest.distance)} m dari {nearest.location.name} (radius {nearest.location.radius_m} m)</span></span>}
    </p>}

    <div className="grid grid-cols-2 gap-4">
      {([['start', 'Mulai Lembur', LogIn, 'from-green-500 to-green-600', !record && canAct, record !== null], ['finish', 'Selesai Lembur', LogOut, 'from-red-500 to-red-600', open && canAct, done]] as const).map(([kind, label, Icon, gradient, ready, finished]) =>
        <button key={kind} type="button" disabled={!ready} onClick={() => setPending(kind)}
          className={`relative flex h-32 flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center font-semibold transition-all duration-300 enabled:hover:scale-105 disabled:cursor-not-allowed ${ready ? `bg-gradient-to-br ${gradient} text-white shadow-lg` : finished ? 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' : 'bg-muted text-muted-foreground'}`}>
          <Icon />{label}
        </button>)}
    </div>

    <section className="space-y-3" aria-label="Riwayat lembur">
      <h2 className="flex items-center gap-2 font-semibold"><Clock className="size-4" />Riwayat terakhir</h2>
      {!history && <Skeleton className="h-24 rounded-2xl" />}
      {history && history.items.length === 0 && <p className="rounded-lg bg-card p-6 text-center text-sm text-muted-foreground shadow-sm">Belum ada lembur insidental.</p>}
      {history && history.items.length > 0 && <ul className="space-y-3">
        {history.items.map((row) => <li key={row.id} className="rounded-2xl bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold">{shortDate.format(dayOf(row.date))}</p>
            <p className="text-sm text-muted-foreground tabular-nums">{row.start_at ? time.format(new Date(row.start_at)) : '–'} – {row.end_at ? time.format(new Date(row.end_at)) : '–'}{row.start_at && row.end_at ? ` · ${duration(row.start_at, row.end_at)}` : ''}</p>
          </div>
          {row.instruction && <p className="mt-1 text-sm break-words text-muted-foreground">{row.instruction}</p>}
          {row.detail && <p className="text-xs break-words text-muted-foreground italic">{row.detail}</p>}
        </li>)}
      </ul>}
    </section>

    {pending && <PhotoDialog allowUpload={status.allow_photo_upload} face={status.face.required} facing="user" limits={SELFIE}
      title={pending === 'start' ? 'Mulai lembur' : 'Selesai lembur'} description={pending === 'start' ? 'Tulis instruksi lembur (dari siapa dan untuk apa), lalu ambil foto selfie.' : 'Ambil foto selfie sebagai bukti lembur selesai.'}
      submit={pending === 'start' ? 'Mulai lembur' : 'Selesai lembur'}
      note={pending === 'start' ? { label: 'Instruksi lembur (wajib)', max: OVERTIME_LIMITS.instruction } : undefined}
      onCancel={() => setPending(null)} onConfirm={(photo, note, face) => {
        if (pending === 'start' && !note.trim()) return Promise.reject(new Error('Isi instruksi lembur terlebih dahulu.'))
        return submit(pending, photo, note, face)
      }} />}
  </div>
}

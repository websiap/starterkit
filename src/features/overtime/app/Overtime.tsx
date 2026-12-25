/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, LogIn, LogOut, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import { PhotoDialog } from '@/features/attendance/app/PhotoDialog'
import { LocationLine, PrimaryAction, usePosition } from '@/features/attendance/app/Punch'
import { blockerOf, nearestOf, outsideWarning } from '@/features/attendance/app/punch-state'
import type { TodayStatus } from '@/features/attendance/contract'
import { SELFIE } from '@/features/files/contract'
import type { ListPage } from '@/features/list/contract'
import { OVERTIME_LIMITS, type OvertimeRecord, type OvertimeToday } from '@/features/overtime/contract'
import { utcToLocalInput } from '@/features/common/time'
import { OutsideFields, useOutside } from '@/features/review/app/OutsideFields'
import { ProblemDialog, type ProblemStart } from '@/features/review/app/ProblemDialog'
import { isRequested } from '@/features/review/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'

/** The employee's own incidental overtime: start with an instruction and a selfie, finish with a selfie. */
export default function Overtime() {
  const queryClient = useQueryClient()
  const { data: status } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const { data: today, error } = useQuery<OvertimeToday>({ queryKey: ['/api/overtime/today'] })
  const { data: history } = useQuery<ListPage<OvertimeRecord>>({ queryKey: ['/api/overtime?size=30'] })
  const employee = status?.employee ?? null
  const fix = usePosition(Boolean(employee?.locations.length))
  const [pending, setPending] = useState<'start' | 'finish' | null>(null)
  const [reporting, setReporting] = useState<ProblemStart | null>(null)
  const outside = useOutside()

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!status || !today) return <Skeleton className="h-96" />
  if (!employee) return <Alert role="status"><TriangleAlert /><AlertDescription>Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.</AlertDescription></Alert>

  const zone = status.timezone
  const time = clock(zone)
  const record = today.record
  const { waiting } = today
  /** The start was sent to an admin: the end is sent after it, wherever it happens. */
  const alongside = waiting.start !== null
  const sent = waiting.finish ?? waiting.start?.closing ?? null
  const open = (record !== null && record.end_at === null) || alongside
  const done = record !== null && record.end_at !== null
  const nearest = nearestOf(fix.position, employee.locations)
  const asks = status.allow_outside && nearest !== null && !nearest.inside && !alongside
  // Incidental overtime needs no shift (it happens outside one), only an assigned location.
  const blocker = blockerOf({ needShift: false, hasShift: true, locations: employee.locations.length, needsFace: status.face.required && !status.face.enrolled, fix })

  async function submit(kind: 'start' | 'finish', photo: string, note: string, face: number[] | null) {
    if (!fix.position) throw new Error('Lokasi belum terbaca. Tunggu sebentar lalu coba lagi.')
    const result = await request(`/api/overtime/${kind}`, 'POST', { latitude: fix.position.latitude, longitude: fix.position.longitude, accuracy: fix.position.accuracy, photo, ...(kind === 'start' ? { instruction: note } : {}), ...(face ? { face } : {}), ...(asks && outside.value ? { outside: outside.value } : {}) })
    toast.success(isRequested(result) ? 'Dikirim ke admin. Lembur ini dihitung setelah disetujui.' : kind === 'start' ? 'Lembur dimulai.' : 'Lembur selesai dicatat.')
    setPending(null)
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['/api/overtime/today'] }), queryClient.invalidateQueries({ queryKey: ['/api/overtime?size=30'] })])
  }

  return <div className="space-y-6 pt-3">
    <div><h1 className="text-2xl font-bold">Lembur insidental</h1><p className="text-muted-foreground">Lembur di luar jam kerja yang diminta atasan. Lembur setelah jam shift dan di hari libur sudah dihitung otomatis dari absen.</p></div>

    <section className="rounded-3xl bg-card p-6 text-center shadow-sm" aria-label="Status lembur">
      <p className={`font-semibold ${done ? 'text-green-700 dark:text-green-400' : sent || alongside ? 'text-amber-800 dark:text-amber-300' : open ? 'text-blue-700 dark:text-blue-400' : 'text-muted-foreground'}`}>
        {done ? 'Lembur hari ini sudah selesai.' : sent ? 'Lembur dikirim, menunggu persetujuan admin.' : alongside ? 'Lembur berjalan, mulainya menunggu persetujuan admin.' : open ? 'Lembur sedang berjalan.' : 'Belum ada lembur hari ini.'}
      </p>
      {waiting.start && <p className="mt-1 text-sm text-muted-foreground tabular-nums">Mulai: {time.format(new Date(waiting.start.at))}{waiting.start.closing ? ` · Selesai: ${time.format(new Date(waiting.start.closing.at))}` : ''}</p>}
      {record && <p className="mt-1 text-sm text-muted-foreground tabular-nums">
        {record.start_at ? `Mulai: ${time.format(new Date(record.start_at))}` : ''}{record.end_at ? ` · Selesai: ${time.format(new Date(record.end_at))}` : ''}
        {record.start_at ? ` · ${duration(record.start_at, record.end_at ?? Date.now())}` : ''}
      </p>}
      {record?.instruction && <p className="mt-2 text-sm italic break-words text-muted-foreground">“{record.instruction}”</p>}
    </section>

    {!done && !sent && <div className="space-y-3">
        {!blocker && <LocationLine nearest={nearest} />}
        {!blocker && asks && <p className="text-sm text-muted-foreground">Anda masih bisa mencatat lembur dengan menuliskan alasan. Lemburnya dihitung setelah disetujui admin.</p>}
        <PrimaryAction label={open ? 'Selesai Lembur' : 'Mulai Lembur'} icon={open ? LogOut : LogIn} blocker={blocker} onRetry={fix.retry}
          onReport={(message) => setReporting({ problem: 'location', message, tries: fix.tries })} onClick={() => { outside.reset(); setPending(open ? 'finish' : 'start') }} />
      </div>}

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
      title={pending === 'start' ? 'Mulai lembur' : 'Selesai lembur'} description={pending === 'start' ? 'Ambil foto selfie, lalu tulis siapa yang meminta lembur dan untuk apa.' : 'Ambil foto selfie sebagai bukti lembur selesai.'}
      submit={asks ? 'Kirim ke admin' : pending === 'start' ? 'Mulai lembur' : 'Selesai lembur'}
      note={pending === 'start' ? { label: 'Instruksi lembur', max: OVERTIME_LIMITS.instruction, required: true, placeholder: 'Contoh: diminta atasan menyelesaikan stok opname gudang' } : undefined}
      warning={alongside ? undefined : outsideWarning(nearest, status.allow_outside)} blocked={asks && outside.value === null}
      onReport={(problem, message) => { setPending(null); setReporting({ problem, message }) }}
      onCancel={() => setPending(null)} onConfirm={(photo, note, face) => submit(pending, photo, note, face)}>{asks && <OutsideFields outside={outside} />}</PhotoDialog>}
    {reporting && <ProblemDialog start={reporting} now={utcToLocalInput(new Date().toISOString(), zone)} onClose={() => setReporting(null)} />}
  </div>
}

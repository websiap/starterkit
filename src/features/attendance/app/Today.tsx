/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Camera, CheckCircle, FileText, LogIn, LogOut, Timer, TriangleAlert, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { REPORT_NOTE_MAX, type TodayStatus } from '@/features/attendance/contract'
import { REPORT, SELFIE } from '@/features/files/contract'
import { leaveTypeLabel } from '@/features/leave/contract'
import type { OvertimeRecord } from '@/features/overtime/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { request, type Workspace } from '@/ui/shared'
import { formatMinutes } from '../hours'
import { DayCard, PreviousShift } from './DayCard'
import { clock, clockWithSeconds, dayOf, duration, longDate, shortDate, weekdayClock } from './format'
import type { ImageLimits } from './image'
import { PhotoDialog } from './PhotoDialog'
import { LocationLine, PrimaryAction, usePosition } from './Punch'
import { blockerOf, earlyLeaveMinutes, nearestOf, outsideWarning, stepOf } from './punch-state'

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id) }, [])
  return now
}

function Notice({ children }: { children: string }) {
  return <Alert role="status"><TriangleAlert /><AlertDescription>{children}</AlertDescription></Alert>
}

type Pending = 'check-in' | 'check-out' | 'report-start' | 'report-end'

/** What each action asks for in the photo dialog. Selfies use the front camera; work reports use the back camera and take a note. */
const DIALOGS: Record<Pending, { title: string; description: string; submit: string; facing: 'user' | 'environment'; limits: ImageLimits; note?: { label: string; max: number } }> = {
  'check-in': { title: 'Foto check-in', description: 'Ambil foto selfie wajah Anda sebagai bukti absen.', submit: 'Kirim check-in', facing: 'user', limits: SELFIE },
  'check-out': { title: 'Foto check-out', description: 'Ambil foto selfie wajah Anda sebagai bukti absen.', submit: 'Kirim check-out', facing: 'user', limits: SELFIE },
  'report-start': { title: 'Laporan awal kerja', description: 'Foto suasana atau pekerjaan yang akan dimulai. Laporan bersifat opsional.', submit: 'Kirim laporan awal', facing: 'environment', limits: REPORT, note: { label: 'Keterangan (opsional)', max: REPORT_NOTE_MAX } },
  'report-end': { title: 'Laporan akhir kerja', description: 'Foto hasil pekerjaan. Laporan bersifat opsional.', submit: 'Kirim laporan akhir', facing: 'environment', limits: REPORT, note: { label: 'Keterangan (opsional)', max: REPORT_NOTE_MAX } },
}

/** One optional work report: its state, and the button that sends it while the check-in is open. */
function ReportRow({ label, icon: Icon, sent, open, onSend }: { label: string; icon: LucideIcon; sent: boolean; open: boolean; onSend: () => void }) {
  return <li className="flex items-center justify-between gap-3 py-3">
    <span className="flex items-center gap-3 font-medium"><Icon className="size-5 text-muted-foreground" aria-hidden />{label}</span>
    {sent ? <span className="flex items-center gap-1 text-sm font-medium text-green-700 dark:text-green-400"><CheckCircle className="size-4" aria-hidden />Terkirim</span>
      : open ? <Button variant="outline" size="sm" onClick={onSend}>Kirim</Button>
      : <span className="text-sm text-muted-foreground">Tidak dikirim</span>}
  </li>
}

export default function Today() {
  const { user } = useOutletContext<Workspace>()
  const { data: today, error } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  // The same query as the Lembur page.
  const { data: extra } = useQuery<{ record: OvertimeRecord | null }>({ queryKey: ['/api/overtime/today'], enabled: Boolean(today?.employee) })
  const ready = Boolean(today?.employee?.shift && today.employee.locations.length)
  const fix = usePosition(ready)
  const now = useNow()
  const [pending, setPending] = useState<Pending | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [finishOvertime, setFinishOvertime] = useState(true)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!today) return <Skeleton className="h-96" />

  const { employee, record } = today
  const zone = today.timezone
  if (!employee) return <div className="space-y-4 pt-3">
    <h1 className="text-2xl font-bold">Absen</h1>
    <Notice>{user.role === 'admin' ? 'Akun admin hanya mengelola data. Absen dilakukan oleh karyawan.' : 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.'}</Notice>
  </div>

  const step = stepOf(today)
  const open = step === 'check-out'
  const nearest = nearestOf(fix.position, employee.locations)
  const blocker = blockerOf({ needShift: true, hasShift: employee.shift !== null, locations: employee.locations.length, needsFace: today.face.required && !today.face.enrolled, fix })
  const early = open && confirming ? earlyLeaveMinutes(today, now) : 0
  // The day of the shift on the card, which around midnight is not today, nor always the one a new check-in would belong to.
  const shiftDay = record?.date ?? today.work_date
  const isOff = shiftDay === today.work_date ? today.day_off !== null : today.record_day_off
  const dayOff = isOff ? `${shiftDay === today.date ? 'Hari ini libur' : 'Shift ini jatuh pada hari libur'}${shiftDay === today.work_date ? ` (${today.day_off})` : ''}` : null
  const overtime = extra?.record ?? null
  const running = overtime?.start_at && !overtime.end_at ? overtime.start_at : null
  const closing = open && running !== null && finishOvertime
  /** Set when the open check-in belongs to another date, so nobody takes this check-out for today's. */
  const otherShift = open && record!.date !== today.date ? `Untuk shift ${longDate.format(dayOf(record!.date))}, masuk ${weekdayClock(zone).format(new Date(record!.check_in_at))}.` : null

  /** Sends the photo (and position for a punch). Failures are thrown so the dialog can show them next to the photo. */
  async function submit(kind: Pending, photo: string, note: string, face: number[] | null) {
    if (kind === 'report-start' || kind === 'report-end') {
      await request('/api/attendance/report', 'POST', { kind: kind === 'report-start' ? 'start' : 'end', note, photo })
      toast.success('Laporan terkirim.')
    } else {
      if (!fix.position) throw new Error('Lokasi belum terbaca. Tunggu sebentar lalu coba lagi.')
      await request(`/api/attendance/${kind}`, 'POST', { latitude: fix.position.latitude, longitude: fix.position.longitude, accuracy: fix.position.accuracy, photo, ...(face ? { face } : {}), ...(kind === 'check-out' && closing ? { finish_overtime: true } : {}) })
      toast.success(kind === 'check-in' ? 'Check-in berhasil dicatat.' : closing ? 'Check-out berhasil, lembur selesai. Selamat beristirahat!' : 'Check-out berhasil. Selamat beristirahat!')
    }
    setPending(null)
  }

  return <div className="space-y-6 pt-3">
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0"><h1 className="text-2xl font-bold break-words">Halo, {employee.name}!</h1><p className="text-sm text-muted-foreground">{longDate.format(dayOf(today.date))}</p></div>
      <p className="shrink-0 pt-0.5 text-2xl font-bold tabular-nums" aria-label="Jam sekarang">{clockWithSeconds(zone).format(now)}</p>
    </div>

    {today.previous && step === 'check-in' && <PreviousShift previous={today.previous} timezone={zone} />}
    {dayOff && step !== 'leave' && <Notice>{`${dayOff}. Tidak ada keterlambatan, dan seluruh jam kerja Anda dihitung sebagai lembur.`}</Notice>}
    {step === 'leave' ? <Notice>{`${leaveTypeLabel(today.leave!.type)} sampai ${shortDate.format(dayOf(today.leave!.end_date))}. Check-in tidak diperlukan.`}</Notice>
      : <DayCard today={today} overtime={overtime} now={now} action={step === 'done' ? null : <div className="space-y-3">
          {!blocker && <LocationLine nearest={nearest} />}
          <PrimaryAction label={step === 'check-in' ? 'Check In' : 'Check Out'} icon={step === 'check-in' ? LogIn : LogOut} blocker={blocker} onRetry={fix.retry}
            onClick={() => { if (step === 'check-in') setPending('check-in'); else { setFinishOvertime(true); setConfirming(true) } }} />
        </div>} />}

    {step !== 'leave' && <section className="rounded-2xl bg-card px-4 pt-3 pb-1 shadow-sm" aria-labelledby="reports-title">
      <h2 id="reports-title" className="font-semibold">Laporan kerja <span className="font-normal text-muted-foreground">· opsional</span></h2>
      {step === 'check-in' && <p className="pb-3 text-sm text-muted-foreground">Bisa dikirim setelah check-in, sampai sebelum check-out.</p>}
      {step !== 'check-in' && <ul className="divide-y">
        <ReportRow label="Laporan awal" icon={Camera} sent={record?.report_start != null} open={open} onSend={() => setPending('report-start')} />
        <ReportRow label="Laporan akhir" icon={FileText} sent={record?.report_end != null} open={open} onSend={() => setPending('report-end')} />
      </ul>}
    </section>}

    <p className="text-center text-xs text-muted-foreground">Lokasi dan foto dikirim hanya saat Anda menekan tombol kirim.{today.face.required ? ' Wajah dicocokkan di perangkat Anda; hanya angka hasilnya yang dikirim, bukan data wajah.' : ''}</p>

    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Check-out sekarang?</AlertDialogTitle>
          <AlertDialogDescription>{otherShift && <strong className="font-medium text-foreground">{otherShift} </strong>}Check-out tidak bisa dibatalkan. Perubahan setelahnya hanya bisa dilakukan admin.</AlertDialogDescription>
        </AlertDialogHeader>
        {early > 0 && <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"><TriangleAlert />
          <AlertDescription className="text-inherit"><p>Shift Anda selesai pukul {employee.shift?.end_time}. Check-out sekarang akan tercatat <strong>pulang cepat {formatMinutes(early)}</strong>.</p></AlertDescription></Alert>}
        {running && <div className="flex items-start gap-3 rounded-xl bg-primary/10 p-3">
          <Checkbox id="finish-overtime" checked={finishOvertime} onCheckedChange={(checked) => setFinishOvertime(checked === true)} className="mt-0.5" aria-describedby="finish-overtime-help" />
          <div className="space-y-1"><Label htmlFor="finish-overtime"><Timer className="size-4 text-primary" aria-hidden />Selesaikan lembur sekaligus</Label>
            <p id="finish-overtime-help" className="text-sm text-muted-foreground">Lembur sejak {clock(zone).format(new Date(running))} ({duration(running, now)}) ditutup dengan foto yang sama. Hapus centang bila lembur masih lanjut.</p></div>
        </div>}
        {record?.report_end == null && <p className="text-sm text-muted-foreground">Laporan akhir belum dikirim. Setelah check-out, laporan tidak bisa dikirim lagi.</p>}
        <AlertDialogFooter>
          {/* On a phone the footer stacks in reverse, so the primary action ends up on top and Batal at the bottom. */}
          <AlertDialogCancel>Batal</AlertDialogCancel>
          {record?.report_end == null && <Button variant="outline" onClick={() => { setConfirming(false); setPending('report-end') }}>Kirim laporan akhir dulu</Button>}
          <AlertDialogAction onClick={() => setPending('check-out')}>Lanjut check-out</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {pending && <PhotoDialog allowUpload={today.allow_photo_upload} face={today.face.required && (pending === 'check-in' || pending === 'check-out')} {...DIALOGS[pending]}
      {...(pending === 'check-out' ? { description: [otherShift, DIALOGS['check-out'].description, closing && 'Lembur Anda ikut diselesaikan.'].filter(Boolean).join(' ') } : {})}
      warning={pending === 'check-in' || pending === 'check-out' ? outsideWarning(nearest) : undefined}
      onCancel={() => setPending(null)} onConfirm={(photo, note, face) => submit(pending, photo, note, face)} />}
  </div>
}

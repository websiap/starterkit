/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { invoiceText, openPauseOf, rupiah, type Enrollment, type ResumeResult, type StudentCard, type StudentChange } from '../contract'
import { addMonths, firstDay, monthKey, monthLabel, onLeave } from '../periods'
import { addDays } from '../time'
import { Field } from './fields'
import { fullDate, notify } from './labels'
import { useDefaults } from './me'

// Leave (SPEC 6.10): of the whole student, or with `enrollmentId` of one program. Opened from the list and from the card.

type Props = { student: { id: number; name: string }; enrollmentId?: number; onClose: () => void }

function useCard({ student, enrollmentId }: Props) {
  const card = useQuery<StudentCard>({ queryKey: [`/api/bimbel/students/${student.id}/card`] }).data
  return { card, enrollments: card?.enrollments.filter(enrollment => enrollment.status === 'aktif' && (!enrollmentId || enrollment.id === enrollmentId)) ?? [], today: useDefaults()?.today ?? '' }
}

/** Unpaid invoices of recurring periods the leave would have skipped: the admin voids them by hand. */
function covered(card: StudentCard, enrollments: Enrollment[], from: string) {
  const starts = new Map(enrollments.flatMap(enrollment => enrollment.fees.filter(fee => fee.planType === 'recurring').map(fee => [fee.id, enrollment.startOn] as const)))
  return card.invoices.filter(invoice => invoice.owed > 0 && invoice.lines.some(line => line.feeId !== null && line.key !== null && starts.has(line.feeId) && firstDay(line.key, starts.get(line.feeId)!) >= from))
}

/** `Jadikan cuti` and `Cutikan program ini`. */
export function PauseDialog(props: Props) {
  const { student, enrollmentId, onClose } = props
  const { card, enrollments, today } = useCard(props)
  const [date, setDate] = useState<string | null>(null)
  const from = date ?? today
  const program = enrollmentId ? enrollments[0]?.programName ?? '' : null
  const issued = card && from ? covered(card, enrollments, from) : []
  const instalments = enrollments.flatMap(enrollment => enrollment.fees.filter(fee => fee.planType === 'installment' && !fee.waived).map(fee => fee.name))
  return (
    <FormDialog title={program === null ? `${student.name} cuti` : `Cuti dari ${program}`} submit={enrollmentId ? 'Cutikan program ini' : 'Jadikan cuti'} busyLabel="Menyimpan…" canSubmit={!!card} onClose={onClose}
      description={enrollmentId ? 'Hanya program ini yang berhenti ditagih. Siswa tetap aktif.' : enrollments.length ? `Semua program (${enrollments.map(enrollment => enrollment.programName).join(', ')}) berhenti ditagih sampai siswa kembali.` : 'Siswa belum ikut program, jadi tidak ada tagihan yang berhenti.'}
      onSubmit={async () => {
        if (enrollmentId) await request(`/api/bimbel/enrollments/${enrollmentId}/leave`, 'POST', { date: from })
        else notify((await request<StudentChange>(`/api/bimbel/students/${student.id}/status`, 'POST', { status: 'cuti', date: from })).notices, toast)
        toast.success(enrollmentId ? 'Program dicutikan. Program lain tetap berjalan.' : `${student.name} cuti.`)
        onClose()
      }}>
      <Field label="Hari pertama cuti" htmlFor="pause-from"><Input id="pause-from" type="date" value={from} max={enrollmentId ? undefined : today} onChange={e => setDate(e.target.value)} /></Field>
      {!card ? <Skeleton className="h-20 w-full" /> : from && enrollments.length > 0 && (
        <div className="space-y-3 text-sm" aria-live="polite">
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Biaya berkala mulai <strong className="font-medium text-foreground">{monthLabel(from.endsWith('-01') ? monthKey(from) : addMonths(monthKey(from), 1))}</strong> tidak ditagih, sampai siswa kembali.</li>
            <li>Program yang jumlah bulannya tetap tidak diperpanjang.</li>
            {instalments.length > 0 && <li>Cicilan {instalments.join(', ')} tetap ditagih sesuai jadwal.</li>}
          </ul>
          {issued.length > 0 && <Alert className="border-amber-300 bg-amber-50 text-amber-900"><AlertDescription className="text-amber-900">Sudah terbit dan belum lunas: {issued.map(invoice => `${invoiceText(invoice)} (${rupiah(invoice.owed)})`).join('; ')}. Batalkan sendiri bila tidak jadi ditagih.</AlertDescription></Alert>}
        </div>
      )}
    </FormDialog>
  )
}

/** `Aktifkan lagi` and `Lanjutkan program`. A leave that is still ahead is dropped, so it needs no date. */
export function ResumeDialog(props: Props) {
  const { student, enrollmentId, onClose } = props
  const { card, enrollments, today } = useCard(props)
  const [date, setDate] = useState<string | null>(null)
  const back = date ?? today
  const paused = enrollments.filter(openPauseOf)
  const since = paused.map(enrollment => openPauseOf(enrollment)!.fromOn).sort()[0]
  const ahead = !!enrollmentId && !!since && since > today
  const now = monthKey(today)
  const label = now && monthLabel(now)
  // The same question the server asks after closing the leaves.
  const billsNow = !!back && paused.some(enrollment => monthKey(enrollment.startOn) <= now
    && !onLeave(enrollment.pauses.map(pause => pause.toOn === null ? { ...pause, toOn: addDays(back, -1) } : pause), now, enrollment.startOn))
  return (
    <FormDialog title={enrollmentId ? `Lanjutkan ${paused[0]?.programName ?? 'program'}` : `${student.name} kembali`} submit={ahead ? 'Batalkan cuti' : enrollmentId ? 'Lanjutkan' : 'Aktifkan lagi'} busyLabel="Menyimpan…" canSubmit={!!card} onClose={onClose}
      description={ahead ? `Cuti yang akan mulai ${fullDate(since)} dibatalkan. Program tetap ditagih seperti biasa.` : since ? `Cuti sejak ${fullDate(since)}.${!enrollmentId && paused.length > 1 ? ' Cuti semua programnya ikut berakhir.' : ''}` : 'Siswa kembali aktif.'}
      onSubmit={async () => {
        let issued: number
        if (enrollmentId) ({ issued } = await request<ResumeResult>(`/api/bimbel/enrollments/${enrollmentId}/return`, 'POST', ahead ? {} : { date: back }))
        else {
          const result = await request<StudentChange>(`/api/bimbel/students/${student.id}/status`, 'POST', { status: 'aktif', date: back })
          issued = result.issued
          notify(result.notices, toast)
        }
        toast.success(ahead ? 'Cuti dibatalkan.' : issued ? `Aktif lagi. ${issued} tagihan terbit untuk ${label}.` : 'Aktif lagi. Tidak ada tagihan yang terbit sekarang.')
        onClose()
      }}>
      {!card ? <Skeleton className="h-20 w-full" /> : !ahead && <>
        <Field label="Hari pertama masuk lagi" htmlFor="resume-back"><Input id="resume-back" type="date" value={back} min={since} max={today} onChange={e => setDate(e.target.value)} /></Field>
        {back && paused.length > 0 && <p className="text-sm text-muted-foreground" aria-live="polite">{billsNow
          ? <>Tanggal 1 {label} tidak termasuk cuti, jadi biaya {label} <strong className="font-medium text-foreground">ditagih sekarang</strong> bila belum terbit.</>
          : <>Tanggal 1 {label} masih masa cuti, jadi biaya {label} <strong className="font-medium text-foreground">tidak ditagih</strong>. Tagihan berikutnya {monthLabel(addMonths(now, 1))}.</>}</p>}
      </>}
    </FormDialog>
  )
}

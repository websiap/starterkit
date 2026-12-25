/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { CalendarX, ChevronLeft, ChevronRight, Clock, TriangleAlert } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { MONTH_PATTERN, type AttendanceRow, type MonthContext, type TodayStatus } from '@/features/attendance/contract'
import { leaveTypeLabel } from '@/features/leave/contract'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { formatRange } from '@/ui/period'
import { formatMinutes } from '../hours'
import { clock, dayOf, duration, monthTitle } from './format'
import { isCalendarMonth, monthDays, shiftMonth, summarize, type DayEntry } from '../month'

const weekday = new Intl.DateTimeFormat('id-ID', { weekday: 'long' })
const fullDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
const compactDate = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })

/** A day with attendance: both punches, the minutes, photos, and work reports. */
function AttendanceCard({ row, openId, at }: { row: AttendanceRow; /** The open check-in's id, null when none, undefined while unknown. */ openId: number | null | undefined; at: (iso: string | null) => string }) {
  // A row without check-out is fine while it is the open check-in; any other one was never checked out.
  const forgotten = !row.check_out_at && openId !== undefined && row.id !== openId
  return <li className="overflow-hidden rounded-2xl bg-card p-4 shadow-sm">
    <div className="flex items-center justify-between">
      <div>
        <p className="text-lg font-bold capitalize">{weekday.format(dayOf(row.date))}</p>
        <p className="text-sm text-muted-foreground">{fullDate.format(dayOf(row.date))}</p>
      </div>
      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.late ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300'}`}>{row.late ? 'Terlambat' : 'Tepat Waktu'}</span>
    </div>
    <div className="mt-4 flex items-center justify-around border-t pt-4">
      <div className="text-center"><p className="text-sm text-muted-foreground">Masuk</p><p className="font-semibold tabular-nums">{at(row.check_in_at)}</p></div>
      <div className="text-center text-primary"><Clock className="mx-auto" /><p className="mt-1 text-xs font-semibold tabular-nums">{row.check_out_at ? duration(row.check_in_at, row.check_out_at) : forgotten ? 'Tanpa check-out' : 'Belum pulang'}</p></div>
      <div className="text-center"><p className="text-sm text-muted-foreground">Pulang</p><p className="font-semibold tabular-nums">{at(row.check_out_at)}</p></div>
    </div>
    {forgotten && <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200"><TriangleAlert className="size-4 shrink-0" aria-hidden />Jam pulang tidak tercatat. Minta admin mengisinya lewat koreksi absen.</p>}
    {(row.late_min > 0 || row.early_min > 0 || row.overtime_min > 0) && <p className="mt-3 text-center text-xs text-muted-foreground">
      {[row.late_min > 0 && `Telat ${formatMinutes(row.late_min)}`, row.early_min > 0 && `Pulang cepat ${formatMinutes(row.early_min)}`, row.overtime_min > 0 && `Lembur ${formatMinutes(row.overtime_min)}`].filter(Boolean).join(' · ')}
    </p>}
    {(row.check_in_photo || row.check_out_photo) && <div className="mt-4 flex justify-center gap-4">
      {([['in', 'Foto masuk', row.check_in_photo], ['out', 'Foto pulang', row.check_out_photo]] as const).filter(([, , has]) => has).map(([kind, label]) =>
        <a key={kind} href={`/api/attendance/${row.id}/${kind}`} target="_blank" rel="noreferrer" className="text-center text-xs text-muted-foreground">
          <img src={`/api/attendance/${row.id}/${kind}`} alt={`${label} ${fullDate.format(dayOf(row.date))}`} loading="lazy" className="mb-1 size-16 rounded-lg border object-cover" />{label}
        </a>)}
    </div>}
    {([['start', 'Laporan awal', row.report_start], ['end', 'Laporan akhir', row.report_end]] as const).filter(([, , note]) => note !== null).map(([kind, label, note]) =>
      <div key={kind} className="mt-4 flex items-start gap-3 rounded-lg bg-muted p-3">
        <a href={`/api/attendance/${row.id}/report-${kind}`} target="_blank" rel="noreferrer" className="shrink-0">
          <img src={`/api/attendance/${row.id}/report-${kind}`} alt={`${label} ${fullDate.format(dayOf(row.date))}`} loading="lazy" className="size-16 rounded-md border object-cover" />
        </a>
        <div className="min-w-0"><p className="text-xs font-semibold">{label}</p><p className="text-xs break-words text-muted-foreground italic">{note ? `“${note}”` : 'Tidak ada keterangan.'}</p></div>
      </div>)}
    {row.location_name && <p className="mt-3 text-center text-xs text-muted-foreground">{row.location_name}</p>}
  </li>
}

const OTHER: Record<Exclude<DayEntry['kind'], 'attendance'>, string> = {
  'day-off': 'bg-muted text-muted-foreground',
  leave: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
  missing: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
}

/** A day without attendance, one compact line: a day off, approved leave, or a work day with nothing recorded. */
function OtherDay({ entry, waiting }: { entry: Exclude<DayEntry, { kind: 'attendance' }>; waiting: boolean }) {
  const label = entry.kind === 'day-off' ? `Libur · ${entry.name}` : entry.kind === 'leave' ? leaveTypeLabel(entry.type) : waiting ? 'Menunggu persetujuan admin' : 'Tanpa catatan absen'
  return <li className="flex items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 shadow-sm">
    <span className="font-medium capitalize">{compactDate.format(dayOf(entry.date))}</span>
    <span className={`truncate rounded-full px-3 py-1 text-xs font-semibold ${OTHER[entry.kind]}`}>{label}</span>
  </li>
}

/**
 * One monthly period at a time (at most 31 rows, so the list API's page size of 100 always covers it). The month it closes in
 * lives in the URL; the server says which days it covers.
 */
export default function History() {
  const { data: today } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const [params, setParams] = useSearchParams()
  const requested = params.get('month')
  const query = requested && MONTH_PATTERN.test(requested) ? `?month=${requested}` : ''
  const { data: context, error: contextError } = useQuery<MonthContext>({ queryKey: [`/api/attendance/calendar${query}`] })
  const { data, error } = useQuery<ListPage<AttendanceRow>>({ queryKey: [`/api/attendance?from=${context?.from}&to=${context?.to}&size=100`], enabled: context !== undefined })
  const time = clock(today?.timezone ?? 'Asia/Jakarta')
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'
  const month = context?.month ?? (query ? requested! : undefined)
  if (!month) return contextError ? <Alert variant="destructive" role="alert"><AlertDescription>{contextError.message}</AlertDescription></Alert> : <Skeleton className="h-96" />

  const current = context?.current
  const go = (offset: number) => setParams(shiftMonth(month, offset) === current ? {} : { month: shiftMonth(month, offset) })
  const label = monthTitle.format(dayOf(`${month}-15`))
  const failure = error ?? contextError
  const entries = data && context ? monthDays(context, data.items) : null
  const summary = entries ? summarize(entries) : null

  return <div className="space-y-6 pt-3">
    <div className="flex items-center justify-between">
      <Button variant="ghost" size="icon" aria-label="Bulan sebelumnya" onClick={() => go(-1)}><ChevronLeft /></Button>
      <div className="text-center">
        <h1 className="text-xl font-bold capitalize">{label}</h1>
        {context && !isCalendarMonth(context) && <p className="text-sm text-muted-foreground">{formatRange(context)}</p>}
      </div>
      <Button variant="ghost" size="icon" aria-label="Bulan berikutnya" disabled={month >= (current ?? month)} onClick={() => go(1)}><ChevronRight /></Button>
    </div>

    {failure && <Alert variant="destructive" role="alert"><AlertDescription>{failure.message}</AlertDescription></Alert>}
    {!entries && !failure && <div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>}
    {entries && entries.length === 0 && <div className="rounded-2xl bg-card p-8 text-center text-muted-foreground shadow-sm"><CalendarX className="mx-auto mb-2 size-8" aria-hidden />Belum ada hari yang tercatat di bulan ini.</div>}
    {summary && entries!.length > 0 && <section className="space-y-2" aria-label={`Ringkasan ${label}`}>
      <dl className="grid grid-cols-3 divide-x rounded-2xl bg-card py-3 text-center shadow-sm">
        {([
          ['Hari hadir', String(summary.present)],
          ['Terlambat', `${summary.late}×`],
          ['Lembur', formatMinutes(summary.overtime_min)],
        ] as const).map(([term, value]) => <div key={term}><dt className="text-xs text-muted-foreground">{term}</dt><dd className="text-lg font-bold tabular-nums">{value}</dd></div>)}
      </dl>
      {(summary.leave > 0 || summary.missing > 0) && <p className="text-center text-sm text-muted-foreground">
        {[summary.leave > 0 && `Izin ${summary.leave} hari`, summary.missing > 0 && `Tanpa catatan ${summary.missing} hari`].filter(Boolean).join(' · ')}
      </p>}
      {summary.missing > 0 && <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200"><TriangleAlert className="size-4 shrink-0" aria-hidden />Bila Anda sebenarnya hadir di hari tanpa catatan, minta admin menambahkan koreksi absen.</p>}
    </section>}
    {entries && entries.length > 0 && <ul className="space-y-3" aria-label={`Riwayat absen ${label}`}>
      {entries.map((entry) => entry.kind === 'attendance'
        ? <AttendanceCard key={entry.date} row={entry.row} openId={today ? (today.record?.id ?? null) : undefined} at={at} />
        : <OtherDay key={entry.date} entry={entry} waiting={context!.waiting.includes(entry.date)} />)}
    </ul>}
  </div>
}

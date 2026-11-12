/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { CalendarX, ChevronLeft, ChevronRight, Clock, TriangleAlert } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import type { AttendanceRow, TodayStatus } from '@/features/attendance/contract'
import type { ListPage } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { formatMinutes } from '../hours'
import { clock, dayOf, duration } from './format'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const shiftMonth = (month: string, offset: number) => {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + offset, 1))
  return date.toISOString().slice(0, 7)
}
const monthTitle = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' })
const weekday = new Intl.DateTimeFormat('id-ID', { weekday: 'long' })
const fullDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })

/** One month at a time (at most 31 rows, so the list API's page size of 100 always covers it). The month lives in the URL. */
export default function History() {
  const { data: today } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const [params, setParams] = useSearchParams()
  const current = today?.date.slice(0, 7)
  const requested = params.get('month')
  const month = requested && MONTH.test(requested) ? requested : current
  const { data, error } = useQuery<ListPage<AttendanceRow>>({ queryKey: [`/api/attendance?q=${month}&size=100`], enabled: month !== undefined })
  const time = clock(today?.timezone ?? 'Asia/Jakarta')
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'
  if (!month) return <Skeleton className="h-96" />

  const go = (offset: number) => setParams(shiftMonth(month, offset) === current ? {} : { month: shiftMonth(month, offset) })
  const label = monthTitle.format(dayOf(`${month}-15`))

  return <div className="space-y-6 pt-3">
    <div className="flex items-center justify-between">
      <Button variant="ghost" size="icon" aria-label="Bulan sebelumnya" onClick={() => go(-1)}><ChevronLeft /></Button>
      <h1 className="text-xl font-bold capitalize">{label}</h1>
      <Button variant="ghost" size="icon" aria-label="Bulan berikutnya" disabled={month >= (current ?? month)} onClick={() => go(1)}><ChevronRight /></Button>
    </div>

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>}
    {data && data.items.length === 0 && <div className="rounded-2xl bg-card p-8 text-center text-muted-foreground shadow-sm"><CalendarX className="mx-auto mb-2 size-8" aria-hidden />Tidak ada absensi di bulan ini.</div>}
    {data && data.items.length > 0 && <dl className="grid grid-cols-3 divide-x rounded-2xl bg-card py-3 text-center shadow-sm" aria-label={`Ringkasan ${label}`}>
      {([
        ['Hari hadir', String(data.items.length)],
        ['Terlambat', `${data.items.filter((row) => row.late).length}×`],
        ['Lembur', formatMinutes(data.items.reduce((sum, row) => sum + row.overtime_min, 0))],
      ] as const).map(([term, value]) => <div key={term}><dt className="text-xs text-muted-foreground">{term}</dt><dd className="text-lg font-bold tabular-nums">{value}</dd></div>)}
    </dl>}
    {data && data.items.length > 0 && <ul className="space-y-4" aria-label={`Riwayat absen ${label}`}>
      {data.items.map((row) => <li key={row.id} className="overflow-hidden rounded-2xl bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-lg font-bold capitalize">{weekday.format(dayOf(row.date))}</p>
            <p className="text-sm text-muted-foreground">{fullDate.format(dayOf(row.date))}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.late ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300'}`}>{row.late ? 'Terlambat' : 'Tepat Waktu'}</span>
        </div>
        <div className="mt-4 flex items-center justify-around border-t pt-4">
          <div className="text-center"><p className="text-sm text-muted-foreground">Masuk</p><p className="font-semibold tabular-nums">{at(row.check_in_at)}</p></div>
          <div className="text-center text-primary"><Clock className="mx-auto" /><p className="mt-1 text-xs font-semibold tabular-nums">{row.check_out_at ? duration(row.check_in_at, row.check_out_at) : row.id === today?.record?.id ? 'Belum pulang' : 'Tanpa check-out'}</p></div>
          <div className="text-center"><p className="text-sm text-muted-foreground">Pulang</p><p className="font-semibold tabular-nums">{at(row.check_out_at)}</p></div>
        </div>
        {!row.check_out_at && today && row.id !== today.record?.id && <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200"><TriangleAlert className="size-4 shrink-0" aria-hidden />Check-out hari ini tidak tercatat. Minta admin mengisi jam pulang Anda.</p>}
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
      </li>)}
    </ul>}
  </div>
}

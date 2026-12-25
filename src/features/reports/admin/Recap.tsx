/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { dayOf, monthTitle } from '@/features/attendance/app/format'
import { MONTH_PATTERN } from '@/features/attendance/contract'
import { formatMinutes } from '@/features/attendance/hours'
import { isCalendarMonth, shiftMonth } from '@/features/attendance/month'
import type { MonthRecap, RecapRow } from '@/features/reports/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { formatRange } from '@/ui/period'
import { ReportTable, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { RecomputeDialog } from './RecomputeDialog'

const MINUTES = new Set(['late_min', 'early', 'overtime', 'incidental'])
const COLUMNS: ReportColumn[] = [
  ['work_days', 'Hari kerja'], ['present', 'Hadir'], ['late', 'Telat (×)'], ['late_min', 'Lama telat'], ['early', 'Pulang cepat'], ['no_check_out', 'Tanpa check-out'],
  ['annual', 'Cuti'], ['sick', 'Sakit'], ['special', 'Izin khusus'], ['missing', 'Tanpa catatan'], ['overtime', 'Lembur'], ['incidental', 'Lembur insidental'], ['incidental_open', 'Insidental belum selesai'],
].map(([id, header]) => ({ id: id!, header: header!, width: '6rem' }))
const format = (value: number, column: ReportColumn) => MINUTES.has(column.id) ? formatMinutes(value) : value === 0 ? '–' : String(value)
const values = (row: RecapRow) => ({
  work_days: row.work_days, present: row.present, late: row.late, late_min: row.late_min, early: row.early_min, no_check_out: row.no_check_out,
  annual: row.leave.annual, sick: row.leave.sick, special: row.leave.special, missing: row.missing, overtime: row.overtime_min, incidental: row.incidental_min, incidental_open: row.incidental_open,
})

/** One line per employee for a monthly period, for payroll. The month it closes in lives in the URL; the name opens that employee's days in Laporan. */
export default function Recap() {
  const [params, setParams] = useSearchParams()
  const [recomputing, setRecomputing] = useState(false)
  const requested = params.get('month')
  const query = requested && MONTH_PATTERN.test(requested) ? `?month=${requested}` : ''
  const { data, error } = useQuery<MonthRecap>({ queryKey: [`/api/admin/recap${query}`] })
  const month = data?.month
  const current = data?.current
  const go = (offset: number) => { const next = shiftMonth(month!, offset); setParams(next === current ? {} : { month: next }) }

  const rows: ReportRow[] = data?.rows.map((row) => ({
    id: String(row.user_id), values: values(row),
    label: <span className="flex items-center gap-2"><Link to={`/admin/reports?employee=${row.user_id}&from=${data.from}&to=${data.to}`} className="font-medium hover:underline">{row.name}</Link>{!row.active && <Badge variant="secondary">Nonaktif</Badge>}</span>,
  })) ?? []
  if (data && data.rows.length > 1) {
    const total: Record<string, number> = {}
    for (const row of data.rows) for (const [key, value] of Object.entries(values(row))) total[key] = (total[key] ?? 0) + value
    rows.push({ id: 'total', kind: 'total', label: 'Total', values: total })
  }

  return <div className="space-y-6">
    <PageHeader title="Rekap bulanan" description="Kehadiran, izin, dan lembur setiap karyawan dalam satu bulan, untuk penggajian."
      actions={<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!month} onClick={() => setRecomputing(true)}><RefreshCw />Hitung ulang</Button><Button variant="outline" asChild><a href={`/api/admin/recap/export${query}`} download><Download />Ekspor CSV</a></Button></div>} />
    <div className="flex items-center gap-2">
      <Button variant="outline" size="icon" aria-label="Bulan sebelumnya" disabled={!month} onClick={() => go(-1)}><ChevronLeft /></Button>
      <div className="min-w-48 text-center" aria-live="polite">
        <p className="font-medium capitalize">{month ? monthTitle.format(dayOf(`${month}-15`)) : '…'}</p>
        {data && !isCalendarMonth(data) && <p className="text-xs text-muted-foreground">{formatRange(data)}</p>}
      </div>
      <Button variant="outline" size="icon" aria-label="Bulan berikutnya" disabled={!month || month >= current!} onClick={() => go(1)}><ChevronRight /></Button>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-64" />}
    {/* A grid track that may shrink to zero: the wide table scrolls in its own box instead of widening the page. */}
    {data && <div className="grid grid-cols-[minmax(0,1fr)]"><ReportTable columns={COLUMNS} rows={rows} format={format} labelHeader="Karyawan" empty="Belum ada karyawan." /></div>}
    <div className="space-y-1 text-xs text-muted-foreground">
      {month !== undefined && month === current && <p>Periode ini belum selesai: angka dihitung sampai hari ini.</p>}
      <p><strong className="font-medium">Hadir</strong> termasuk masuk di hari libur, jadi bisa melebihi hari kerja. <strong className="font-medium">Lama telat</strong> hanya dari hari yang dinyatakan terlambat (melewati toleransi).</p>
      <p><strong className="font-medium">Tanpa catatan</strong> adalah hari kerja yang lewat tanpa absen dan tanpa izin. Periksa dulu sebelum memotong gaji: karyawan bisa saja lupa absen.</p>
      <p><strong className="font-medium">Lembur insidental</strong> dicatat terpisah dan bisa beririsan dengan Lembur, jadi jangan langsung dijumlahkan. Yang belum selesai tidak terhitung: isi waktu selesainya di <Link to={`/admin/overtime?punch=open${data ? `&from=${data.from}&to=${data.to}` : ''}`} className="underline">Lembur insidental</Link>.</p>
      <p><strong className="font-medium">Hitung ulang</strong> diperlukan setelah menambah hari libur atau mengubah hari kerja shift untuk tanggal yang sudah lewat.</p>
    </div>
    {recomputing && month && <RecomputeDialog month={month} title={monthTitle.format(dayOf(`${month}-15`))} onClose={() => setRecomputing(false)} onDone={(message) => { toast.success(message); setRecomputing(false) }} />}
  </div>
}

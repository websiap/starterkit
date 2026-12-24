/** @jsxImportSource react */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import type { Report as Answer, ReportSums } from '@/features/armada/contract'
import { addMonths, dayOf, isMonth } from '@/features/armada/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { CopyTsv } from '@/ui/CopyTsv'
import { PageHeader } from '@/ui/page'
import { reportCells, ReportTable, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { useOffice } from '../app/office'

const COLUMNS: ReportColumn[] = [
  { id: 'bookings', header: 'Pesanan', width: '6rem' }, { id: 'dinas', header: 'Jam Dinas', width: '7rem' }, { id: 'pribadi', header: 'Jam Pribadi', width: '7rem' },
  { id: 'hours', header: 'Total jam', width: '7rem' }, { id: 'km', header: 'Perkiraan km', width: '8rem' },
]
const whole = new Intl.NumberFormat('id-ID'), hours = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
/** Hours arrive as minutes, so a total is the sum of minutes and is rounded once. */
const format = (value: number, { id }: ReportColumn) => id === 'bookings' || id === 'km' ? whole.format(value) : hours.format(value / 60)
const values = ({ bookings, dinas, pribadi, km }: ReportSums) => ({ bookings, dinas, pribadi, hours: dinas + pribadi, km })

export default function Report() {
  const office = useOffice()
  const [params, setParams] = useSearchParams()
  const current = dayOf(Date.now(), office.zone).slice(0, 7), asked = params.get('bulan'), month = isMonth(asked) ? asked : current
  const go = (bulan: string) => setParams(bulan === current ? {} : { bulan }, { replace: true })
  const { data, error, isPlaceholderData } = useQuery<Answer>({ queryKey: [`/api/admin/armada/report?month=${month}`], placeholderData: keepPreviousData })
  const title = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))
  const rows: ReportRow[] = data ? [
    ...data.cars.map((row): ReportRow => ({ id: String(row.car.id), label: <span className="block w-28 whitespace-normal sm:w-auto">{row.car.name} <span className="whitespace-nowrap text-muted-foreground">{row.car.plate}</span></span>, text: `${row.car.name} (${row.car.plate})`, values: values(row) })),
    { id: 'total', label: 'Total', kind: 'total', values: values(data.total) },
  ] : []

  return <div className="space-y-6">
    <PageHeader title="Laporan" description={`Pemakaian mobil per bulan, dihitung dalam waktu kantor (${office.short}).`} actions={<>
      {data && <CopyTsv size="default" rows={() => reportCells(COLUMNS, rows, format, 'Mobil')} />}
      <Button asChild variant="outline"><a href={`/api/admin/armada/report/csv?month=${month}`} download><Download />Unduh CSV</a></Button>
    </>} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon" className="size-9" aria-label="Bulan sebelumnya" onClick={() => go(addMonths(month, -1))}><ChevronLeft /></Button>
        <Button variant="outline" onClick={() => go(current)}>Bulan ini</Button>
        <Button variant="outline" size="icon" className="size-9" aria-label="Bulan berikutnya" disabled={month >= current} onClick={() => go(addMonths(month, 1))}><ChevronRight /></Button>
      </div>
      <h2 className="text-lg font-medium" aria-live="polite">{title}</h2>
    </div>
    {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <Skeleton className="h-48 w-full" />
      : <ReportTable className={isPlaceholderData ? 'opacity-60' : undefined} columns={COLUMNS} rows={data.cars.length ? rows : []} format={format} labelHeader="Mobil" empty="Belum ada mobil." />}
    <p className="text-sm text-muted-foreground">Dihitung: pesanan yang disetujui atau selesai dan sudah dimulai. Pesanan yang melewati pergantian bulan dibagi jamnya; jumlah pesanan dan km masuk ke bulan mulainya. Unduhan CSV berisi satu baris per pesanan.</p>
  </div>
}

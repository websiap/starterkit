/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import type { AttendanceRow, TodayStatus } from '@/features/attendance/contract'
import { Badge } from '@/ui/components/badge'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { clock, dayOf, duration, shortDate } from './format'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: [{ value: 'on_time', label: 'Tepat waktu' }, { value: 'late', label: 'Terlambat' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)

export default function History() {
  const table = useDataTable<AttendanceRow>({ endpoint: '/api/attendance', facets: FACET_IDS, defaultSort: '-date' })
  // The app timezone comes with today's status (already cached by the home page).
  const { data: today } = useQuery<TodayStatus>({ queryKey: ['/api/attendance/today'] })
  const time = clock(today?.timezone ?? 'Asia/Jakarta')
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'

  const columns: Column<AttendanceRow>[] = [
    { id: 'date', header: 'Tanggal', sortable: true, cell: (r) => <span className="font-medium">{shortDate.format(dayOf(r.date))}</span> },
    { id: 'check_in_at', header: 'Masuk', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.check_in_at)}</span> },
    { id: 'check_out_at', header: 'Pulang', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.check_out_at)}</span> },
    { id: 'duration', header: 'Durasi', cell: (r) => <span className="tabular-nums text-muted-foreground">{r.check_out_at ? duration(r.check_in_at, r.check_out_at) : '–'}</span> },
    { id: 'late', header: 'Status', sortable: true, cell: (r) => <Badge variant={r.late ? 'destructive' : 'outline'}>{r.late ? 'Terlambat' : 'Tepat waktu'}</Badge> },
    { id: 'location', header: 'Lokasi', cell: (r) => <span className="text-muted-foreground">{r.location_name ?? '–'}</span> },
  ]

  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Riwayat absen</h1><p className="text-sm text-muted-foreground">Cari berdasarkan tanggal, misalnya 2026-11 untuk satu bulan.</p></div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(r) => r.id} searchPlaceholder="Cari tanggal, mis. 2026-11" empty="Belum ada riwayat absen." />
  </div>
}

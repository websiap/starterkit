/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon } from 'lucide-react'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import type { Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import type { AdminOvertime } from '@/features/overtime/contract'
import type { Settings } from '@/features/settings/contract'
import { Badge } from '@/ui/components/badge'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'

const FACETS: Facet[] = [{ id: 'punch', title: 'Status', options: [{ value: 'open', label: 'Berjalan' }, { value: 'done', label: 'Selesai' }] }]
const EXTRA = ['from', 'to', 'employee'] as const
const ALL = 'all'

export default function Overtime() {
  const table = useDataTable<AdminOvertime>({ endpoint: '/api/admin/overtime', facets: ['punch'], defaultSort: '-date', extra: EXTRA })
  const { data: settings } = useQuery<Settings>({ queryKey: ['/api/admin/settings'] })
  const employees = useQuery<ListPage<Employee>>({ queryKey: ['/api/admin/employees?size=100'] })
  const time = clock(settings?.timezone ?? 'Asia/Jakarta')
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'

  const columns: Column<AdminOvertime>[] = [
    { id: 'name', header: 'Karyawan', sortable: true, cell: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-xs text-muted-foreground">@{r.username}</span></span> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (r) => <span className="whitespace-nowrap">{shortDate.format(dayOf(r.date))}</span> },
    { id: 'start_at', header: 'Mulai', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.start_at)}</span> },
    { id: 'end_at', header: 'Selesai', sortable: true, cell: (r) => r.end_at ? <span className="tabular-nums">{at(r.end_at)}</span> : r.start_at ? <Badge variant="secondary">Berjalan</Badge> : <span>–</span> },
    { id: 'duration', header: 'Durasi', cell: (r) => <span className="tabular-nums text-muted-foreground">{r.start_at && r.end_at ? duration(r.start_at, r.end_at) : '–'}</span> },
    { id: 'instruction', header: 'Instruksi', cell: (r) => <span className="flex max-w-xs flex-col"><span className="break-words">{r.instruction || '–'}</span>{r.detail && <span className="text-xs break-words text-muted-foreground">{r.detail}</span>}</span> },
    { id: 'photos', header: 'Foto', cell: (r) => <span className="flex items-center gap-2 text-muted-foreground">
      {r.start_photo && <a href={`/api/overtime/${r.id}/start`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><ImageIcon className="size-4" />Mulai</a>}
      {r.end_photo && <a href={`/api/overtime/${r.id}/end`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><ImageIcon className="size-4" />Selesai</a>}
    </span> },
  ]

  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Lembur insidental</h1><p className="text-sm text-muted-foreground">Lembur yang dimulai dan diselesaikan sendiri oleh karyawan, dengan instruksi, foto, dan lokasi. Lembur dari jam pulang dan hari libur ada di Laporan.</p></div>
    <div className="grid gap-4 sm:grid-cols-3" role="group" aria-label="Filter lembur">
      <div className="space-y-1.5"><Label htmlFor="ot-from">Dari tanggal</Label><Input id="ot-from" type="date" value={table.extra.from ?? ''} max={table.extra.to || undefined} onChange={(e) => table.setExtra({ from: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor="ot-to">Sampai tanggal</Label><Input id="ot-to" type="date" value={table.extra.to ?? ''} min={table.extra.from || undefined} onChange={(e) => table.setExtra({ to: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor="ot-employee">Karyawan</Label>
        <Select value={table.extra.employee || ALL} onValueChange={(value) => table.setExtra({ employee: value === ALL ? '' : value })}>
          <SelectTrigger id="ot-employee" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Semua karyawan</SelectItem>{employees.data?.items.map((e) => <SelectItem key={e.user_id} value={String(e.user_id)}>{e.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(r) => r.id} searchPlaceholder="Cari nama atau instruksi…" empty="Belum ada lembur insidental." />
  </div>
}

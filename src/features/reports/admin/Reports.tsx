/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, Eye, Image as ImageIcon, MoreHorizontal, Pencil, Plus, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import { formatMinutes } from '@/features/attendance/hours'
import type { Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import { EXPORT_MAX_ROWS, type DashboardSummary, type ReportRow } from '@/features/reports/contract'
import type { Settings } from '@/features/settings/contract'
import type { Shift } from '@/features/shifts/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { CorrectionDialog, type CorrectionTarget } from './CorrectionDialog'

const FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: [{ value: 'on_time', label: 'Tepat waktu' }, { value: 'late', label: 'Terlambat' }] },
  { id: 'punch', title: 'Pulang', options: [{ value: 'open', label: 'Belum pulang' }, { value: 'done', label: 'Sudah pulang' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)
const EXTRA = ['from', 'to', 'employee', 'shift'] as const
const ALL = 'all'

export default function Reports() {
  const table = useDataTable<ReportRow>({ endpoint: '/api/admin/reports', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const { data: settings } = useQuery<Settings>({ queryKey: ['/api/admin/settings'] })
  const { data: today } = useQuery<DashboardSummary>({ queryKey: ['/api/admin/dashboard'] })
  const employees = useQuery<ListPage<Employee>>({ queryKey: ['/api/admin/employees?size=100'] })
  const shifts = useQuery<ListPage<Shift>>({ queryKey: ['/api/admin/shifts?size=100'] })
  const [correcting, setCorrecting] = useState<{ target: CorrectionTarget } | null>(null)

  // Open on the current month. Once only: clearing the dates afterwards is the admin's choice.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !today) return
    started.current = true
    if (!table.extra.from && !table.extra.to) table.setExtra({ from: `${today.date.slice(0, 7)}-01`, to: today.date })
  })

  const time = clock(settings?.timezone ?? 'Asia/Jakarta')
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'
  const columns: Column<ReportRow>[] = [
    { id: 'name', header: 'Karyawan', sortable: true, cell: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-xs text-muted-foreground">@{r.username}{r.shift_name ? ` · ${r.shift_name}` : ''}</span></span> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (r) => <span className="whitespace-nowrap">{shortDate.format(dayOf(r.date))}</span> },
    { id: 'check_in_at', header: 'Masuk', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.check_in_at)}</span> },
    { id: 'check_out_at', header: 'Pulang', sortable: true, cell: (r) => r.check_out_at ? <span className="tabular-nums">{at(r.check_out_at)}</span> : <Badge variant="secondary">Belum pulang</Badge> },
    { id: 'duration', header: 'Durasi', cell: (r) => <span className="tabular-nums text-muted-foreground">{r.check_out_at ? duration(r.check_in_at, r.check_out_at) : '–'}</span> },
    { id: 'overtime', header: 'Telat / lembur', cell: (r) => <span className="flex flex-col text-xs tabular-nums text-muted-foreground"><span>Telat {formatMinutes(r.late_min)}</span>{r.early_min > 0 && <span>Pulang cepat {formatMinutes(r.early_min)}</span>}<span className={r.overtime_min > 0 ? 'font-medium text-foreground' : ''}>Lembur {formatMinutes(r.overtime_min)}</span></span> },
    { id: 'late', header: 'Status', sortable: true, cell: (r) => <Badge variant={r.late ? 'destructive' : 'outline'}>{r.late ? 'Terlambat' : 'Tepat waktu'}</Badge> },
    { id: 'evidence', header: 'Bukti', cell: (r) => <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
      {(r.check_in_photo || r.check_out_photo) && <span title="Ada foto selfie" className="inline-flex items-center gap-1"><ImageIcon className="size-4" /><span className="sr-only">Foto selfie</span></span>}
      {(r.report_start || r.report_end) && <span title="Ada laporan kerja" className="inline-flex items-center gap-1"><FileText className="size-4" /><span className="sr-only">Laporan kerja</span></span>}
      {r.corrected && <Badge variant="secondary">Dikoreksi</Badge>}
    </span> },
  ]

  const ready = Boolean(settings && employees.data)
  const set = (key: (typeof EXTRA)[number]) => (value: string) => table.setExtra({ [key]: value === ALL ? '' : value })

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Laporan absensi</h1><p className="text-sm text-muted-foreground">Absensi karyawan per hari, dengan bukti foto dan laporan kerja. Koreksi tercatat di riwayat audit.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild><a href={`/api/admin/reports/export${table.query ? `?${table.query}` : ''}`} download><Download />Ekspor CSV</a></Button>
        <Button onClick={() => setCorrecting({ target: null })} disabled={!ready}><Plus />Tambah manual</Button>
      </div>
    </div>

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label="Filter laporan">
      <div className="space-y-1.5"><Label htmlFor="report-from">Dari tanggal</Label><Input id="report-from" type="date" value={table.extra.from ?? ''} max={table.extra.to || undefined} onChange={(e) => table.setExtra({ from: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor="report-to">Sampai tanggal</Label><Input id="report-to" type="date" value={table.extra.to ?? ''} min={table.extra.from || undefined} onChange={(e) => table.setExtra({ to: e.target.value })} /></div>
      <div className="space-y-1.5"><Label htmlFor="report-employee">Karyawan</Label>
        <Select value={table.extra.employee || ALL} onValueChange={set('employee')}>
          <SelectTrigger id="report-employee" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Semua karyawan</SelectItem>{employees.data?.items.map((e) => <SelectItem key={e.user_id} value={String(e.user_id)}>{e.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5"><Label htmlFor="report-shift">Shift (saat ini)</Label>
        <Select value={table.extra.shift || ALL} onValueChange={set('shift')}>
          <SelectTrigger id="report-shift" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Semua shift</SelectItem>{shifts.data?.items.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>

    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(r) => r.id} searchPlaceholder="Cari nama atau username…" empty="Tidak ada absensi pada rentang ini."
      actions={(r) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk absensi ${r.name} ${r.date}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild><Link to={`/admin/reports/${r.id}`}><Eye />Lihat detail</Link></DropdownMenuItem>
          <DropdownMenuItem disabled={!ready} onSelect={() => setCorrecting({ target: { id: r.id, name: r.name, check_in_at: r.check_in_at, check_out_at: r.check_out_at } })}><Pencil />Koreksi</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />
    <p className="text-xs text-muted-foreground">Ekspor CSV memakai filter di atas dan memuat paling banyak {EXPORT_MAX_ROWS.toLocaleString('id-ID')} baris; persempit rentang tanggal bila lebih banyak.</p>

    {correcting && settings && employees.data && <CorrectionDialog target={correcting.target} employees={employees.data.items} timezone={settings.timezone}
      onClose={() => setCorrecting(null)} onDone={(message) => { toast.success(message); setCorrecting(null) }} />}
  </div>
}

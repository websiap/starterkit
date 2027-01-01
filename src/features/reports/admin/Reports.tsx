/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, Eye, Image as ImageIcon, MoreHorizontal, Pencil, Plus, FileText, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import { formatMinutes } from '@/features/attendance/hours'
import { periodAt } from '@/features/attendance/month'
import { EmployeeChip, PeriodFilter, usePeriod } from '@/features/common/PeriodFilter'
import type { Employee } from '@/features/employees/contract'
import type { ListPage } from '@/features/list/contract'
import { EXPORT_MAX_ROWS, type Deletion, type ReportRow } from '@/features/reports/contract'
import { useSettings } from '@/features/attendance/admin/useSettings'
import type { Settings } from '@/features/attendance/contract'
import type { Shift } from '@/features/shifts/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Skeleton } from '@/ui/components/skeleton'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { todayIn, type DateRange } from '@/ui/period'
import { CorrectionDialog, type CorrectionTarget } from './CorrectionDialog'
import { DeleteManualDialog, type DeleteTarget } from './DeleteManualDialog'

const FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: [{ value: 'on_time', label: 'Tepat waktu' }, { value: 'late', label: 'Terlambat' }] },
  { id: 'punch', title: 'Pulang', options: [{ value: 'open', label: 'Belum pulang' }, { value: 'done', label: 'Sudah pulang' }] },
]
const FACET_IDS = ['shift', ...FACETS.map((facet) => facet.id)]
const EXTRA = ['from', 'to', 'employee'] as const

export default function Reports() {
  const settings = useSettings()
  const today = settings && todayIn(settings.timezone)
  const period = usePeriod(settings && today ? periodAt(today, settings.period_end_day) : null)
  return settings && today && period ? <ReportsTable settings={settings} period={period} today={today} /> : <Skeleton className="h-96 w-full" />
}

function ReportsTable({ settings, period, today }: { settings: Settings; period: DateRange; today: string }) {
  const table = useDataTable<ReportRow>({ endpoint: '/api/admin/reports', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const employees = useQuery<ListPage<Employee>>({ queryKey: ['/api/admin/employees?size=100'] })
  const shifts = useQuery<ListPage<Shift>>({ queryKey: ['/api/admin/shifts?size=100'] })
  const [correcting, setCorrecting] = useState<{ target: CorrectionTarget } | null>(null)
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null)
  const range = new URLSearchParams(Object.entries(table.extra).filter(([, value]) => value) as [string, string][]).toString()
  const deleted = useQuery<Deletion[]>({ queryKey: [`/api/admin/reports/deleted?${range}`] })

  const time = clock(settings.timezone)
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'
  const columns: Column<ReportRow>[] = [
    { id: 'name', header: 'Karyawan', sortable: true, cell: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-xs text-muted-foreground">@{r.username}{r.shift_name ? ` · ${r.shift_name}` : ''}</span></span> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (r) => <span className="whitespace-nowrap">{shortDate.format(dayOf(r.date))}</span> },
    { id: 'check_in_at', header: 'Masuk', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.check_in_at)}</span> },
    { id: 'check_out_at', header: 'Pulang', sortable: true, cell: (r) => r.check_out_at ? <span className="tabular-nums">{at(r.check_out_at)}</span> : <Badge variant="secondary">Belum pulang</Badge> },
    { id: 'duration', header: 'Durasi', cell: (r) => <span className="tabular-nums text-muted-foreground">{r.check_out_at ? duration(r.check_in_at, r.check_out_at) : '–'}</span> },
    { id: 'overtime', header: 'Telat / lembur', cell: (r) => <span className="flex flex-col text-xs tabular-nums text-muted-foreground"><span>Telat {formatMinutes(r.late_min)}</span>{r.early_min > 0 && <span>Pulang cepat {formatMinutes(r.early_min)}</span>}<span className={r.overtime_min > 0 ? 'font-medium text-foreground' : ''}>Lembur {formatMinutes(r.overtime_min)}</span></span> },
    { id: 'late', header: 'Status', sortable: true, cell: (r) => <Badge variant={r.late ? 'destructive' : 'outline'}>{r.late ? 'Terlambat' : 'Tepat waktu'}</Badge> },
    { id: 'evidence', header: 'Bukti', cell: (r) => r.check_in_photo || r.check_out_photo || r.report_start || r.report_end || r.corrected ? <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
      {(r.check_in_photo || r.check_out_photo) && <span title="Ada foto selfie" className="inline-flex items-center gap-1"><ImageIcon className="size-4" /><span className="sr-only">Foto selfie</span></span>}
      {(r.report_start || r.report_end) && <span title="Ada laporan kerja" className="inline-flex items-center gap-1"><FileText className="size-4" /><span className="sr-only">Laporan kerja</span></span>}
      {r.corrected && <Badge variant="secondary">Dikoreksi</Badge>}
    </span> : <span className="text-muted-foreground">–</span> },
  ]

  const ready = Boolean(employees.data)
  const shiftFacet: Facet = { id: 'shift', title: 'Shift', options: shifts.data?.items.map((s) => ({ value: String(s.id), label: s.name })) ?? [] }
  const picked = table.extra.employee
  const pickedName = employees.data?.items.find((e) => String(e.user_id) === picked)?.name ?? table.data?.items.find((r) => String(r.user_id) === picked)?.name ?? 'Satu karyawan'

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Laporan absensi</h1><p className="text-sm text-muted-foreground">Absensi karyawan per hari, dengan bukti foto dan laporan kerja. Koreksi tercatat di riwayat audit.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild><a href={`/api/admin/reports/export${table.query ? `?${table.query}` : ''}`} download><Download />Ekspor CSV</a></Button>
        <Button onClick={() => setCorrecting({ target: null })} disabled={!ready}><Plus />Tambah manual</Button>
      </div>
    </div>

    <DataTable table={table} columns={columns} facets={[shiftFacet, ...FACETS]} mobileCards rowKey={(r) => r.id} searchPlaceholder="Cari nama atau username…" empty="Tidak ada absensi pada rentang ini."
      toolbar={<><PeriodFilter value={period} today={today} endDay={settings.period_end_day} onChange={table.setExtra} />{picked && <EmployeeChip name={pickedName} onClear={() => table.setExtra({ employee: '' })} />}</>}
      actions={(r) => <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" aria-label={`Aksi untuk absensi ${r.name} ${r.date}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild><Link to={`/admin/reports/${r.id}`}><Eye />Lihat detail</Link></DropdownMenuItem>
          <DropdownMenuItem disabled={!ready} onSelect={() => setCorrecting({ target: { id: r.id, name: r.name, check_in_at: r.check_in_at, check_out_at: r.check_out_at } })}><Pencil />Koreksi</DropdownMenuItem>
          {r.manual && <DropdownMenuItem variant="destructive" onSelect={() => setDeleting({ id: r.id, name: r.name, date: r.date })}><Trash2 />Hapus</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>} />
    <p className="text-xs text-muted-foreground">Ekspor CSV memakai filter di atas dan memuat paling banyak {EXPORT_MAX_ROWS.toLocaleString('id-ID')} baris; persempit rentang tanggal bila lebih banyak. Shift adalah shift karyawan saat ini, bukan saat absen itu dicatat.</p>

    {deleted.data && deleted.data.length > 0 && <details className="rounded-xl border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">Absensi manual yang dihapus ({deleted.data.length})</summary>
      <ul className="mt-3 divide-y">{deleted.data.map((row) => <li key={row.id} className="space-y-0.5 py-2">
        <p><span className="font-medium">{row.name}</span> · {shortDate.format(dayOf(row.date))}, <span className="tabular-nums">{at(row.check_in_at)} – {row.check_out_at ? at(row.check_out_at) : 'belum pulang'}</span></p>
        <p className="break-words text-muted-foreground">Dihapus {row.admin ?? 'admin yang sudah dihapus'} pada {shortDate.format(new Date(row.created_at))}: {row.note}</p>
      </li>)}</ul>
    </details>}

    {deleting && <DeleteManualDialog target={deleting} onClose={() => setDeleting(null)} onDone={(message) => { toast.success(message); setDeleting(null) }} />}
    {correcting && employees.data && <CorrectionDialog target={correcting.target} employees={employees.data.items} timezone={settings.timezone}
      onClose={() => setCorrecting(null)} onDone={(message) => { toast.success(message); setCorrecting(null) }} />}
  </div>
}

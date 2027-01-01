/** @jsxImportSource react */
import { useState } from 'react'
import { Image as ImageIcon, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { clock, dayOf, duration, shortDate } from '@/features/attendance/app/format'
import { OPEN_WINDOW_MS, type Settings } from '@/features/attendance/contract'
import { periodAt } from '@/features/attendance/month'
import { EmployeeChip, PeriodFilter, usePeriod } from '@/features/common/PeriodFilter'
import type { AdminOvertime } from '@/features/overtime/contract'
import { useSettings } from '@/features/attendance/admin/useSettings'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { todayIn, type DateRange } from '@/ui/period'
import { OvertimeCorrectionDialog } from './OvertimeCorrectionDialog'

const FACETS: Facet[] = [{ id: 'punch', title: 'Status', options: [{ value: 'open', label: 'Belum selesai' }, { value: 'done', label: 'Selesai' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)
const EXTRA = ['from', 'to', 'employee'] as const

export default function Overtime() {
  const settings = useSettings()
  const today = settings && todayIn(settings.timezone)
  const period = usePeriod(settings && today ? periodAt(today, settings.period_end_day) : null)
  return settings && today && period ? <OvertimeTable settings={settings} period={period} today={today} /> : <Skeleton className="h-96 w-full" />
}

function OvertimeTable({ settings, period, today }: { settings: Settings; period: DateRange; today: string }) {
  const table = useDataTable<AdminOvertime>({ endpoint: '/api/admin/overtime', facets: FACET_IDS, defaultSort: '-date', extra: EXTRA })
  const [correcting, setCorrecting] = useState<AdminOvertime | null>(null)
  const picked = table.extra.employee
  const time = clock(settings.timezone)
  const at = (iso: string | null) => iso ? time.format(new Date(iso)) : '–'

  const columns: Column<AdminOvertime>[] = [
    { id: 'name', header: 'Karyawan', sortable: true, cell: (r) => <span className="flex flex-col"><span className="font-medium">{r.name}</span><span className="text-xs text-muted-foreground">@{r.username}</span></span> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (r) => <span className="whitespace-nowrap">{shortDate.format(dayOf(r.date))}</span> },
    { id: 'start_at', header: 'Mulai', sortable: true, cell: (r) => <span className="tabular-nums">{at(r.start_at)}</span> },
    { id: 'end_at', header: 'Selesai', sortable: true, cell: (r) => r.end_at ? <span className="tabular-nums">{at(r.end_at)}</span> : r.start_at ? (Date.now() - Date.parse(r.start_at) > OPEN_WINDOW_MS ? <Badge variant="destructive">Lupa selesai</Badge> : <Badge variant="secondary">Berjalan</Badge>) : <span>–</span> },
    { id: 'duration', header: 'Durasi', cell: (r) => <span className="flex flex-wrap items-center gap-1.5 tabular-nums text-muted-foreground">{r.start_at && r.end_at ? duration(r.start_at, r.end_at) : '–'}{r.corrected && <Badge variant="secondary">Dikoreksi</Badge>}</span> },
    { id: 'instruction', header: 'Instruksi', cell: (r) => <span className="flex flex-col sm:max-w-xs"><span className="break-words">{r.instruction || '–'}</span>{r.detail && <span className="text-xs break-words text-muted-foreground">{r.detail}</span>}</span> },
    { id: 'photos', header: 'Foto', cell: (r) => r.start_photo || r.end_photo ? <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
      {r.start_photo && <a href={`/api/overtime/${r.id}/start`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><ImageIcon className="size-4" />Mulai</a>}
      {r.end_photo && <a href={`/api/overtime/${r.id}/end`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><ImageIcon className="size-4" />Selesai</a>}
    </span> : <span className="text-muted-foreground">–</span> },
  ]

  return <div className="space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Lembur insidental</h1><p className="text-sm text-muted-foreground">Lembur yang dimulai dan diselesaikan sendiri oleh karyawan, dengan instruksi, foto, dan lokasi. Lembur dari jam pulang dan hari libur ada di Laporan.</p></div>
    <DataTable table={table} columns={columns} facets={FACETS} mobileCards rowKey={(r) => r.id} searchPlaceholder="Cari nama atau instruksi…" empty="Tidak ada lembur insidental pada rentang ini."
      actions={(r) => <Button variant="ghost" size="icon" className="size-8" aria-label={`Koreksi lembur ${r.name} ${r.date}`} title="Koreksi" onClick={() => setCorrecting(r)}><Pencil /></Button>}
      toolbar={<><PeriodFilter value={period} today={today} endDay={settings.period_end_day} onChange={table.setExtra} />{picked && <EmployeeChip name={table.data?.items.find((r) => String(r.user_id) === picked)?.name ?? 'Satu karyawan'} onClear={() => table.setExtra({ employee: '' })} />}</>} />
    {correcting && <OvertimeCorrectionDialog session={correcting} timezone={settings.timezone} onClose={() => setCorrecting(null)} onDone={(message) => { toast.success(message); setCorrecting(null) }} />}
  </div>
}

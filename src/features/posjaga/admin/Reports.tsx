/** @jsxImportSource react */
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { dateTime, fullDate } from '../app/format'
import { reportLine } from '../app/ReportView'
import type { ReportSummary } from '../contract'
import { DeleteReport } from './DeleteReport'
import { ListFilters } from './filters'

const EXTRA = ['from', 'to', 'officer', 'slot'] as const
const COLUMNS: Column<ReportSummary>[] = [
  { id: 'started_at', header: 'Shift', sortable: true, cell: (row) => <Link to={`/admin/reports/${row.id}`} className="font-medium underline-offset-4 hover:underline">{row.slot_name}, {fullDate(row.started_at)}</Link> },
  { id: 'officer', header: 'Petugas', sortable: true, cell: (row) => row.officer },
  { id: 'content', header: 'Isi', cell: (row) => <span className="flex flex-wrap items-center gap-2">{reportLine(row)}{row.problems && <Badge variant="outline">Ada temuan</Badge>}</span> },
  { id: 'submitted_at', header: 'Dikirim', sortable: true, cell: (row) => <span className="tabular-nums">{dateTime(row.submitted_at)}</span> },
]

export default function Reports() {
  const table = useDataTable<ReportSummary>({ endpoint: '/api/admin/posjaga/reports', defaultSort: '-submitted_at', extra: EXTRA })
  const [deleting, setDeleting] = useState<ReportSummary | null>(null)
  return <div className="space-y-6">
    <PageHeader title="Laporan shift" description="Laporan yang sudah dikirim petugas." />
    <ListFilters extra={table.extra} setExtra={table.setExtra} withSlot />
    <DataTable table={table} columns={COLUMNS} rowKey={(row) => row.id} mobileCards searchPlaceholder="Cari nama petugas" empty="Belum ada laporan yang cocok."
      actions={(row) => <Button variant="ghost" size="icon" aria-label={`Hapus laporan ${row.officer}, ${dateTime(row.submitted_at)}`} onClick={() => setDeleting(row)}><Trash2 /></Button>} />
    <DeleteReport report={deleting} onClose={() => setDeleting(null)} />
  </div>
}

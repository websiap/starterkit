/** @jsxImportSource react */
import { LOCALE } from '@/locale'
import type { ActivityLogItem } from '../contract'
import { Badge } from '@/ui/components/badge'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'

const ENTITY_OPTIONS = [
  { value: 'workflow', label: 'Alur Kerja' },
  { value: 'run', label: 'Eksekusi' },
  { value: 'task_run', label: 'Tugas' },
  { value: 'approval', label: 'Persetujuan' },
  { value: 'page', label: 'Halaman SOP' },
  { value: 'file', label: 'File' },
  { value: 'dataset', label: 'Data Set' },
  { value: 'comment', label: 'Komentar' },
  { value: 'saved_view', label: 'Tampilan' },
  { value: 'org', label: 'Organisasi' },
]

const ENTITY_FACETS: Facet[] = [{ id: 'entity_type', title: 'Bagian', options: ENTITY_OPTIONS }]

const entityLabel = (type: string) => ENTITY_OPTIONS.find((option) => option.value === type)?.label ?? 'Lainnya'

function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

const COLUMNS: Column<ActivityLogItem>[] = [
  {
    id: 'created_at',
    header: 'Waktu',
    sortable: true,
    className: 'whitespace-nowrap text-xs text-muted-foreground',
    cell: (row) => formatDateTime(row.createdAt),
  },
  {
    id: 'actor_label',
    header: 'Pelaku',
    sortable: true,
    className: 'font-medium whitespace-nowrap',
    cell: (row) => row.actorLabel,
  },
  {
    id: 'entity_type',
    header: 'Bagian',
    sortable: true,
    cell: (row) => <Badge variant="secondary" className="text-[11px]">{entityLabel(row.entityType)}</Badge>,
  },
  {
    id: 'summary',
    header: 'Kejadian',
    cell: (row) => <span className="text-sm">{row.summary}</span>,
  },
]

export default function ActivityLogPage() {
  const table = useDataTable<ActivityLogItem>({
    endpoint: '/api/admin/alurkerja/activity',
    facets: ['entity_type'],
    defaultSort: '-created_at',
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Log Aktivitas"
        description="Catatan siapa melakukan apa pada alur kerja, eksekusi, persetujuan, SOP, file, dan Data Set. Catatan ini tidak bisa diubah."
      />
      <DataTable
        table={table}
        columns={COLUMNS}
        rowKey={(row) => row.id}
        facets={ENTITY_FACETS}
        searchPlaceholder="Cari ringkasan aktivitas..."
        empty="Belum ada catatan aktivitas."
      />
    </div>
  )
}

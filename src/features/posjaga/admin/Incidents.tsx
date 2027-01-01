/** @jsxImportSource react */
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { dateTime } from '../app/format'
import { StatusBadge } from '../app/parts'
import type { Incident } from '../contract'
import { ListFilters, ShowTabs } from './filters'
import { IncidentDrawer } from './IncidentDrawer'

const EXTRA = ['show', 'from', 'to', 'officer'] as const

export default function Incidents() {
  const table = useDataTable<Incident>({ endpoint: '/api/admin/posjaga/incidents', defaultSort: '-occurred_at', extra: EXTRA })
  const view = useViewParam()
  const columns: Column<Incident>[] = [
    { id: 'description', header: 'Kejadian', className: 'max-w-96', cell: (row) => <button type="button" className="block max-w-full truncate text-left font-medium underline-offset-4 hover:underline" onClick={() => view.open(row.id)}>{row.description}</button> },
    { id: 'place', header: 'Lokasi', sortable: true, cell: (row) => row.place },
    { id: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
    { id: 'officer', header: 'Petugas', cell: (row) => row.officer },
    { id: 'occurred_at', header: 'Waktu', sortable: true, cell: (row) => <span className="tabular-nums">{dateTime(row.occurred_at)}</span> },
  ]
  return <div className="space-y-6">
    <PageHeader title="Kejadian" description="Catat tindakan sampai kejadian selesai." />
    <div className="flex flex-wrap gap-3"><ShowTabs label="Tampilkan" value={table.extra.show || 'open'} onChange={(show) => table.setExtra({ show: show === 'open' ? '' : show })} options={[{ value: 'open', label: 'Belum selesai' }, { value: 'closed', label: 'Selesai' }, { value: 'all', label: 'Semua' }]} />
      <ListFilters extra={table.extra} setExtra={table.setExtra} /></div>
    <DataTable table={table} columns={columns} rowKey={(row) => row.id} searchPlaceholder="Cari lokasi atau kejadian" empty="Tidak ada kejadian yang cocok."
      mobileCards={(row) => <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <button type="button" className="min-w-0 flex-1 break-words text-left text-sm font-medium underline-offset-4 hover:underline" onClick={() => view.open(row.id)}>{row.description}</button>
          <StatusBadge status={row.status} />
        </div>
        <dl className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-xs text-muted-foreground">Lokasi</dt>
          <dd className="min-w-0 break-words">{row.place}</dd>
          <dt className="text-xs text-muted-foreground">Petugas</dt>
          <dd className="min-w-0 break-words">{row.officer}</dd>
          <dt className="text-xs text-muted-foreground">Waktu</dt>
          <dd className="min-w-0 tabular-nums">{dateTime(row.occurred_at)}</dd>
        </dl>
      </div>} />
    <IncidentDrawer id={view.id} known={table.data?.items.find((item) => item.id === view.id)} onClose={view.close} />
  </div>
}

/** @jsxImportSource react */
import { useState } from 'react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { dateTime } from '../app/format'
import { ExitForm, GuestDetail } from '../app/guest-forms'
import { GUEST_TYPES, type Guest } from '../contract'
import { ListFilters, ShowTabs } from './filters'

const EXTRA = ['show', 'from', 'to', 'officer'] as const
const TYPES: Facet[] = [{ id: 'type', title: 'Jenis', options: Object.entries(GUEST_TYPES).map(([value, label]) => ({ value, label })) }]
const FACETS = ['type'] as const

export default function Guests() {
  const table = useDataTable<Guest>({ endpoint: '/api/admin/posjaga/guests', facets: FACETS, defaultSort: '-arrived_at', extra: EXTRA })
  const [open, setOpen] = useState<{ kind: 'detail' | 'exit'; id: string } | null>(null)
  const guest = table.data?.items.find((item) => item.id === open?.id) ?? null
  const columns: Column<Guest>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: (row) => <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={() => setOpen({ kind: 'detail', id: row.id })}>{row.name}</button> },
    { id: 'type', header: 'Jenis', cell: (row) => GUEST_TYPES[row.type] },
    { id: 'people', header: 'Orang', cell: (row) => <span className="tabular-nums">{row.remaining ? `${row.remaining} dari ${row.people} di dalam` : `${row.people}, sudah keluar`}</span> },
    { id: 'overnight', header: 'Menginap', cell: (row) => (row.overnight ? 'Ya' : 'Tidak') },
    { id: 'arrived_at', header: 'Datang', sortable: true, cell: (row) => <span className="tabular-nums">{dateTime(row.arrived_at)}</span> },
  ]
  return <div className="space-y-6">
    <PageHeader title="Tamu" description="Siapa yang masih di dalam, dan riwayat kunjungan." />
    <div className="flex flex-wrap gap-3"><ShowTabs label="Tampilkan" value={table.extra.show || 'inside'} onChange={(show) => table.setExtra({ show: show === 'inside' ? '' : show })} options={[{ value: 'inside', label: 'Di dalam' }, { value: 'left', label: 'Sudah keluar' }, { value: 'all', label: 'Semua' }]} />
      <ListFilters extra={table.extra} setExtra={table.setExtra} /></div>
    <DataTable table={table} columns={columns} rowKey={(row) => row.id} facets={TYPES} searchPlaceholder="Cari nama tamu" empty="Tidak ada tamu yang cocok."
      mobileCards={(row, { actions }) => <div className="space-y-3 p-4">
        <div className="space-y-1.5">
          <button type="button" className="block text-left text-sm font-medium break-words underline-offset-4 hover:underline" onClick={() => setOpen({ kind: 'detail', id: row.id })}>{row.name}</button>
          <Badge variant={row.remaining > 0 ? 'info' : 'secondary'} className="tabular-nums">
            {row.remaining > 0 ? `${row.remaining} dari ${row.people} di dalam` : `${row.people}, sudah keluar`}
          </Badge>
        </div>
        <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-xs text-muted-foreground">Jenis</dt>
          <dd className="min-w-0 break-words">{GUEST_TYPES[row.type]}</dd>
          <dt className="text-xs text-muted-foreground">Menginap</dt>
          <dd className="min-w-0">{row.overnight ? 'Ya' : 'Tidak'}</dd>
          <dt className="text-xs text-muted-foreground">Datang</dt>
          <dd className="min-w-0 tabular-nums">{dateTime(row.arrived_at)}</dd>
        </dl>
        {actions && <div className="pt-0.5">{actions}</div>}
      </div>}
      actions={(row) => row.remaining > 0 && <Button size="sm" variant="outline" onClick={() => setOpen({ kind: 'exit', id: row.id })}>Catat keluar</Button>} />
    <GuestDetail guest={open?.kind === 'detail' ? guest : null} onClose={() => setOpen(null)} onExit={(item) => setOpen({ kind: 'exit', id: item.id })} setOvernight={(item, overnight) => request(`/api/admin/posjaga/guests/${item.id}/overnight`, 'POST', { overnight })} />
    {open?.kind === 'exit' && guest && <ExitForm guest={guest} save={(exit) => request(`/api/admin/posjaga/guests/${guest.id}/exit`, 'POST', exit)} onClose={() => setOpen(null)} />}
  </div>
}

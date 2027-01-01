/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import type { HouseRow } from '../contract'
import { HouseForm } from './HouseForm'
import { HouseImport } from './HouseImport'
import { useMe } from './me'

const FACETS = ['status', 'rt', 'arsip']
const columns: Column<HouseRow>[] = [
  { id: 'number', header: 'Nomor', sortable: true, cell: house => <Link className="font-medium hover:text-primary hover:underline" to={`/app/rumah/${house.id}`}>{house.number}</Link> },
  { id: 'head_name', header: 'Kepala rumah', sortable: true, className: 'max-w-60', cell: house => <span className="block break-words sm:truncate">{house.headName}</span> },
  { id: 'rt', header: 'RT', cell: house => house.rt || '–' },
  { id: 'phone', header: 'WhatsApp', cell: house => house.phone ? `+${house.phone}` : <span className="text-muted-foreground">Belum diisi</span> },
  { id: 'status', header: 'Status', cell: house => <Badge variant={house.archivedAt || house.status === 'kosong' ? 'secondary' : 'default'}>{house.archivedAt ? 'Diarsipkan' : house.status === 'kosong' ? 'Kosong' : 'Dihuni'}</Badge> },
]

export default function Houses() {
  const table = useDataTable<HouseRow>({ endpoint: '/api/bukuwarga/houses', facets: FACETS, defaultSort: 'number' })
  const rts = (table.data as { rts?: string[] } | undefined)?.rts
  const facets = useMemo<Facet[]>(() => [
    { id: 'status', title: 'Status', options: [{ value: 'dihuni', label: 'Dihuni' }, { value: 'kosong', label: 'Kosong' }] },
    ...(rts?.length ? [{ id: 'rt', title: 'RT', options: rts.map(rt => ({ value: rt.toLowerCase(), label: rt })) }] : []),
    { id: 'arsip', title: 'Arsip', options: [{ value: 'ya', label: 'Diarsipkan' }] },
  ], [rts])
  const { can, today } = useMe()
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  return <div className="space-y-6">
    <PageHeader title="Rumah" description="Iuran, pembayaran, dan surat mengikuti data rumah ini."
      actions={can('houses') && <><HouseImport /><Button onClick={() => setAdding(true)}><Plus />Tambah rumah</Button></>} />
    <DataTable mobileCards table={table} columns={columns} facets={facets} rowKey={house => house.id} searchPlaceholder="Cari nomor, nama, atau telepon…" empty="Belum ada rumah. Tambah satu, atau tempel daftar dari Excel." />
    {adding && <HouseForm today={today} onClose={() => setAdding(false)} onSaved={house => void navigate(`/app/rumah/${house.id}`)} />}
  </div>
}

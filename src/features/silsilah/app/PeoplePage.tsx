/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { UserRoundPlus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import type { PersonListRow } from '../contract'
import { useAccess, useLive } from './api'
import { dateText } from './dateText'
import { OfflineNotice } from './OfflineNotice'
import { useOnline } from './offline'
import { PersonEditor } from './edit/PersonEditor'

const GENDERS = { female: 'Perempuan', male: 'Laki-laki', unspecified: 'Tidak disebut' } as const

const FACETS: Facet[] = [
  { id: 'status', title: 'Status', options: [{ value: 'living', label: 'Hidup' }, { value: 'deceased', label: 'Wafat' }] },
  { id: 'gender', title: 'Jenis kelamin', options: Object.entries(GENDERS).map(([value, label]) => ({ value, label })) },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

const columns: Column<PersonListRow>[] = [
  { id: 'name', header: 'Nama', sortable: true, className: 'max-w-80', cell: (row) => <Link className="block font-medium hover:text-primary hover:underline sm:truncate" to={`/app/orang/${row.id}`}>{row.name}</Link> },
  { id: 'gender', header: 'Jenis kelamin', cell: (row) => <span className="text-muted-foreground">{GENDERS[row.gender]}</span> },
  { id: 'birth_date', header: 'Lahir', sortable: true, cell: (row) => <span className="text-muted-foreground">{row.birth_date ? dateText(row.birth_date, row.birth_date_precision) : '—'}</span> },
  { id: 'status', header: 'Status', cell: (row) => <Badge variant={row.deceased ? 'secondary' : 'default'}>{row.deceased ? 'Wafat' : 'Hidup'}</Badge> },
  { id: 'city', header: 'Kota', cell: (row) => <span className="text-muted-foreground">{row.city || '—'}</span> },
]

export default function PeoplePage() {
  const table = useDataTable<PersonListRow>({ endpoint: '/api/silsilah/people', facets: FACET_IDS, defaultSort: 'name' })
  useLive()
  const online = useOnline()
  const canEdit = (useAccess().data?.me.canEdit ?? false) && online
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  return <div className="space-y-6">
    <OfflineNotice />
    <PageHeader title="Orang" description="Semua orang di silsilah. Pilih satu untuk melihat profilnya."
      actions={canEdit ? <Button onClick={() => setAdding(true)}><UserRoundPlus />Tambah orang</Button> : undefined} />
    <PersonEditor onOpenChange={setAdding} onSaved={(id) => navigate(`/app/orang/${id}`)} open={adding} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(row) => row.id} searchPlaceholder="Cari nama…" empty="Belum ada orang di silsilah ini." mobileCards />
  </div>
}

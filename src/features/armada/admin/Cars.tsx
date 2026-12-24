/** @jsxImportSource react */
import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { fuelLabel, type Car } from '@/features/armada/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CarSheet } from './CarSheet'

const FACETS: Facet[] = [{ id: 'available', title: 'Ketersediaan', options: [{ value: 'yes', label: 'Tersedia' }, { value: 'no', label: 'Tidak tersedia' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)

export default function Cars() {
  const table = useDataTable<Car>({ endpoint: '/api/admin/armada/cars', facets: FACET_IDS, defaultSort: 'name' })
  const [editing, setEditing] = useState<Car | 'new' | null>(null)
  const [removing, setRemoving] = useState<Car | null>(null)

  const columns: Column<Car>[] = [
    { id: 'name', header: 'Mobil', sortable: true, cell: (car) => <div className="min-w-32 leading-tight">
      <button type="button" className="text-left font-medium hover:text-primary hover:underline" onClick={() => setEditing(car)}>{car.name}</button>
      <p className="text-sm text-muted-foreground">{car.plate}</p>
    </div> },
    { id: 'available', header: 'Ketersediaan', sortable: true, cell: (car) => <Badge variant={car.available ? 'outline' : 'destructive'}>{car.available ? 'Tersedia' : 'Tidak tersedia'}</Badge> },
    { id: 'seats', header: 'Kursi', sortable: true, cell: (car) => car.seats },
    { id: 'details', header: 'Rincian', cell: (car) => <span className="text-muted-foreground">{[fuelLabel(car.fuel), ...car.features].filter(Boolean).join(', ') || '—'}</span> },
  ]

  return <div className="space-y-6">
    <PageHeader title="Mobil" description="Mobil kantor yang bisa dipesan pegawai." actions={<Button onClick={() => setEditing('new')}><Plus />Tambah mobil</Button>} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(car) => car.id} searchPlaceholder="Cari nama atau nomor polisi…" empty="Belum ada mobil. Tambahkan mobil pertama."
      actions={(car) => <RowActions label={`Aksi untuk ${car.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(car) }]}
        danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(car) }]} />} />
    {editing && <CarSheet car={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus ${removing?.name ?? ''}?`} description="Hanya mobil yang belum pernah dipesan yang bisa dihapus."
      onConfirm={async () => { if (removing) { await request(`/api/admin/armada/cars/${removing.id}`, 'DELETE'); toast.success('Mobil dihapus.') } }} />
  </div>
}

/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Eye, Pencil, Plus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { formatDate } from '@/features/ledger/app/ui'
import type { AdjustmentSummary } from '../contract'
import { AdjustmentDrawer, KindBadge } from './AdjustmentDrawer'

const FACETS: Facet[] = [{ id: 'kind', title: 'Jenis', options: [{ value: 'quantity', label: 'Jumlah' }, { value: 'value', label: 'Nilai' }] }]
const FACET_IDS = FACETS.map((facet) => facet.id)

/** /app/stock-adjustments: stock adjustments with search and kind filter; a row opens its drawer (`?view=`). */
export default function AdjustmentList() {
  const table = useDataTable<AdjustmentSummary>({ endpoint: '/api/inventory/adjustments', facets: FACET_IDS, defaultSort: '-date' })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const items = table.data?.items ?? []
  const at = items.findIndex((adjustment) => adjustment.id === viewId)

  const columns: Column<AdjustmentSummary>[] = [
    { id: 'number', header: 'Nomor', sortable: true, cell: (adjustment) =>
      <button type="button" className="font-medium whitespace-nowrap hover:text-primary hover:underline" onClick={() => view.open(adjustment.id)}>{adjustment.number}</button> },
    { id: 'date', header: 'Tanggal', sortable: true, cell: (adjustment) => <span className="whitespace-nowrap">{formatDate(adjustment.date)}</span> },
    { id: 'kind', header: 'Jenis', cell: (adjustment) => <KindBadge kind={adjustment.kind} /> },
    { id: 'reason', header: 'Alasan', className: 'max-w-64', cell: (adjustment) => adjustment.reason ? <span className="block truncate">{adjustment.reason}</span> : <span className="text-muted-foreground">—</span> },
    { id: 'lines', header: 'Barang', className: 'text-right', cell: (adjustment) => <span className="tabular-nums">{adjustment.lines}</span> },
  ]

  const tsv = () => [['Nomor', 'Tanggal', 'Jenis', 'Alasan', 'Jumlah barang'],
    ...items.map((adjustment) => [adjustment.number, adjustment.date, adjustment.kind === 'quantity' ? 'Jumlah' : 'Nilai', adjustment.reason, adjustment.lines])]

  return <div className="space-y-6">
    <PageHeader title="Penyesuaian stok" description="Hasil hitung stok, barang rusak atau hilang, dan koreksi nilai persediaan."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button asChild><Link to="/app/stock-adjustments/new"><Plus />Penyesuaian baru</Link></Button>
      </>} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(adjustment) => adjustment.id} searchPlaceholder="Cari nomor, alasan, catatan…"
      empty="Belum ada penyesuaian stok. Buat satu setelah menghitung stok."
      actions={(adjustment) => <RowActions label={`Aksi untuk ${adjustment.number}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(adjustment.id) },
        { label: 'Ubah', icon: Pencil, to: `/app/stock-adjustments/${adjustment.id}/edit` },
      ]} />} />
    <AdjustmentDrawer id={viewId} onClose={view.close}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
  </div>
}

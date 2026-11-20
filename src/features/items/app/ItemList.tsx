/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Ban, CheckCircle2, ClipboardPaste, Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { CopyTsv } from '@/ui/CopyTsv'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { useMoney } from '@/features/ledger/app/ui'
import { formatQuantity } from '@/features/ledger/document-format'
import { ITEM_KINDS, type Item, type ItemSummary } from '../contract'
import { ItemDrawer } from './ItemDrawer'
import { ItemImport } from './ItemImport'
import { ItemSheet, type ItemTarget } from './ItemSheet'
import { useItemActions } from './item-actions'

const FACETS: Facet[] = [
  { id: 'kind', title: 'Jenis', options: [{ value: 'service', label: ITEM_KINDS.service.label }, { value: 'non_inventory', label: ITEM_KINDS.non_inventory.label }, { value: 'inventory', label: ITEM_KINDS.inventory.label }] },
  { id: 'stock', title: 'Stok', options: [{ value: 'low', label: 'Stok menipis' }] },
  { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map((facet) => facet.id)

/** /app/items: items with search, kind and status filters; a row opens its drawer (`?view=`), `?new=1` opens the form. */
export default function ItemList() {
  const { format } = useMoney()
  const table = useDataTable<ItemSummary>({ endpoint: '/api/items', facets: FACET_IDS, defaultSort: 'name' })
  const view = useViewParam()
  const viewId = view.id && /^\d+$/.test(view.id) ? Number(view.id) : null
  const [target, setTarget] = useState<ItemTarget | null>(null)
  const [importing, setImporting] = useState(false)
  const actions = useItemActions((item) => { if (viewId === item.id) view.close() })
  const items = table.data?.items ?? []
  const at = items.findIndex((item) => item.id === viewId)

  // `?new=1` (the palette's "Barang baru") opens an empty form once.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (!params.has('new')) return
    setTarget({})
    setParams((current) => { const copy = new URLSearchParams(current); copy.delete('new'); return copy }, { replace: true })
  }, [params, setParams])

  const edit = async (id: number) => setTarget({ item: await request<Item>(`/api/items/${id}`) })

  const columns: Column<ItemSummary>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: (item) => <div className="min-w-0">
      <button type="button" className="flex items-center gap-1.5 text-left font-medium hover:text-primary hover:underline" onClick={() => view.open(item.id)}>
        {item.name}{!item.active && <Badge variant="outline">Nonaktif</Badge>}
      </button>
      <p className="truncate text-xs text-muted-foreground">{[item.code, item.category_name].filter(Boolean).join(' · ') || ITEM_KINDS[item.kind].label}</p>
    </div> },
    { id: 'kind', header: 'Jenis', className: 'hidden md:table-cell', cell: (item) => ITEM_KINDS[item.kind].label },
    { id: 'unit', header: 'Satuan', className: 'hidden lg:table-cell', cell: (item) => item.unit_name ?? <span className="text-muted-foreground">—</span> },
    { id: 'on_hand', header: 'Stok', sortable: true, className: 'text-right', cell: (item) => item.on_hand === null ? <span className="text-muted-foreground">—</span>
      : <span className={item.low_stock ? 'tabular-nums text-destructive' : 'tabular-nums'}>{formatQuantity(item.on_hand)}{item.unit_name ? ` ${item.unit_name}` : ''}</span> },
    { id: 'stock_value', header: 'Nilai stok', sortable: true, className: 'hidden text-right lg:table-cell', cell: (item) => item.stock_value === null ? <span className="text-muted-foreground">—</span> : <span className="tabular-nums">{format(item.stock_value)}</span> },
    { id: 'sell_price', header: 'Harga jual', sortable: true, className: 'text-right', cell: (item) => item.sellable ? <span className="tabular-nums">{format(item.sell_price)}</span> : <span className="text-muted-foreground">—</span> },
    { id: 'cost_price', header: 'Harga beli', sortable: true, className: 'hidden text-right sm:table-cell', cell: (item) => item.purchasable ? <span className="tabular-nums">{format(item.cost_price)}</span> : <span className="text-muted-foreground">—</span> },
  ]

  const tsv = () => [['Kode', 'Nama', 'Jenis', 'Kategori', 'Satuan', 'Harga jual', 'Harga beli', 'Status'],
    ...items.map((item) => [item.code ?? '', item.name, ITEM_KINDS[item.kind].label, item.category_name ?? '', item.unit_name ?? '', item.sellable ? item.sell_price : '', item.purchasable ? item.cost_price : '', item.active ? 'Aktif' : 'Nonaktif'])]

  return <div className="space-y-6">
    <PageHeader title="Barang & jasa" description="Yang Anda jual dan beli, dengan harga, akun, dan pajaknya."
      actions={<>
        <CopyTsv rows={tsv} />
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}><ClipboardPaste />Impor</Button>
        <Button onClick={() => setTarget({})}><Plus />Barang baru</Button>
      </>} />
    <DataTable table={table} columns={columns} facets={FACETS} rowKey={(item) => item.id} searchPlaceholder="Cari nama, kode, kategori…"
      empty="Belum ada barang atau jasa. Tambahkan satu, atau tempel daftar dari spreadsheet."
      actions={(item) => <RowActions label={`Aksi untuk ${item.name}`} actions={[
        { label: 'Lihat', icon: Eye, onSelect: () => view.open(item.id) },
        { label: 'Ubah', icon: Pencil, onSelect: () => void edit(item.id) },
        { label: item.active ? 'Nonaktifkan' : 'Aktifkan', icon: item.active ? Ban : CheckCircle2, onSelect: () => void actions.toggle(item) },
      ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => actions.remove(item) }]} />} />
    <ItemDrawer id={viewId} onClose={view.close} onEdit={(item) => setTarget({ item })} onToggle={(item) => void actions.toggle(item)} onDelete={actions.remove}
      onPrevious={at > 0 ? () => view.open(items[at - 1]!.id) : undefined}
      onNext={at >= 0 && at < items.length - 1 ? () => view.open(items[at + 1]!.id) : undefined} />
    <ItemSheet target={target} onClose={() => setTarget(null)} />
    <ItemImport open={importing} onOpenChange={setImporting} />
    {actions.dialogs}
  </div>
}

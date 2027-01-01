/** @jsxImportSource react */
import { allowed } from '../access-client'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArchiveRestore, Copy, ExternalLink, ImageOff, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { VISIBILITY_LABELS, type Product, type ProductSummary } from '@/features/shopkit/contract'
import { formatNumber, priceRange } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'
import { ExportMenu, type ExportFile } from './ExportMenu'

/** Export in the import shapes, so a file can be edited and imported back. */
const PRODUCT_EXPORTS: ExportFile[] = [
  { kind: 'products', label: 'Produk Baru' }, { kind: 'prices', label: 'Update Harga' },
  { kind: 'stocks', label: 'Update Stok' }, { kind: 'weights', label: 'Update Berat' },
]

const FACETS = ['visibility'] as const
const EXTRA = ['archived'] as const
const TABS = [{ value: '', label: 'Semua' }, { value: 'public', label: 'Aktif' }, { value: 'hidden', label: 'Tersembunyi' }, { value: 'link', label: 'Hanya lewat link' },
  { value: 'archived', label: 'Arsip' }]

const columns: Column<ProductSummary>[] = [
  {
    id: 'name', header: 'Produk', sortable: true, className: 'max-w-96', cell: (product) => <div className="flex items-start gap-3 sm:items-center">
      {product.image
        ? <img src={`/media/${product.image}`} alt="" className="size-10 shrink-0 rounded-md border object-cover" loading="lazy" />
        : <span className="grid size-10 shrink-0 place-items-center rounded-md border bg-muted text-muted-foreground"><ImageOff className="size-4" /></span>}
      <div className="min-w-0">
        <Link className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/product/edit/${product.code}`}>{product.name}</Link>
        <p className="break-words text-xs text-muted-foreground sm:truncate">{product.code}{product.category ? ` · ${product.category}` : ''}</p>
      </div>
    </div>,
  },
  { id: 'price_min', header: 'Harga', sortable: true, cell: (product) => <span className="tabular-nums sm:whitespace-nowrap">{priceRange(product.price_min, product.price_max)}</span> },
  {
    id: 'stock_total', header: 'Stok', sortable: true, cell: (product) => product.track_stock
      ? <span className={cn('tabular-nums', product.stock_total <= 0 && 'font-medium text-destructive')}>{formatNumber(product.stock_total)}</span>
      : <span className="text-muted-foreground">Tidak dilacak</span>,
  },
  { id: 'visibility', header: 'Status', cell: (product) => <Badge variant={product.visibility === 'public' ? 'default' : 'secondary'}>{VISIBILITY_LABELS[product.visibility]}</Badge> },
]

/** Produk > Daftar Produk (`/admin/product/list`). */
export default function ProductList() {
  const table = useDataTable<ProductSummary>({ endpoint: '/api/admin/shopkit/products', facets: FACETS, defaultSort: '-created_at', extra: EXTRA })
  const [, setParams] = useSearchParams()
  const archive = table.extra.archived === '1'
  const [removing, setRemoving] = useState<ProductSummary | null>(null)
  const navigate = useNavigate()
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  const tab = archive ? 'archived' : table.state.filters.visibility?.length === 1 ? table.state.filters.visibility[0] : ''

  async function duplicate(product: ProductSummary) {
    try {
      const copy = await request<Product>(`/api/admin/shopkit/products/${product.code}/duplicate`, 'POST')
      toast.success('Produk diduplikat. Salinannya tersembunyi sampai Anda mengaktifkannya.')
      await navigate(`/admin/product/edit/${copy.code}`)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menduplikat produk.') }
  }

  async function restore(product: ProductSummary) {
    try {
      await request(`/api/admin/shopkit/products/${product.code}/restore`, 'POST')
      toast.success('Produk dipulihkan. Statusnya Tersembunyi sampai Anda mengaktifkannya.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memulihkan produk.') }
  }

  return <div className="space-y-6">
    <PageHeader title="Produk" description={variationsOn ? 'Semua produk toko. Harga, stok, dan berat bisa berbeda per variasi.' : 'Semua produk toko.'}
      actions={<><ExportMenu files={PRODUCT_EXPORTS} />{allowed('product.create') && <Button asChild><Link to="/admin/product/new"><Plus />Tambah Produk</Link></Button>}</>} />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />

    <div role="tablist" aria-label="Status produk" className="flex flex-wrap gap-2">
      {TABS.map((item) => <Button key={item.value} role="tab" aria-selected={tab === item.value} size="sm" variant={tab === item.value ? 'secondary' : 'ghost'}
        onClick={() => setParams(item.value === 'archived' ? { archived: '1' } : item.value ? { visibility: item.value } : {})}>{item.label}</Button>)}
    </div>

    <DataTable table={table} columns={columns} rowKey={(product) => product.id} mobileCards searchPlaceholder="Cari nama produk…"
      empty={archive ? 'Arsip kosong. Produk yang sudah pernah dipesan masuk ke sini saat dihapus.' : 'Belum ada produk. Mulai dengan Tambah Produk.'}
      actions={(product) => archive ? <RowActions label={`Aksi untuk ${product.name}`} actions={[
          { label: 'Pulihkan', icon: ArchiveRestore, hidden: !allowed('product.edit'), onSelect: () => void restore(product) },
          { label: 'Lihat', icon: Pencil, to: `/admin/product/edit/${product.code}` },
        ]} /> : <RowActions label={`Aksi untuk ${product.name}`}
        actions={[
          { label: allowed('product.edit') ? 'Edit' : 'Lihat', icon: Pencil, to: `/admin/product/edit/${product.code}` },
          { label: 'Duplikat', icon: Copy, hidden: !allowed('product.create'), onSelect: () => void duplicate(product) },
          { label: 'Lihat di toko', icon: ExternalLink, to: `/produk/${product.slug}`, external: true, hidden: product.visibility === 'hidden' },
        ]}
        danger={[{ label: 'Hapus', icon: Trash2, hidden: !allowed('product.delete'), onSelect: () => setRemoving(product) }]} />} />

    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.name ?? ''}”?`}
      description="Produk dan gambarnya dihapus permanen; riwayat stoknya tetap tersimpan. Produk yang sudah pernah dipesan diarsipkan, bukan dihapus: order lama tetap bisa membukanya, dan Anda bisa memulihkannya dari tab Arsip."
      onConfirm={async () => {
        if (!removing) return
        const result = await request<{ archived: boolean }>(`/api/admin/shopkit/products/${removing.code}`, 'DELETE')
        toast.success(result.archived ? 'Produk sudah pernah dipesan, jadi diarsipkan. Lihat di tab Arsip.' : 'Produk dihapus.')
      }} />
  </div>
}

/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { CatalogSummary } from '@/features/shopkit/catalog'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/catalogs'

/** Produk > Katalog (`/admin/product/catalog/list`). */
export default function CatalogList() {
  const { data, error } = useQuery<CatalogSummary[]>({ queryKey: [API] })
  const [removing, setRemoving] = useState<CatalogSummary | null>(null)
  return <div className="space-y-6">
    <PageHeader title="Katalog" description="Kumpulan produk untuk halaman toko dan diskon: dipilih manual, atau otomatis berdasarkan kondisi."
      actions={<Button asChild><Link to="/admin/product/catalog/new"><Plus />Tambah Katalog</Link></Button>} />
    <SectionNav links={PRODUCT_LINKS} label="Menu produk" />
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && <Card className="py-0"><CardContent className="px-0">
      {data.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Belum ada katalog.</p>}
      <ul className="divide-y">{data.map((catalog) => <li key={catalog.id} className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <Link to={`/admin/product/catalog/edit/${catalog.id}`} className="block truncate font-medium hover:text-primary hover:underline">{catalog.name}</Link>
          <p className="text-xs text-muted-foreground">{catalog.products} produk · /katalog/{catalog.slug}</p>
        </div>
        <Badge variant="secondary">{catalog.kind === 'manual' ? 'Manual' : 'Berdasarkan kondisi'}</Badge>
        <RowActions label={`Aksi untuk ${catalog.name}`} actions={[{ label: 'Edit', icon: Pencil, to: `/admin/product/catalog/edit/${catalog.id}` }]}
          danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(catalog) }]} />
      </li>)}</ul>
    </CardContent></Card>}
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus katalog “${removing?.name ?? ''}”?`} description="Produknya tidak ikut terhapus."
      onConfirm={async () => { if (removing) { await request(`${API}/${removing.id}`, 'DELETE'); toast.success('Katalog dihapus.') } }} />
  </div>
}

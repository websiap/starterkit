/** @jsxImportSource react */
// Produk > Bundle (`/admin/product/bundle/list`).
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { BUNDLE_PRICE_LABELS, type BundleSummary } from '@/features/shopkit/bundle'
import { rupiah } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { PRODUCT_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/bundles'
const price = (b: BundleSummary) => b.priceType === 'total' ? BUNDLE_PRICE_LABELS.total : b.priceType === 'flat' ? `Flat ${rupiah(b.priceValue)}`
  : b.priceType === 'cut' ? `Potongan ${rupiah(b.priceValue)}` : `Potongan ${b.priceValue}%`

export default function BundleList() {
  const { data, error } = useQuery<BundleSummary[]>({ queryKey: [API] })
  const client = useQueryClient()
  const [deleting, setDeleting] = useState<BundleSummary | null>(null)
  return <div className="space-y-6">
    <PageHeader title="Produk" description="Paket berisi beberapa produk yang dipilih pembeli, dengan satu harga."
      actions={<Button asChild><Link to="/admin/product/bundle/new"><Plus />Tambah Bundle</Link></Button>} />
    <SectionNav links={PRODUCT_LINKS} label="Produk" />
    {error ? <EmptyState title="Gagal memuat bundle" description={error.message} />
      : !data ? <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.length === 0 ? <EmptyState title="Belum ada bundle" description="Gabungkan beberapa produk menjadi satu paket." />
      : <ul className="divide-y rounded-lg border">{data.map((b) => <li key={b.code} className="flex items-center gap-3 p-3">
        <div className="size-12 shrink-0 overflow-hidden rounded-md border bg-muted">{b.image && <img src={`/media/${b.image}`} alt="" className="size-full object-cover" />}</div>
        <div className="min-w-0 flex-1">
          <Link className="block truncate font-medium hover:text-primary hover:underline" to={`/admin/product/bundle/edit/${b.code}`}>{b.name}</Link>
          <p className="text-xs text-muted-foreground">{b.groups} grup · {price(b)}</p>
        </div>
        {b.visibility === 'hidden' ? <Badge variant="outline">Disembunyikan</Badge>
          : <Button asChild variant="ghost" size="icon" aria-label={`Lihat ${b.name} di toko`}><a href={`/paket/${b.slug}`} target="_blank" rel="noreferrer"><ExternalLink /></a></Button>}
        <Button type="button" variant="ghost" size="icon" aria-label={`Hapus ${b.name}`} onClick={() => setDeleting(b)}><Trash2 /></Button>
      </li>)}</ul>}
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.name ?? 'bundle'}?`}
      description="Produk di dalamnya tetap ada, dan order lama tidak berubah." confirmLabel="Hapus" destructive onConfirm={async () => {
        await request(`${API}/${deleting!.code}`, 'DELETE')
        toast.success('Bundle dihapus.')
        await client.invalidateQueries({ queryKey: [API] })
      }} />
  </div>
}

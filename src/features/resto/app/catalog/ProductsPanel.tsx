/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { Category, Modifier, Product } from '../../contract'
import { ProductFormDialog } from './ProductFormDialog'

type Dialog = { kind: 'create' } | { kind: 'edit'; product: Product }

/** Shared products of the company. Prices live in each outlet's menu, not here. */
export default function ProductsPanel({ base }: { base: string }) {
  const products = useQuery<{ products: Product[] }>({ queryKey: [`${base}/products`] })
  const categories = useQuery<{ categories: Category[] }>({ queryKey: [`${base}/categories`] })
  const modifiers = useQuery<{ modifiers: Modifier[] }>({ queryKey: [`${base}/modifiers`] })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const error = products.error ?? categories.error ?? modifiers.error
  const ready = products.data && categories.data && modifiers.data
  const categoryName = (id: number | null) => categories.data?.categories.find((c) => c.id === id)?.name ?? '—'
  async function setActive(product: Product, active: boolean) {
    try { await request(`${base}/products/${product.id}`, 'PUT', { active }); toast.success(active ? `${product.name} diaktifkan kembali.` : `${product.name} diarsipkan.`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Gagal menyimpan perubahan.') }
  }

  return <section className="space-y-3" aria-labelledby="products-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h2 id="products-title" className="text-lg font-semibold">Produk</h2><p className="text-sm text-muted-foreground">Nama, harga, dapur, dan pilihan tambahan diatur dalam satu form. Menu per outlet tetap tersedia untuk perubahan banyak produk sekaligus.</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })} disabled={!ready}><Plus />Tambah produk</Button>
    </div>
    {!ready && !error && <Skeleton className="h-24 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <Table>
      <TableHeader><TableRow><TableHead>Produk</TableHead><TableHead>Kategori</TableHead><TableHead>Pilihan tambahan</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!products.data.products.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Belum ada produk.</TableCell></TableRow>}
        {products.data.products.map((p) => <TableRow key={p.id}>
          <TableCell><div className="font-medium">{p.name}</div>{p.description && <div className="text-xs text-muted-foreground">{p.description}</div>}</TableCell>
          <TableCell className="text-muted-foreground">{categoryName(p.categoryId)}</TableCell>
          <TableCell>{p.modifiers.length ? `${p.modifiers.length} pilihan` : '—'}</TableCell>
          <TableCell><Badge variant={p.active ? 'outline' : 'secondary'}>{p.active ? 'Aktif' : 'Diarsipkan'}</Badge></TableCell>
          <TableCell className="text-right"><span className="inline-flex gap-1">
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah produk ${p.name}`} onClick={() => setDialog({ kind: 'edit', product: p })}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`${p.active ? 'Arsipkan' : 'Aktifkan kembali'} produk ${p.name}`} onClick={() => void setActive(p, !p.active)}>{p.active ? <Archive /> : <ArchiveRestore />}</Button>
          </span></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}

    {ready && dialog && <ProductFormDialog base={base} productId={dialog.kind === 'edit' ? dialog.product.id : null} categories={categories.data.categories} modifiers={modifiers.data.modifiers} onClose={() => setDialog(null)} />}
  </section>
}

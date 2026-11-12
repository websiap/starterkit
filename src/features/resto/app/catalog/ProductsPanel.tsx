/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, Pencil, Plus, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { Category, Modifier, Product } from '../../contract'

const NONE = 'none'
type Dialog = { kind: 'create' } | { kind: 'edit'; product: Product } | { kind: 'modifiers'; product: Product }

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
  const fields = (data: FormData) => ({ name: data.get('name'), description: data.get('description'), categoryId: data.get('categoryId') === NONE ? null : Number(data.get('categoryId')) })

  return <section className="space-y-3" aria-labelledby="products-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h2 id="products-title" className="text-lg font-semibold">Produk</h2><p className="text-sm text-muted-foreground">Definisi produk bersama. Harga, stasiun dapur, dan penerbitan diatur per outlet di menu outlet.</p></div>
      <Button onClick={() => setDialog({ kind: 'create' })} disabled={!ready}><Plus />Tambah produk</Button>
    </div>
    {!ready && !error && <Skeleton className="h-24 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {ready && <Table>
      <TableHeader><TableRow><TableHead>Produk</TableHead><TableHead>Kategori</TableHead><TableHead>Modifier</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
      <TableBody>
        {!products.data.products.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Belum ada produk.</TableCell></TableRow>}
        {products.data.products.map((p) => <TableRow key={p.id}>
          <TableCell><div className="font-medium">{p.name}</div>{p.description && <div className="text-xs text-muted-foreground">{p.description}</div>}</TableCell>
          <TableCell className="text-muted-foreground">{categoryName(p.categoryId)}</TableCell>
          <TableCell>{p.modifiers.length ? `${p.modifiers.length} modifier` : '—'}</TableCell>
          <TableCell><Badge variant={p.active ? 'outline' : 'secondary'}>{p.active ? 'Aktif' : 'Diarsipkan'}</Badge></TableCell>
          <TableCell className="text-right"><span className="inline-flex gap-1">
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Ubah produk ${p.name}`} onClick={() => setDialog({ kind: 'edit', product: p })}><Pencil /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`Atur modifier ${p.name}`} onClick={() => setDialog({ kind: 'modifiers', product: p })}><SlidersHorizontal /></Button>
            <Button variant="ghost" size="icon" className="size-10" aria-label={`${p.active ? 'Arsipkan' : 'Aktifkan kembali'} produk ${p.name}`} onClick={() => void setActive(p, !p.active)}>{p.active ? <Archive /> : <ArchiveRestore />}</Button>
          </span></TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}

    {ready && (dialog?.kind === 'create' || dialog?.kind === 'edit') && <FormDialog title={dialog.kind === 'create' ? 'Tambah produk' : `Ubah produk ${dialog.product.name}`} description="Nama unik di perusahaan ini." submit={dialog.kind === 'create' ? 'Tambah' : 'Simpan'} busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        if (dialog.kind === 'create') await request(`${base}/products`, 'POST', fields(data))
        else await request(`${base}/products/${dialog.product.id}`, 'PUT', fields(data))
        toast.success(`${data.get('name')} disimpan.`); setDialog(null)
      }}>
      {(() => { const p = dialog.kind === 'edit' ? dialog.product : null; return <>
        <div className="space-y-2"><Label htmlFor="product-name">Nama</Label><Input id="product-name" name="name" required maxLength={100} defaultValue={p?.name} autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="product-description">Deskripsi (opsional)</Label><Input id="product-description" name="description" maxLength={300} defaultValue={p?.description} autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="product-category">Kategori</Label>
          <Select name="categoryId" defaultValue={p?.categoryId ? String(p.categoryId) : NONE}>
            <SelectTrigger id="product-category" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={NONE}>Tanpa kategori</SelectItem>{categories.data.categories.filter((c) => c.active || c.id === p?.categoryId).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}{c.active ? '' : ' (diarsipkan)'}</SelectItem>)}</SelectContent>
          </Select>
        </div></> })()}
    </FormDialog>}

    {ready && dialog?.kind === 'modifiers' && <FormDialog title={`Modifier ${dialog.product.name}`} description="Wajib: setiap pesanan produk ini harus memuat modifier itu. Bawaan: terpilih otomatis saat memesan." submit="Simpan" busyLabel="Menyimpan…" onClose={() => setDialog(null)}
      onSubmit={async (data) => {
        const chosen = modifiers.data.modifiers.filter((m) => data.has(`use-${m.id}`)).map((m) => ({ modifierId: m.id, required: data.has(`req-${m.id}`), isDefault: data.has(`def-${m.id}`) }))
        await request(`${base}/products/${dialog.product.id}/modifiers`, 'PUT', { modifiers: chosen })
        toast.success('Modifier produk disimpan.'); setDialog(null)
      }}>
      {!modifiers.data.modifiers.length ? <p className="text-sm text-muted-foreground">Belum ada modifier. Tambahkan dulu di bagian Modifier.</p> :
        <ul className="grid gap-3">{modifiers.data.modifiers.filter((m) => m.active || dialog.product.modifiers.some((x) => x.modifierId === m.id)).map((m) => {
          const current = dialog.product.modifiers.find((x) => x.modifierId === m.id)
          return <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex min-w-32 items-center gap-2"><Checkbox id={`use-${m.id}`} name={`use-${m.id}`} defaultChecked={!!current} /><Label htmlFor={`use-${m.id}`}>{m.name}{m.active ? '' : ' (diarsipkan)'}</Label></span>
            <span className="flex items-center gap-2"><Checkbox id={`req-${m.id}`} name={`req-${m.id}`} defaultChecked={current?.required} /><Label htmlFor={`req-${m.id}`} className="text-muted-foreground">Wajib</Label></span>
            <span className="flex items-center gap-2"><Checkbox id={`def-${m.id}`} name={`def-${m.id}`} defaultChecked={current?.isDefault} /><Label htmlFor={`def-${m.id}`} className="text-muted-foreground">Bawaan</Label></span>
          </li>
        })}</ul>}
    </FormDialog>}
  </section>
}

/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Boxes, Plus } from 'lucide-react'
import { Link, Navigate, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AI_STATE_LABELS, DEFAULT_COLOR, LIMITS, aiState, slugify, type AdminProduct, type Product, type ProductSummary } from '@/features/feedback/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request, type Workspace } from '@/ui/shared'
import { ColorPicker } from '../admin/ColorPicker'
import { summaryOf, useProducts, workspacePath } from './current-product'
import { useInboxCounts } from './live'
import { ProductMark } from './ProductMark'

/** `/app/produk`: the products as cards that open their workspace. Admins also get "Produk baru" and the archived
 *  products; a member with a single product goes straight to its workspace. */
export default function Products() {
  const { user } = useOutletContext<Workspace>()
  return user.role === 'admin' ? <AdminProducts /> : <StaffProducts />
}

const DESCRIPTION = 'Satu tim, beberapa produk. Setiap produk punya portal, widget, pusat bantuan, dan penggunanya sendiri.'

function StaffProducts() {
  const { data: products, error } = useProducts()
  if (error) return <p role="alert" className="text-destructive">{error.message}</p>
  if (!products) return <p role="status">Memuat produk…</p>
  if (products.length === 1) return <Navigate to={workspacePath(products[0]!.slug)} replace />
  return <div className="space-y-6">
    <PageHeader title="Produk" description={DESCRIPTION} />
    {products.length
      ? <ProductGrid products={products.map(product => ({ product }))} />
      : <EmptyState icon={Boxes} title="Belum ada produk" description="Admin tim membuat produk; setelah itu masukan, artikel, dan catatan rilisnya ada di sini." />}
  </div>
}

function AdminProducts() {
  const { data: products, error } = useQuery<AdminProduct[]>({ queryKey: ['/api/admin/feedback/products'] })
  const [params, setParams] = useSearchParams()
  const creating = params.get('baru') === '1'
  const setCreating = (open: boolean) => setParams(current => { const next = new URLSearchParams(current); if (open) next.set('baru', '1'); else next.delete('baru'); return next }, { replace: true })
  const [restoring, setRestoring] = useState<number | null>(null)

  if (error) return <p role="alert" className="text-destructive">{error.message}</p>
  if (!products) return <p role="status">Memuat produk…</p>
  const live = products.filter(product => product.archived_at === null)
  const archived = products.filter(product => product.archived_at !== null)

  async function restore(id: number) {
    setRestoring(id)
    try { await request(`/api/admin/feedback/products/${id}/archive`, 'PUT', { archived: false }) } finally { setRestoring(null) }
  }

  return <div className="space-y-6">
    <PageHeader title="Produk" description={DESCRIPTION}
      actions={<Button onClick={() => setCreating(true)}><Plus className="size-4" />Produk baru</Button>} />
    {live.some(product => aiState(product) === 'not-set') && <p role="status" className="max-w-3xl rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
      Asisten AI belum bisa menjawab karena penyedia AI belum diatur. Sampai diatur, semua pesan langsung ke tim. <a href="/admin/feedback/ai" className="font-medium underline underline-offset-2">Atur asisten AI</a></p>}
    {live.length
      ? <ProductGrid products={live.map(product => ({ product: summaryOf(product), badges: [AI_STATE_LABELS[aiState(product)], product.sso_configured ? 'SSO aktif' : 'Tanpa SSO'] }))} />
      : <EmptyState icon={Boxes} title="Buat produk pertama" description="Setiap produk punya portal, widget, pusat bantuan, dan penggunanya sendiri."
          action={<Button onClick={() => setCreating(true)}>Produk baru</Button>} />}
    {archived.length > 0 && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold">Diarsipkan</h2><p className="text-sm text-muted-foreground">Portal dan widget produk ini mati. Datanya tetap ada.</p></div>
      <ul className="divide-y rounded-lg border">{archived.map(product => <li key={product.id} className="flex items-center gap-3 p-3">
        <ProductMark product={summaryOf(product)} />
        <Link to={workspacePath(product.slug, 'umum')} className="flex-1 truncate hover:underline">{product.name}</Link>
        <Button size="sm" variant="outline" disabled={restoring === product.id} onClick={() => void restore(product.id)}>Pulihkan</Button>
      </li>)}</ul>
    </section>}
    <NewProductDialog open={creating} onOpenChange={setCreating} />
  </div>
}

/** Product cards: logo, name, portal address, and (for admins) a few badges; the card opens the workspace. */
function ProductGrid({ products }: { products: { product: ProductSummary; badges?: string[] }[] }) {
  const { data: counts } = useInboxCounts()
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{products.map(({ product, badges }) => <Card key={product.id} className="relative transition-colors hover:border-primary/40">
    <CardHeader className="flex-row items-center gap-3">
      <ProductMark product={product} className="size-9 text-base" />
      <div className="min-w-0 flex-1">
        <CardTitle className="truncate"><Link to={workspacePath(product.slug)} className="after:absolute after:inset-0">{product.name}</Link></CardTitle>
        <p className="truncate text-sm text-muted-foreground"><code>/p/{product.slug}</code></p>
      </div>
    </CardHeader>
    <CardContent className="flex flex-wrap gap-2 text-sm">
      {counts?.products[product.id] ? <Badge>{counts.products[product.id]} perlu dibalas</Badge> : null}
      {badges?.map(badge => <Badge key={badge} variant="secondary">{badge}</Badge>)}
    </CardContent>
  </Card>)}</div>
}

function NewProductDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [color, setColor] = useState(DEFAULT_COLOR)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  function changeOpen(next: boolean) {
    if (busy) return
    if (!next) { setName(''); setSlug(''); setSlugTouched(false); setColor(DEFAULT_COLOR); setErrors({}) }
    onOpenChange(next)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setErrors({})
    try {
      const product = await request<Product>('/api/admin/feedback/products', 'POST', { name, slug, color })
      changeOpen(false)
      await navigate(workspacePath(product.slug, 'widget'))
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined
      setErrors(fields ?? { form: error instanceof Error ? error.message : 'Gagal membuat produk.' })
    } finally { setBusy(false) }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <DialogHeader>
          <DialogTitle>Produk baru</DialogTitle>
          <DialogDescription>Produk baru langsung punya tiga papan (Saran fitur, Laporan bug, Perbaikan). Asisten AI menjawab lebih dulu kalau penyedia AI sudah diatur; kalau belum, semua pesan ke tim.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="product-name">Nama</Label>
          <Input id="product-name" autoFocus required maxLength={LIMITS.productName} placeholder="Misalnya: Hadirumi" value={name}
            aria-invalid={!!errors.name} aria-describedby={errors.name ? 'product-name-error' : undefined}
            onChange={event => { setName(event.target.value); if (!slugTouched) setSlug(slugify(event.target.value)) }} />
          {errors.name && <p id="product-name-error" className="text-sm text-destructive">{errors.name}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-slug">Slug</Label>
          <Input id="product-slug" required maxLength={LIMITS.slug} placeholder="hadirumi" value={slug}
            aria-invalid={!!errors.slug} aria-describedby="product-slug-hint"
            onChange={event => { setSlug(event.target.value.toLowerCase()); setSlugTouched(true) }} />
          <p id="product-slug-hint" className={errors.slug ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
            {errors.slug ?? 'Huruf kecil, angka, dan tanda hubung. Dipakai di alamat portal dan kode widget; tidak bisa diubah setelah disimpan.'}
          </p>
        </div>
        <div className="space-y-2">
          <Label>Warna</Label>
          <ColorPicker value={color} onChange={setColor} />
        </div>
        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={busy}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Membuat…' : 'Buat produk'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

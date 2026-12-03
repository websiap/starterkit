/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Boxes, Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { DEFAULT_COLOR, LIMITS, slugify, type Product } from '@/features/feedback/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import { ProductMark } from '../app/ProductMark'
import { ColorPicker } from './ColorPicker'

const summary = (product: Product) => ({ ...product, color: product.settings.color })

/** `/admin/feedback/produk`: the team's products, "Produk baru", and archived products. */
export default function Products() {
  const { data: products, error } = useQuery<Product[]>({ queryKey: ['/api/admin/feedback/products'] })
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
    <PageHeader title="Produk" description="Satu tim, beberapa produk. Setiap produk punya portal, widget, pusat bantuan, dan penggunanya sendiri."
      actions={<Button onClick={() => setCreating(true)}><Plus className="size-4" />Produk baru</Button>} />
    {live.length
      ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{live.map(product => <Card key={product.id}>
          <CardHeader className="flex-row items-center gap-3">
            <ProductMark product={summary(product)} className="size-9 text-base" />
            <div className="min-w-0"><CardTitle className="truncate">{product.name}</CardTitle><a href={`/p/${product.slug}`} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:underline"><code>/p/{product.slug}</code></a></div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">{product.ai_enabled ? 'AI hidup' : 'AI mati'}</Badge>
            <Badge variant="secondary">{product.sso_configured ? 'SSO aktif' : 'Tanpa SSO'}</Badge>
          </CardContent>
          <CardFooter><Button asChild size="sm"><Link to={`/admin/feedback/produk/${product.slug}`}>Atur</Link></Button></CardFooter>
        </Card>)}</div>
      : <EmptyState icon={Boxes} title="Buat produk pertama" description="Setiap produk punya portal, widget, pusat bantuan, dan penggunanya sendiri."
          action={<Button onClick={() => setCreating(true)}>Produk baru</Button>} />}
    {archived.length > 0 && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold">Diarsipkan</h2><p className="text-sm text-muted-foreground">Portal dan widget produk ini mati. Datanya tetap ada.</p></div>
      <ul className="divide-y rounded-lg border">{archived.map(product => <li key={product.id} className="flex items-center gap-3 p-3">
        <ProductMark product={summary(product)} />
        <span className="flex-1 truncate">{product.name}</span>
        <Button size="sm" variant="outline" disabled={restoring === product.id} onClick={() => void restore(product.id)}>Pulihkan</Button>
      </li>)}</ul>
    </section>}
    <NewProductDialog open={creating} onOpenChange={setCreating} />
  </div>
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
      await navigate(`/admin/feedback/produk/${product.slug}?p=${product.slug}`)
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
          <DialogDescription>Produk baru langsung punya tiga papan (Saran fitur, Laporan bug, Perbaikan) dan AI menyala.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="product-name">Nama</Label>
          <Input id="product-name" autoFocus required maxLength={LIMITS.productName} placeholder="Misalnya: Absensi Mudah" value={name}
            aria-invalid={!!errors.name} aria-describedby={errors.name ? 'product-name-error' : undefined}
            onChange={event => { setName(event.target.value); if (!slugTouched) setSlug(slugify(event.target.value)) }} />
          {errors.name && <p id="product-name-error" className="text-sm text-destructive">{errors.name}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="product-slug">Slug</Label>
          <Input id="product-slug" required maxLength={LIMITS.slug} placeholder="absensi-mudah" value={slug}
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

/** @jsxImportSource react */
import { useRef, useState, type FormEvent } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LIMITS, type Product } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import { RequestError, queryClient, request, useUnsaved } from '@/ui/shared'
import { logoUrl } from '../app/current-product'
import { ProductMark } from '../app/ProductMark'
import { ColorPicker } from './ColorPicker'
import { AiSettings, RulesSettings } from './AiSettings'
import { SsoSettings, WidgetSettings } from './WidgetSettings'

const TABS = ['umum', 'widget', 'ai', 'aturan', 'sso'] as const

/** `/admin/feedback/produk/:slug`: tabs Umum, Widget, AI, Aturan, and SSO (`?tab=`). */
export default function ProductPage() {
  const { slug } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? params.get('tab')! : 'umum'
  const { data: products, error } = useQuery<Product[]>({ queryKey: ['/api/admin/feedback/products'] })
  if (error) return <p role="alert" className="text-destructive">{error.message}</p>
  if (!products) return <p role="status">Memuat produk…</p>
  const product = products.find(item => item.slug === slug)
  if (!product) return <Missing />
  return <div className="space-y-6">
    <PageHeader back={{ to: '/admin/feedback/produk', label: 'Semua produk' }}
      title={<span className="flex items-center gap-3"><ProductMark product={{ ...product, color: product.settings.color }} className="size-8 text-base" />{product.name}</span>}
      description={product.archived_at === null ? <>Portal di <a href={`/p/${product.slug}`} target="_blank" rel="noreferrer" className="underline underline-offset-2"><code>/p/{product.slug}</code></a></> : 'Diarsipkan: portal dan widget mati.'} />
    <Tabs value={tab} onValueChange={value => setParams(current => { const next = new URLSearchParams(current); if (value === 'umum') next.delete('tab'); else next.set('tab', value); return next }, { replace: true })}>
      <TabsList>
        <TabsTrigger value="umum">Umum</TabsTrigger>
        <TabsTrigger value="widget">Widget</TabsTrigger>
        <TabsTrigger value="ai">AI</TabsTrigger>
        <TabsTrigger value="aturan">Aturan</TabsTrigger>
        <TabsTrigger value="sso">SSO</TabsTrigger>
      </TabsList>
      <TabsContent value="umum" className="space-y-6 pt-4">
        <General key={product.updated_at} product={product} />
        <Logo product={product} />
        {product.archived_at === null ? <Archive product={product} /> : <Restore product={product} />}
      </TabsContent>
      <TabsContent value="widget" className="pt-4"><WidgetSettings key={product.updated_at} product={product} /></TabsContent>
      <TabsContent value="ai" className="pt-4"><AiSettings key={product.updated_at} product={product} /></TabsContent>
      <TabsContent value="aturan" className="pt-4"><RulesSettings product={product} /></TabsContent>
      <TabsContent value="sso" className="pt-4"><SsoSettings key={product.updated_at} product={product} /></TabsContent>
    </Tabs>
  </div>
}

function General({ product }: { product: Product }) {
  const initial = { name: product.name, color: product.settings.color }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = form.name !== initial.name || form.color !== initial.color
  useUnsaved(dirty, busy)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true); setErrors({})
    try {
      await request(`/api/admin/feedback/products/${product.id}`, 'PUT', { name: form.name, settings: { color: form.color } })
      toast.success('Tersimpan.')
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined
      setErrors(fields ?? { form: error instanceof Error ? error.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  return <Card>
    <CardHeader><CardTitle>Umum</CardTitle></CardHeader>
    <CardContent>
      <form onSubmit={save} className="max-w-xl space-y-4" noValidate>
        <div className="space-y-2">
          <Label htmlFor="product-name">Nama produk</Label>
          <Input id="product-name" required maxLength={LIMITS.productName} value={form.name} aria-invalid={!!errors.name}
            onChange={event => setForm({ ...form, name: event.target.value })} />
          {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
        </div>
        <div className="space-y-1">
          <Label>Slug</Label>
          <p className="text-sm"><code>{product.slug}</code> <span className="text-muted-foreground">dipakai di <code>widget.js?p=</code> dan <code>/p/{product.slug}</code>. Tidak bisa diubah.</span></p>
        </div>
        <div className="space-y-2">
          <Label>Warna</Label>
          <ColorPicker value={form.color} onChange={color => setForm({ ...form, color })} />
          {errors['settings.color'] && <p className="text-sm text-destructive">{errors['settings.color']}</p>}
        </div>
        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </form>
    </CardContent>
  </Card>
}

function Logo({ product }: { product: Product }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const url = logoUrl(product)

  async function upload(file: File) {
    setBusy(true)
    try {
      const form = new FormData()
      form.set('file', file)
      const response = await fetch(`/api/admin/feedback/products/${product.id}/logo`, { method: 'POST', body: form })
      const data = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(data.error || 'Gagal mengunggah logo.')
      await queryClient.invalidateQueries()
      toast.success('Logo tersimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengunggah logo.') }
    finally { setBusy(false); if (input.current) input.current.value = '' }
  }

  async function remove() {
    setBusy(true)
    try { await request(`/api/admin/feedback/products/${product.id}/logo`, 'DELETE'); toast.success('Logo dihapus.') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus logo.') }
    finally { setBusy(false) }
  }

  return <Card>
    <CardHeader><CardTitle>Logo</CardTitle><CardDescription>PNG, JPG, atau WebP, paling besar 256 KB. Tampil di portal, widget, dan pemilih produk.</CardDescription></CardHeader>
    <CardContent className="flex flex-wrap items-center gap-4">
      {url ? <img src={url} alt={`Logo ${product.name}`} className="h-14 max-w-40 rounded border object-contain p-1" /> : <p className="text-sm text-muted-foreground">Belum ada logo: huruf pertama nama produk dipakai.</p>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="product-logo" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file) }} />
      <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>{url ? 'Ganti logo' : 'Unggah logo'}</Button>
      {url && <Button variant="ghost" disabled={busy} onClick={() => void remove()}>Hapus</Button>}
    </CardContent>
  </Card>
}

function Archive({ product }: { product: Product }) {
  const [asking, setAsking] = useState(false)
  return <Card>
    <CardHeader><CardTitle>Arsipkan</CardTitle><CardDescription>Portal dan widget berhenti. Data tetap ada dan bisa dipulihkan dari halaman Produk.</CardDescription></CardHeader>
    <CardContent>
      <Button variant="destructive" onClick={() => setAsking(true)}>Arsipkan {product.name}</Button>
      <ConfirmDialog open={asking} onOpenChange={setAsking} destructive confirmLabel="Arsipkan" title={`Arsipkan ${product.name}?`}
        description="Portal dan widget produk ini langsung berhenti. Masukan, artikel, dan percakapannya tetap tersimpan."
        onConfirm={() => request(`/api/admin/feedback/products/${product.id}/archive`, 'PUT', { archived: true })} />
    </CardContent>
  </Card>
}

function Restore({ product }: { product: Product }) {
  const [busy, setBusy] = useState(false)
  async function restore() {
    setBusy(true)
    try { await request(`/api/admin/feedback/products/${product.id}/archive`, 'PUT', { archived: false }); toast.success(`${product.name} dipulihkan.`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memulihkan produk.') }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>Diarsipkan</CardTitle><CardDescription>Pulihkan untuk menyalakan lagi portal dan widget produk ini.</CardDescription></CardHeader>
    <CardContent><Button variant="outline" disabled={busy} onClick={() => void restore()}>Pulihkan {product.name}</Button></CardContent>
  </Card>
}

/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ExternalLink, FilePlus2, FolderCog, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { HELP_LIMITS, type Article, type ArticleStatus, type ArticleSummary, type Collection, type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, date, request, useUnsaved } from '@/ui/shared'
import { useCurrentProduct } from './current-product'
import { MarkdownField } from './MarkdownField'

type HelpCenter = { collections: Collection[]; articles: ArticleSummary[] }

const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')
const selectClass = 'h-9 w-full rounded-md border bg-background px-2 text-sm'
const tagClass = (on: boolean) => `rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`

/** `/app/bantuan`: the chosen product's collections and articles, and the article editor (`?artikel=<id>` or `baru`). */
export default function Help() {
  const { product } = useCurrentProduct()
  if (product === undefined) return <p role="status">Memuat…</p>
  if (product === null) return <EmptyState title="Belum ada produk" description="Pusat bantuan muncul di sini setelah ada produk." />
  return <HelpOf key={product.id} product={product} />
}

function HelpOf({ product }: { product: ProductSummary }) {
  const center = useQuery<HelpCenter>({ queryKey: [`/api/feedback/help?productId=${product.id}`] })
  const [params, setParams] = useSearchParams()
  const [managing, setManaging] = useState(false)
  const selected = params.get('artikel')
  const select = (value: string | null) => setParams(current => {
    const next = new URLSearchParams(current)
    if (value) next.set('artikel', value); else next.delete('artikel')
    return next
  })
  const collections = center.data?.collections ?? []
  const articles = center.data?.articles ?? []

  const move = (collection: Collection, index: number, by: number) => {
    const ids = articles.filter(article => article.collection_id === collection.id).map(article => article.id)
    ;[ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!]
    return request('/api/feedback/help/articles', 'PUT', { productId: product.id, collectionId: collection.id, ids }).catch(failed)
  }

  return <div className="space-y-5">
    <PageHeader title="Pusat bantuan"
      description={<>Artikel {product.name} yang terbit tampil di portal dan widget. <a className="underline underline-offset-2" href={`/p/${product.slug}/bantuan`} target="_blank" rel="noreferrer">Buka pusat bantuan</a></>}
      actions={<>
        <Button variant="outline" onClick={() => setManaging(true)}><FolderCog />Kelola koleksi</Button>
        <Button onClick={() => select('baru')}><FilePlus2 />Artikel baru</Button>
      </>} />
    {center.error && <p className="text-destructive">{center.error.message}</p>}
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <nav aria-label="Artikel" className="space-y-4">
        {center.isPending && <p className="text-sm text-muted-foreground">Memuat…</p>}
        {collections.map(collection => {
          const items = articles.filter(article => article.collection_id === collection.id)
          return <section key={collection.id} aria-labelledby={`fb-hc-${collection.id}`}>
            <h2 id={`fb-hc-${collection.id}`} className="px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {collection.name}{collection.is_public ? '' : ' (privat)'}
            </h2>
            <ul className="mt-1 space-y-0.5">
              {items.map((article, index) => <li key={article.id} className="group flex items-center gap-1">
                <button type="button" onClick={() => select(String(article.id))} aria-current={selected === String(article.id) ? 'page' : undefined}
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:font-semibold">
                  <span className="block truncate">{article.title}</span>
                  <span className="mt-1 flex gap-1">
                    <span className={tagClass(article.status === 'published')}>{article.status === 'published' ? 'Terbit' : 'Draf'}</span>
                    <span className={tagClass(article.ai_allowed)}>{article.ai_allowed ? 'AI' : 'Bukan AI'}</span>
                  </span>
                </button>
                <span className="flex flex-col opacity-60 group-hover:opacity-100">
                  <Button variant="ghost" size="icon" className="size-6" aria-label={`Naikkan ${article.title}`} disabled={index === 0} onClick={() => void move(collection, index, -1)}><ArrowUp /></Button>
                  <Button variant="ghost" size="icon" className="size-6" aria-label={`Turunkan ${article.title}`} disabled={index === items.length - 1} onClick={() => void move(collection, index, 1)}><ArrowDown /></Button>
                </span>
              </li>)}
              {items.length === 0 && <li className="px-2 py-1 text-sm text-muted-foreground">Kosong.</li>}
            </ul>
          </section>
        })}
      </nav>
      <div className="min-w-0">
        {selected === 'baru'
          ? <ArticleEditor key="baru" product={product} collections={collections} onSaved={id => select(String(id))} onDeleted={() => select(null)} />
          : selected
            ? <ArticleLoader key={selected} product={product} id={Number(selected)} collections={collections} onDeleted={() => select(null)} />
            : <EmptyState title="Pilih artikel atau buat yang baru" description="Artikel yang boleh dipakai AI menjadi bahan jawaban asisten di widget." />}
      </div>
    </div>
    <CollectionManager open={managing} onOpenChange={setManaging} product={product} collections={collections} />
  </div>
}

function ArticleLoader({ product, id, collections, onDeleted }: { product: ProductSummary; id: number; collections: Collection[]; onDeleted: () => void }) {
  const article = useQuery<Article>({ queryKey: [`/api/feedback/help/articles/${id}?productId=${product.id}`] })
  if (article.isPending) return <p role="status" className="text-muted-foreground">Memuat…</p>
  if (article.error) return <p className="text-destructive">{article.error.message}</p>
  return <ArticleEditor product={product} collections={collections} article={article.data} onSaved={() => {}} onDeleted={onDeleted} />
}

/** The editor of one article. It keeps its own copy of the fields, so a refetch after saving never overwrites typing. */
function ArticleEditor({ product, collections, article, onSaved, onDeleted }: {
  product: ProductSummary; collections: Collection[]; article?: Article; onSaved: (id: number) => void; onDeleted: () => void
}) {
  const initial = {
    collectionId: article?.collection_id ?? collections[0]?.id ?? 0, title: article?.title ?? '', summary: article?.summary ?? '', body: article?.body ?? '',
    status: article?.status ?? 'draft' as ArticleStatus, aiAllowed: article?.ai_allowed ?? true,
  }
  const [form, setForm] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const bypass = useUnsaved(dirty, busy)
  useEffect(() => { if (!form.collectionId && collections[0]) setForm(current => ({ ...current, collectionId: collections[0]!.id })) }, [collections, form.collectionId])
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      const body = { productId: product.id, ...form }
      const result = article
        ? await request<Article>(`/api/feedback/help/articles/${article.id}`, 'PUT', body)
        : await request<Article>('/api/feedback/help/articles', 'POST', body)
      setSaved(form)
      toast.success(form.status === 'published' ? 'Artikel disimpan dan terbit.' : 'Draf disimpan.')
      bypass.current = true
      onSaved(result.id)
      queueMicrotask(() => { bypass.current = false })
    } catch (error) {
      if (error instanceof RequestError && (error.data as { errors?: Record<string, string> })?.errors) setErrors((error.data as { errors: Record<string, string> }).errors)
      else failed(error)
    } finally { setBusy(false) }
  }

  return <form onSubmit={submit} className="space-y-5" aria-label={article ? `Ubah ${article.title}` : 'Artikel baru'}>
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
      <div className="space-y-2">
        <Label htmlFor="fb-ar-title">Judul</Label>
        <Input id="fb-ar-title" value={form.title} onChange={event => set('title', event.target.value)} required minLength={HELP_LIMITS.titleMin} maxLength={HELP_LIMITS.title} aria-invalid={Boolean(errors.title)} />
        {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="fb-ar-collection">Koleksi</Label>
        <select id="fb-ar-collection" className={selectClass} value={form.collectionId} onChange={event => set('collectionId', Number(event.target.value))}>
          {collections.map(collection => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
        </select>
      </div>
    </div>
    <div className="space-y-2">
      <Label htmlFor="fb-ar-summary">Ringkasan <span className="font-normal text-muted-foreground">(opsional, tampil di daftar dan hasil pencarian)</span></Label>
      <Input id="fb-ar-summary" value={form.summary} onChange={event => set('summary', event.target.value)} maxLength={HELP_LIMITS.summary} />
    </div>
    <MarkdownField id="fb-ar-body" label="Isi" value={form.body} onChange={value => set('body', value)} maxLength={HELP_LIMITS.body} error={errors.body} />
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <label className="flex items-center gap-2 text-sm"><Switch checked={form.aiAllowed} onCheckedChange={value => set('aiAllowed', value)} />Boleh dipakai AI untuk menjawab</label>
      <div role="radiogroup" aria-label="Status" className="flex gap-1 rounded-lg bg-muted p-1">
        {(['draft', 'published'] as const).map(status => <button key={status} type="button" role="radio" aria-checked={form.status === status} onClick={() => set('status', status)}
          className="rounded-md px-3 py-1 text-sm font-medium aria-checked:bg-background aria-checked:shadow-sm">{status === 'draft' ? 'Draf' : 'Terbit'}</button>)}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      <Button type="submit" disabled={busy || (Boolean(article) && !dirty)}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      {article?.status === 'published' && saved.status === 'published' && <Button variant="outline" asChild>
        <a href={`/p/${product.slug}/bantuan/artikel/${article.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di portal</a></Button>}
      {article && <span className="text-sm text-muted-foreground">Membantu: {article.helpful_yes} ya, {article.helpful_no} tidak · diperbarui {date.format(new Date(article.updated_at))}</span>}
      {article && <Button type="button" variant="ghost" className="ml-auto text-destructive" onClick={() => setRemoving(true)}><Trash2 />Hapus</Button>}
    </div>
    {article && <ConfirmDialog open={removing} onOpenChange={setRemoving} destructive confirmLabel="Hapus" title={`Hapus “${article.title}”?`}
      description="Artikel hilang dari portal, widget, dan jawaban AI."
      onConfirm={async () => { await request(`/api/feedback/help/articles/${article.id}?productId=${product.id}`, 'DELETE'); bypass.current = true; toast.success('Artikel dihapus.'); onDeleted() }} />}
  </form>
}

/** Collections: rename, public or private, order, add, and delete when empty. */
function CollectionManager({ open, onOpenChange, product, collections }: { open: boolean; onOpenChange: (open: boolean) => void; product: ProductSummary; collections: Collection[] }) {
  const [name, setName] = useState('')
  const save = (collection: Collection, change: Partial<{ name: string; description: string; isPublic: boolean }>) =>
    request(`/api/feedback/help/collections/${collection.id}`, 'PUT', { productId: product.id, name: collection.name, description: collection.description, isPublic: collection.is_public, ...change }).catch(failed)
  const move = (index: number, by: number) => {
    const ids = collections.map(collection => collection.id)
    ;[ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!]
    return request('/api/feedback/help/collections', 'PUT', { productId: product.id, ids }).catch(failed)
  }
  async function add(event: FormEvent) {
    event.preventDefault()
    try { await request('/api/feedback/help/collections', 'POST', { productId: product.id, name }); setName('') } catch (error) { failed(error) }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader><DialogTitle>Koleksi {product.name}</DialogTitle>
        <DialogDescription>Koleksi privat tidak tampil di portal, tapi artikelnya tetap bisa dipakai AI. Koleksi yang masih berisi artikel tidak bisa dihapus.</DialogDescription></DialogHeader>
      <ul className="divide-y rounded-lg border">
        {collections.map((collection, index) => <li key={collection.id} className="flex flex-wrap items-center gap-3 p-3">
          <Input aria-label={`Nama koleksi ${collection.name}`} defaultValue={collection.name} maxLength={HELP_LIMITS.collectionName} className="h-8 max-w-56"
            onBlur={event => { const value = event.target.value.trim(); if (value && value !== collection.name) void save(collection, { name: value }) }} />
          <span className="text-sm text-muted-foreground">{collection.article_count} artikel</span>
          <label className="flex items-center gap-2 text-sm"><Switch checked={collection.is_public} onCheckedChange={value => void save(collection, { isPublic: value })} />Publik</label>
          <span className="ml-auto flex gap-1">
            <Button variant="ghost" size="icon" aria-label={`Naikkan ${collection.name}`} disabled={index === 0} onClick={() => void move(index, -1)}><ArrowUp /></Button>
            <Button variant="ghost" size="icon" aria-label={`Turunkan ${collection.name}`} disabled={index === collections.length - 1} onClick={() => void move(index, 1)}><ArrowDown /></Button>
            <Button variant="ghost" size="icon" aria-label={`Hapus ${collection.name}`} disabled={collection.article_count > 0}
              onClick={() => request(`/api/feedback/help/collections/${collection.id}?productId=${product.id}`, 'DELETE').catch(failed)}><Trash2 /></Button>
          </span>
        </li>)}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input aria-label="Nama koleksi baru" placeholder="Koleksi baru" value={name} onChange={event => setName(event.target.value)} maxLength={HELP_LIMITS.collectionName} required />
        <Button type="submit">Tambah</Button>
      </form>
    </DialogContent>
  </Dialog>
}

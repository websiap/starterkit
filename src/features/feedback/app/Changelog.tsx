/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, FilePlus2, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CHANGELOG_LIMITS, type ChangelogEntry, type PostPage, type PostSummary, type ProductSummary } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, date, request, useUnsaved, type Workspace } from '@/ui/shared'
import { useCurrentProduct } from './current-product'
import { MarkdownField } from './MarkdownField'
import { StatusBadge } from './Posts'

const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Permintaan gagal. Coba lagi.')

/** `/app/rilis`: the chosen product's changelog drafts and published entries, and the editor (`?catatan=<id>` or `baru`). */
export default function Changelog() {
  const { product } = useCurrentProduct()
  if (product === undefined) return <p role="status">Memuat…</p>
  if (product === null) return <EmptyState title="Belum ada produk" description="Catatan rilis muncul di sini setelah ada produk." />
  return <ChangelogOf key={product.id} product={product} />
}

function ChangelogOf({ product }: { product: ProductSummary }) {
  const entries = useQuery<ChangelogEntry[]>({ queryKey: [`/api/feedback/changelog?productId=${product.id}`] })
  const [params, setParams] = useSearchParams()
  const selected = params.get('catatan')
  const select = (value: string | null) => setParams(current => {
    const next = new URLSearchParams(current)
    if (value) next.set('catatan', value); else next.delete('catatan')
    return next
  })
  const entry = entries.data?.find(item => String(item.id) === selected)

  return <div className="space-y-5">
    <PageHeader title="Catatan rilis"
      description={<>Tampil di halaman Rilis portal {product.name}. <a className="underline underline-offset-2" href={`/p/${product.slug}/rilis`} target="_blank" rel="noreferrer">Buka halaman rilis</a></>}
      actions={<Button onClick={() => select('baru')}><FilePlus2 />Draf baru</Button>} />
    {entries.error && <p className="text-destructive">{entries.error.message}</p>}
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <nav aria-label="Catatan rilis">
        {entries.isPending && <p className="text-sm text-muted-foreground">Memuat…</p>}
        <ul className="space-y-0.5">
          {entries.data?.map(item => <li key={item.id}>
            <button type="button" onClick={() => select(String(item.id))} aria-current={selected === String(item.id) ? 'page' : undefined}
              className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:font-semibold">
              <span className="block truncate">{item.title}</span>
              <span className="mt-0.5 flex gap-2 text-xs text-muted-foreground">
                <span className={item.status === 'published' ? 'font-semibold text-primary' : ''}>{item.status === 'published' ? 'Terbit' : 'Draf'}</span>
                {item.version && <span>{item.version}</span>}
                {item.published_at && <span>{date.format(new Date(item.published_at))}</span>}
              </span>
            </button>
          </li>)}
        </ul>
        {entries.data?.length === 0 && <p className="px-2 text-sm text-muted-foreground">Belum ada catatan rilis.</p>}
      </nav>
      <div className="min-w-0">
        {selected === 'baru'
          ? <EntryEditor key="baru" product={product} onSaved={id => select(String(id))} onDeleted={() => select(null)} />
          : entry
            ? <EntryEditor key={entry.id} product={product} entry={entry} onSaved={() => {}} onDeleted={() => select(null)} />
            : selected && entries.isPending ? <p role="status" className="text-muted-foreground">Memuat…</p>
              : <EmptyState title="Pilih catatan rilis atau buat draf baru" description="Tautkan masukan yang dirilis: pemintanya bisa melihat bahwa permintaan mereka sudah ada." />}
      </div>
    </div>
  </div>
}

/** Root posts a release may ship: Dikerjakan and Selesai, newest first. */
function useCandidates(product: ProductSummary) {
  const list = (status: string) => `/api/feedback/posts?productId=${product.id}&status=${status}&sort=newest`
  const progress = useQuery<PostPage>({ queryKey: [list('progress')] })
  const done = useQuery<PostPage>({ queryKey: [list('done')] })
  return [...(progress.data?.posts ?? []), ...(done.data?.posts ?? [])]
}

function EntryEditor({ product, entry, onSaved, onDeleted }: { product: ProductSummary; entry?: ChangelogEntry; onSaved: (id: number) => void; onDeleted: () => void }) {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const initial = { version: entry?.version ?? '', title: entry?.title ?? '', body: entry?.body ?? '', postIds: entry?.posts.map(post => post.id) ?? [] }
  const [form, setForm] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [markDone, setMarkDone] = useState(true)
  const [removing, setRemoving] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const bypass = useUnsaved(dirty, busy)
  const published = entry?.status === 'published'
  const locked = published && !admin
  const candidates = useCandidates(product)
  const linked = entry?.posts ?? []
  const choices: Pick<PostSummary, 'id' | 'title' | 'status' | 'vote_count'>[] = [...linked.filter(post => !candidates.some(item => item.id === post.id)), ...candidates]
  const toggle = (id: number) => setForm(current => ({ ...current, postIds: current.postIds.includes(id) ? current.postIds.filter(item => item !== id) : [...current.postIds, id] }))

  async function save(): Promise<ChangelogEntry | null> {
    setBusy(true)
    setErrors({})
    try {
      const body = { productId: product.id, ...form }
      const result = entry
        ? await request<ChangelogEntry>(`/api/feedback/changelog/${entry.id}`, 'PUT', body)
        : await request<ChangelogEntry>('/api/feedback/changelog', 'POST', body)
      setSaved(form)
      return result
    } catch (error) {
      if (error instanceof RequestError && (error.data as { errors?: Record<string, string> })?.errors) setErrors((error.data as { errors: Record<string, string> }).errors)
      else failed(error)
      return null
    } finally { setBusy(false) }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = await save()
    if (!result) return
    toast.success(published ? 'Catatan rilis disimpan.' : 'Draf disimpan.')
    bypass.current = true
    onSaved(result.id)
    queueMicrotask(() => { bypass.current = false })
  }

  async function publish() {
    const result = dirty || !entry ? await save() : entry
    if (!result) throw new Error('Simpan dulu sebelum menerbitkan.')
    await request(`/api/admin/feedback/changelog/${result.id}/publish`, 'POST', { productId: product.id, markDone })
    toast.success('Catatan rilis terbit.')
    bypass.current = true
    onSaved(result.id)
  }

  return <form onSubmit={submit} className="space-y-5" aria-label={entry ? `Ubah ${entry.title}` : 'Draf baru'}>
    {locked && <p className="rounded-md border bg-muted/50 p-3 text-sm">Sudah terbit. Hanya Pengelola yang bisa mengubahnya.</p>}
    <fieldset disabled={locked} className="space-y-5">
      <div className="grid gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
        <div className="space-y-2">
          <Label htmlFor="fb-cl-version">Versi <span className="font-normal text-muted-foreground">(opsional)</span></Label>
          <Input id="fb-cl-version" value={form.version} onChange={event => setForm({ ...form, version: event.target.value })} maxLength={CHANGELOG_LIMITS.version} placeholder="Versi 2.15" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fb-cl-title">Judul</Label>
          <Input id="fb-cl-title" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} required maxLength={CHANGELOG_LIMITS.title} aria-invalid={Boolean(errors.title)} />
          {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
        </div>
      </div>
      <MarkdownField id="fb-cl-body" label="Isi" value={form.body} onChange={body => setForm({ ...form, body })} maxLength={CHANGELOG_LIMITS.body} rows={10} error={errors.body} />
      <fieldset className="space-y-2 rounded-lg border p-4">
        <legend className="px-1 text-sm font-semibold">Masukan yang dirilis</legend>
        {choices.length === 0 && <p className="text-sm text-muted-foreground">Belum ada masukan yang Dikerjakan atau Selesai.</p>}
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {choices.map(post => <li key={post.id}>
            <label className="flex items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted">
              <Checkbox checked={form.postIds.includes(post.id)} onCheckedChange={() => toggle(post.id)} />
              <span className="min-w-0 flex-1 truncate">{post.title}</span>
              <StatusBadge status={post.status} />
              <span className="w-16 shrink-0 text-right tabular-nums text-muted-foreground">{post.vote_count} suara</span>
            </label>
          </li>)}
        </ul>
        {errors.postIds && <p className="text-sm text-destructive">{errors.postIds}</p>}
      </fieldset>
    </fieldset>
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      {!locked && <Button type="submit" variant={published ? 'default' : 'outline'} disabled={busy || (Boolean(entry) && !dirty)}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>}
      {!published && (admin
        ? <Button type="button" disabled={busy || !form.title.trim()} onClick={() => setPublishing(true)}><Send />Terbitkan</Button>
        : <span className="text-sm text-muted-foreground">Hanya Pengelola yang bisa menerbitkan.</span>)}
      {published && entry && <>
        <span className="text-sm text-muted-foreground">Terbit {entry.published_at && date.format(new Date(entry.published_at))}</span>
        <Button variant="outline" asChild><a href={`/p/${product.slug}/rilis/${entry.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di portal</a></Button>
      </>}
      {entry && (!published || admin) && <Button type="button" variant="ghost" className="ml-auto text-destructive" onClick={() => setRemoving(true)}><Trash2 />Hapus</Button>}
    </div>
    <ConfirmDialog open={publishing} onOpenChange={setPublishing} confirmLabel="Terbitkan" title="Terbitkan catatan rilis?"
      description={`“${form.title}” tampil di halaman Rilis portal ${product.name}.`} onConfirm={publish}>
      {form.postIds.length > 0 && <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={markDone} onCheckedChange={value => setMarkDone(value === true)} />
        Tandai {form.postIds.length} masukan tertaut sebagai Selesai
      </label>}
    </ConfirmDialog>
    {entry && <ConfirmDialog open={removing} onOpenChange={setRemoving} destructive confirmLabel="Hapus" title={`Hapus “${entry.title}”?`}
      description={published ? 'Catatan ini hilang dari portal. Masukan tertaut tetap ada.' : 'Draf ini dihapus. Masukan tertaut tetap ada.'}
      onConfirm={async () => { await request(`/api/feedback/changelog/${entry.id}?productId=${product.id}`, 'DELETE'); bypass.current = true; toast.success('Catatan rilis dihapus.'); onDeleted() }} />}
  </form>
}

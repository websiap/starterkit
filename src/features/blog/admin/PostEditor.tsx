/** @jsxImportSource react */
import { lazy, Suspense, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Eye, ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { fromLocalInput, LIMITS, slugify, toLocalInput, type Category, type FieldErrors, type Post, type PostInput } from '@/features/blog/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { FormPage, type FormAction } from '@/ui/FormPage'
import Missing from '@/ui/Missing'
import { request, RequestError } from '@/ui/shared'
import type { MediaItem } from '@/features/blog/media/contract'
import { MediaPicker } from './MediaLibrary'
import { Field, fieldsOf, SELECT, StateBadge, useTimeZone } from './shared'

const MarkdownPreview = lazy(() => import('./MarkdownPreview'))

/** The form: a post's input, with tags as one comma-separated line and `published_at` as a local time. */
type Form = Omit<PostInput, 'tags'> & { tags: string; when: string }

const EMPTY: Form = { title: '', slug: '', excerpt: '', body: '', cover_id: null, cover_alt: '', category_id: null, tags: '', when: '' }
const formOf = (post: Post, timeZone: string): Form => ({
  title: post.title, slug: post.slug, excerpt: post.excerpt, body: post.body, cover_id: post.cover_id, cover_alt: post.cover_alt,
  category_id: post.category_id, tags: post.tags.join(', '), when: post.published_at ? toLocalInput(post.published_at, timeZone) : '',
})
const inputOf = ({ when: _when, tags, ...form }: Form): PostInput => ({ ...form, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean) })

/** `/admin/posts/new` and `/admin/posts/:id/edit`. */
export default function PostRoute() {
  const { id } = useParams()
  return id ? <ExistingPost key={id} id={id} /> : <PostEditor key="new" />
}

function ExistingPost({ id }: { id: string }) {
  // The form reads `data` only once, so never show a cached copy that a refetch could not update.
  const { data, error } = useQuery<Post>({ queryKey: [`/api/admin/posts/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  if (error) return error instanceof RequestError && (error.status === 404 || error.status === 400) ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <PostEditor post={data} /> : <p role="status" className="text-sm text-muted-foreground">Memuat artikel…</p>
}

function PostEditor({ post: initial }: { post?: Post }) {
  const timeZone = useTimeZone()
  const navigate = useNavigate()
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: ['/api/admin/categories'] })
  const [post, setPost] = useState(initial)
  const [form, setForm] = useState<Form>(initial ? formOf(initial, timeZone) : EMPTY)
  const [baseline, setBaseline] = useState<Form>(form)
  const [fields, setFields] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<Post | null>(null)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [picking, setPicking] = useState<'cover' | 'body' | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }))

  function accept(saved: Post) {
    const next = formOf(saved, timeZone)
    setPost(saved); setForm(next); setBaseline(next); setFields({}); setConflict(null)
  }

  /** Saves the form when it changed (or when the post is new). Returns the saved post, or null after an error. */
  async function save(): Promise<Post | null> {
    if (post && !dirty) return post
    if (post?.status === 'published' && form.slug !== post.slug &&
        !window.confirm(`Alamat artikel berubah dari /p/${post.slug} ke /p/${form.slug || '…'}. Tautan ke alamat lama akan menampilkan 404. Lanjutkan?`)) return null
    try {
      const saved = post
        ? await request<Post>(`/api/admin/posts/${post.id}`, 'PUT', { ...inputOf(form), updated_at: post.updated_at })
        : await request<Post>('/api/admin/posts', 'POST', inputOf(form))
      // A changed publish time of a published post is a publish with that time.
      if (saved.status === 'published' && form.when !== baseline.when && form.when) {
        const at = fromLocalInput(form.when, timeZone)
        if (at && at !== saved.published_at) return await request<Post>(`/api/admin/posts/${saved.id}/publish`, 'POST', { updated_at: saved.updated_at, published_at: at })
      }
      return saved
    } catch (failure) {
      fail(failure)
      return null
    }
  }

  function fail(failure: unknown) {
    if (failure instanceof RequestError && failure.status === 409) {
      setConflict((failure.data as { current: Post }).current)
      setError('')
      return
    }
    setFields(fieldsOf(failure))
    setError(failure instanceof Error ? failure.message : 'Gagal menyimpan artikel.')
  }

  async function run(action: string, leave: (go: () => void) => void) {
    setBusy(true); setError('')
    try {
      const saved = await save()
      if (!saved) return
      let result = saved
      if (action === 'publish') {
        const at = form.when ? fromLocalInput(form.when, timeZone) : null
        result = await request<Post>(`/api/admin/posts/${saved.id}/publish`, 'POST', { updated_at: saved.updated_at, published_at: at })
      } else if (action === 'unpublish') {
        result = await request<Post>(`/api/admin/posts/${saved.id}/unpublish`, 'POST', { updated_at: saved.updated_at })
      }
      accept(result)
      toast.success(result.state === 'published' ? 'Tersimpan dan terbit.' : result.state === 'scheduled' ? 'Tersimpan dan terjadwal.' : 'Draf tersimpan.')
      if (!post) leave(() => void navigate(`/admin/posts/${result.id}/edit`, { replace: true }))
    } catch (failure) {
      fail(failure)
    } finally {
      setBusy(false)
    }
  }

  /** Inserts `![alt](/media/<id>)` at the cursor of the body, on its own line. */
  function insertImage(item: MediaItem) {
    const area = bodyRef.current
    const at = area ? area.selectionStart : form.body.length
    const before = form.body.slice(0, at)
    const after = form.body.slice(at)
    const snippet = `${before && !before.endsWith('\n') ? '\n\n' : ''}![${item.alt.replace(/[[\]]/g, '')}](${item.url})\n`
    set('body', before + snippet + after)
    setTab('write')
    requestAnimationFrame(() => { area?.focus(); area?.setSelectionRange(at + snippet.length, at + snippet.length) })
  }

  function pick(item: MediaItem) {
    if (picking === 'cover') setForm((current) => ({ ...current, cover_id: item.id, cover_alt: current.cover_alt || item.alt }))
    else insertImage(item)
  }

  const state = post?.state
  const scheduleLater = !!form.when && (fromLocalInput(form.when, timeZone) ?? '') > new Date().toISOString()
  const actions: FormAction[] = !post || post.status === 'draft'
    ? [{ id: 'publish', label: scheduleLater ? 'Jadwalkan' : 'Terbitkan', primary: true }, { id: 'save', label: 'Simpan draf', secondary: true }]
    : [{ id: 'save', label: 'Simpan', primary: true }, { id: 'unpublish', label: state === 'scheduled' ? 'Batalkan jadwal (jadikan draf)' : 'Batalkan terbit (jadikan draf)' }]

  return <FormPage title={post ? 'Sunting artikel' : 'Artikel baru'} back={{ to: '/admin/posts', label: 'Semua artikel' }}
    dirty={dirty} busy={busy} actions={actions} onAction={(id, leave) => void run(id, leave)}
    status={<>{state && <StateBadge state={state} />}{dirty && <span className="text-amber-700 dark:text-amber-400">Ada perubahan belum disimpan</span>}</>}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {conflict && <Alert variant="destructive" role="alert"><AlertDescription className="flex flex-wrap items-center gap-3">
      Artikel ini sudah diubah di tempat lain sejak dibuka. Isian Anda masih di sini; salin bagian yang perlu, lalu muat versi terbaru.
      <Button type="button" size="sm" variant="outline" onClick={() => accept(conflict)}>Muat versi terbaru</Button>
    </AlertDescription></Alert>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="min-w-0"><CardContent className="space-y-6">
        <Field id="title" label="Judul" error={fields.title}>
          <Input id="title" autoFocus={!post} className="h-12 text-lg" maxLength={LIMITS.title} value={form.title} disabled={busy}
            onChange={(event) => set('title', event.target.value)} />
        </Field>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="body" className="text-sm font-medium">Isi (Markdown)</label>
            <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPicking('body')}><ImagePlus />Gambar</Button>
            <Tabs value={tab} onValueChange={(value) => setTab(value as 'write' | 'preview')}>
              <TabsList><TabsTrigger value="write">Tulis</TabsTrigger><TabsTrigger value="preview">Pratinjau</TabsTrigger></TabsList>
            </Tabs>
            </div>
          </div>
          {tab === 'write'
            ? <Textarea ref={bodyRef} id="body" className="min-h-[480px] resize-y font-mono text-sm leading-relaxed" maxLength={LIMITS.body} value={form.body} disabled={busy}
                placeholder={'Tulis dengan Markdown: ## Subjudul, **tebal**, [tautan](https://…), ![gambar](/media/1)'}
                onChange={(event) => set('body', event.target.value)} aria-invalid={!!fields.body} />
            : <div className="min-h-[480px] rounded-md border p-4"><Suspense fallback={<p className="text-sm text-muted-foreground">Memuat pratinjau…</p>}><MarkdownPreview source={form.body} /></Suspense></div>}
          {fields.body ? <p className="text-xs text-destructive" role="alert">{fields.body}</p>
            : <p className="text-xs text-muted-foreground">{form.body.length.toLocaleString('id-ID')} / {LIMITS.body.toLocaleString('id-ID')} karakter. HTML tidak dirender.</p>}
        </div>
        <Field id="excerpt" label="Ringkasan" error={fields.excerpt} hint="Opsional. Kosongkan untuk memakai paragraf pertama.">
          <Textarea id="excerpt" maxLength={LIMITS.excerpt} rows={3} value={form.excerpt} disabled={busy} onChange={(event) => set('excerpt', event.target.value)} />
        </Field>
      </CardContent></Card>

      <aside className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Terbit</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Field id="when" label={`Tanggal terbit (${timeZone})`} error={fields.published_at}
              hint={!post || post.status === 'draft' ? 'Kosongkan untuk terbit sekarang. Waktu di masa depan menjadwalkan artikel.' : 'Ubah untuk menjadwalkan ulang atau memundurkan tanggal.'}>
              <Input id="when" type="datetime-local" value={form.when} disabled={busy} onChange={(event) => set('when', event.target.value)} />
            </Field>
            {post && <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" asChild><a href={`/pratinjau/${post.id}`} target="_blank" rel="noreferrer"><Eye />Pratinjau</a></Button>
              {state === 'published' && <Button type="button" variant="outline" size="sm" asChild><a href={`/p/${post.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di situs</a></Button>}
            </div>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Pengaturan</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Field id="slug" label="Alamat" error={fields.slug} hint={<>/p/{form.slug || slugify(form.title) || '…'}{!form.slug && ' (dari judul; dibuat unik saat disimpan)'}{post?.status === 'published' && form.slug !== post.slug && <span className="block text-amber-700 dark:text-amber-400">Alamat lama akan menampilkan 404.</span>}</>}>
              <Input id="slug" maxLength={LIMITS.slug} value={form.slug} disabled={busy} placeholder={slugify(form.title) || 'dari judul'}
                onChange={(event) => set('slug', event.target.value)} />
            </Field>
            <Field id="category" label="Kategori" error={fields.category_id}>
              <select id="category" className={SELECT} value={form.category_id ?? ''} disabled={busy} onChange={(event) => set('category_id', event.target.value ? Number(event.target.value) : null)}>
                <option value="">Tanpa kategori</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </Field>
            <Field id="tags" label="Tag" error={fields.tags} hint={`Pisahkan dengan koma. Paling banyak ${LIMITS.tags}; tag baru dibuat otomatis.`}>
              <Input id="tags" value={form.tags} disabled={busy} placeholder="kopi, perjalanan" onChange={(event) => set('tags', event.target.value)} />
            </Field>
            <Cover form={form} set={set} fields={fields} busy={busy} onPick={() => setPicking('cover')} />
          </CardContent>
        </Card>
      </aside>
    </div>
    <MediaPicker open={picking !== null} onOpenChange={(open) => { if (!open) setPicking(null) }} onPick={pick}
      selected={picking === 'cover' ? form.cover_id : null} title={picking === 'cover' ? 'Pilih gambar sampul' : 'Sisipkan gambar'} />
  </FormPage>
}

/** The cover: a picked image, its alt text, and a button to remove it. */
function Cover({ form, set, fields, busy, onPick }: { form: Form; set: <K extends keyof Form>(key: K, value: Form[K]) => void; fields: FieldErrors; busy: boolean; onPick: () => void }) {
  return <div className="space-y-2">
    <span className="text-sm font-medium">Sampul</span>
    {form.cover_id === null
      ? <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={onPick}><ImagePlus />Pilih gambar sampul</Button>
      : <>
        <div className="relative">
          <button type="button" className="block w-full overflow-hidden rounded-md border bg-muted" onClick={onPick} disabled={busy} aria-label="Ganti gambar sampul">
            <img src={`/media/${form.cover_id}`} alt="" className="aspect-[16/9] w-full object-cover" />
          </button>
          <Button type="button" variant="secondary" size="icon" className="absolute top-2 right-2 size-7" disabled={busy} aria-label="Lepas sampul" onClick={() => { set('cover_id', null); set('cover_alt', '') }}><X /></Button>
        </div>
        <Field id="cover-alt" label="Teks alternatif sampul" error={fields.cover_alt}>
          <Input id="cover-alt" maxLength={LIMITS.alt} value={form.cover_alt} disabled={busy} onChange={(event) => set('cover_alt', event.target.value)} />
        </Field>
      </>}
    {fields.cover_id && <p className="text-xs text-destructive" role="alert">{fields.cover_id}</p>}
  </div>
}

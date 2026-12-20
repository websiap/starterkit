/** @jsxImportSource react */
// Tampilan > Halaman Tambahan > Tambah / Edit: title, Markdown body with a formatting bar and preview, and where it shows.
import { lazy, Suspense, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bold, Heading2, ImagePlus, Link as LinkIcon, List, ListOrdered, Loader2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { Visibility } from '@/features/shopkit/contract'
import { PAGE_LIMITS, PAGE_SAMPLES, PAGE_VISIBILITY_LABELS, type PageInput, type StaticPage } from '@/features/shopkit/page'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { FormPage } from '@/ui/FormPage'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { Section } from './DiscountForm'
import { Field, Select, Side } from './fields'
import { uploadImage } from './ImagesField'

const PagePreview = lazy(() => import('./PagePreview'))
const API = '/api/admin/shopkit/pages'
const BACK = { to: '/admin/design/page', label: 'Halaman Tambahan' }
const formOf = (p?: StaticPage): PageInput => ({ title: p?.title ?? '', slug: p?.slug ?? '', body: p?.body ?? '', visibility: p?.visibility ?? 'public' })

export default function PageFormPage() {
  const { id } = useParams()
  const { data, error } = useQuery<StaticPage>({ queryKey: [`${API}/${id}`], enabled: !!id, gcTime: 0, refetchOnWindowFocus: false })
  if (!id) return <PageForm key="new" />
  if (error) return <div className="space-y-6"><PageHeader title="Edit Halaman" back={BACK} /><EmptyState title="Halaman tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <PageForm key={id} page={data} />
}

function PageForm({ page }: { page?: StaticPage }) {
  const [form, setForm] = useState(() => formOf(page))
  const [baseline, setBaseline] = useState(form)
  const [saved, setSaved] = useState(page)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const set = <K extends keyof PageInput>(key: K, value: PageInput[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }

  async function save(leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<StaticPage>(saved ? `${API}/${saved.id}` : API, saved ? 'PUT' : 'POST', form)
      toast.success(saved ? 'Halaman tersimpan.' : 'Halaman ditambahkan.')
      const next = formOf(result)
      setForm(next); setBaseline(next); setSaved(result)
      if (!saved) leave(() => void navigate(`/admin/design/page/edit/${result.id}`, { replace: true }))
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan halaman.')
    } finally { setBusy(false) }
  }

  return <FormPage title={saved ? saved.title : 'Tambah Halaman'} back={BACK} dirty={JSON.stringify(form) !== JSON.stringify(baseline)} busy={busy}
    status={saved && saved.visibility !== 'hidden' && <a className="text-xs text-primary hover:underline" href={`/halaman/${saved.slug}`} target="_blank" rel="noreferrer">Lihat di toko</a>}
    actions={[{ id: 'save', label: 'Simpan', primary: true }]} onAction={(_action, leave) => void save(leave)}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0"><Section title="Isi Halaman">
        {!saved && !form.title && !form.body && <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3 text-sm">
          <span className="text-muted-foreground">Mulai dari contoh:</span>
          {PAGE_SAMPLES.map((s) => <Button key={s.title} type="button" size="sm" variant="outline" onClick={() => setForm((f) => ({ ...f, ...s }))}>{s.title}</Button>)}
        </div>}
        <Field id="title" label="Judul" error={errors.title}><Input id="title" maxLength={PAGE_LIMITS.title} value={form.title} aria-invalid={!!errors.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <BodyField value={form.body} onChange={(body) => set('body', body)} error={errors.body} />
      </Section></div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Visibilitas"><Select id="visibility" value={form.visibility} onChange={(v) => set('visibility', v as Visibility)}
          options={(['public', 'link', 'hidden'] as const).map((value) => ({ value, label: PAGE_VISIBILITY_LABELS[value] }))} /></Side>
        <Side title="Alamat halaman"><Field id="slug" label="Slug" error={errors.slug} hint={form.slug ? `/halaman/${form.slug}` : 'Kosongkan agar mengikuti judul.'}>
          <Input id="slug" maxLength={PAGE_LIMITS.slug} value={form.slug} aria-invalid={!!errors.slug} onChange={(e) => set('slug', e.target.value)} /></Field></Side>
      </div>
    </div>
  </FormPage>
}

/** The Markdown body: buttons that insert the marks, so staff need not know them, and a preview as the store shows it. */
function BodyField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const [preview, setPreview] = useState(false)
  const [uploading, setUploading] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)

  /** Puts `text` in place of the selection and selects `[from, to]` of it. */
  function put(start: number, end: number, text: string, from: number, to: number) {
    onChange(value.slice(0, start) + text + value.slice(end))
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(start + from, start + to) })
  }
  function wrap(before: string, after: string, sample: string) {
    const { selectionStart: start, selectionEnd: end } = area.current!
    const text = value.slice(start, end) || sample
    put(start, end, before + text + after, before.length, before.length + text.length)
  }
  /** Starts every selected line with a mark. */
  function lines(mark: (index: number) => string) {
    const { selectionStart, selectionEnd } = area.current!
    const start = value.lastIndexOf('\n', selectionStart - 1) + 1
    const next = value.indexOf('\n', selectionEnd)
    const end = next === -1 ? value.length : next
    const text = value.slice(start, end).split('\n').map((line, i) => mark(i) + line).join('\n')
    put(start, end, text, text.length, text.length)
  }
  async function addImage(chosen: File | undefined) {
    if (!chosen) return
    const at = area.current?.selectionEnd ?? value.length
    setUploading(true)
    try {
      const key = await uploadImage(chosen)
      const text = `${at && !value.slice(0, at).endsWith('\n\n') ? '\n\n' : ''}![Gambar](/media/${key})\n\n`
      const alt = text.indexOf('[') + 1
      put(at, at, text, alt, alt + 'Gambar'.length)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengunggah gambar.') } finally {
      setUploading(false)
      if (file.current) file.current.value = ''
    }
  }

  const tools = [
    { label: 'Subjudul', icon: Heading2, run: () => lines(() => '## ') }, { label: 'Tebal', icon: Bold, run: () => wrap('**', '**', 'teks tebal') },
    { label: 'Daftar', icon: List, run: () => lines(() => '- ') }, { label: 'Daftar bernomor', icon: ListOrdered, run: () => lines((i) => `${i + 1}. `) },
    { label: 'Link', icon: LinkIcon, run: () => wrap('[', '](/produk)', 'teks link') },
  ]
  return <div className="space-y-1.5">
    <label htmlFor="body" className="text-sm font-medium">Isi</label>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex" role="toolbar" aria-label="Format teks">
        {tools.map((t) => <Button key={t.label} type="button" variant="ghost" size="icon" className="size-8" title={t.label} aria-label={t.label} disabled={preview || uploading} onClick={t.run}><t.icon /></Button>)}
        <Button type="button" variant="ghost" size="icon" className="size-8" title="Gambar" aria-label="Gambar" disabled={preview || uploading} onClick={() => file.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}</Button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void addImage(e.target.files?.[0])} />
      </div>
      <Tabs value={preview ? 'preview' : 'write'} onValueChange={(v) => setPreview(v === 'preview')}>
        <TabsList><TabsTrigger value="write">Tulis</TabsTrigger><TabsTrigger value="preview">Pratinjau</TabsTrigger></TabsList>
      </Tabs>
    </div>
    {preview ? <div className="min-h-96 rounded-md border p-4 text-sm"><Suspense fallback={<p className="text-muted-foreground">Memuat pratinjau…</p>}><PagePreview source={value} /></Suspense></div>
      : <Textarea ref={area} id="body" className="min-h-96 resize-y leading-relaxed" maxLength={PAGE_LIMITS.body} readOnly={uploading} value={value} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} />}
    {error ? <p id="body-error" className="text-xs text-destructive">{error}</p>
      : <p className="text-xs text-muted-foreground">Baris kosong memisahkan paragraf. Link ke halaman toko cukup ditulis /produk atau /halaman/nama-halaman.</p>}
  </div>
}

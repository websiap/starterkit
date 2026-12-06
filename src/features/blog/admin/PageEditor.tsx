/** @jsxImportSource react */
// The page editor: the post editor's flow (stale-write alert, slug-change warning, unsaved warning) without dates,
// category, tags, or cover. Pages publish now or go back to draft.
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Eye } from 'lucide-react'
import { toast } from 'sonner'
import { LIMITS, slugify, type FieldErrors } from '@/features/blog/contract'
import { MENU_ORDER_MAX, type Page, type PageInput } from '@/features/blog/pages/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { FormPage, type FormAction } from '@/ui/FormPage'
import Missing from '@/ui/Missing'
import { request, RequestError } from '@/ui/shared'
import { BodyField } from './BodyField'
import { Field, fieldsOf, StateBadge } from './shared'

type Form = Omit<PageInput, 'menu_order'> & { menu_order: string }

const EMPTY: Form = { title: '', slug: '', body: '', menu_order: '' }
const formOf = (page: Page): Form => ({ title: page.title, slug: page.slug, body: page.body, menu_order: page.menu_order === null ? '' : String(page.menu_order) })
const inputOf = (form: Form): PageInput => ({ ...form, menu_order: form.menu_order.trim() === '' ? null : Number(form.menu_order) })

/** `/admin/pages/new` and `/admin/pages/:id/edit`. */
export default function PageRoute() {
  const { id } = useParams()
  return id ? <ExistingPage key={id} id={id} /> : <PageEditor key="new" />
}

function ExistingPage({ id }: { id: string }) {
  const { data, error } = useQuery<Page>({ queryKey: [`/api/admin/pages/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  if (error) return error instanceof RequestError && (error.status === 404 || error.status === 400) ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return data ? <PageEditor page={data} /> : <p role="status" className="text-sm text-muted-foreground">Memuat halaman…</p>
}

function PageEditor({ page: initial }: { page?: Page }) {
  const navigate = useNavigate()
  const [page, setPage] = useState(initial)
  const [form, setForm] = useState<Form>(initial ? formOf(initial) : EMPTY)
  const [baseline, setBaseline] = useState<Form>(form)
  const [fields, setFields] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<Page | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }))

  function accept(saved: Page) {
    const next = formOf(saved)
    setPage(saved); setForm(next); setBaseline(next); setFields({}); setConflict(null)
  }

  async function run(action: string, leave: (go: () => void) => void) {
    if (page?.status === 'published' && form.slug !== page.slug &&
        !window.confirm(`Alamat halaman berubah dari /${page.slug} ke /${form.slug || '…'}. Tautan ke alamat lama akan menampilkan 404. Lanjutkan?`)) return
    setBusy(true); setError('')
    try {
      let saved = page && !dirty ? page
        : page ? await request<Page>(`/api/admin/pages/${page.id}`, 'PUT', { ...inputOf(form), updated_at: page.updated_at })
        : await request<Page>('/api/admin/pages', 'POST', inputOf(form))
      if (action === 'publish' || action === 'unpublish') saved = await request<Page>(`/api/admin/pages/${saved.id}/${action}`, 'POST', { updated_at: saved.updated_at })
      accept(saved)
      toast.success(saved.state === 'published' ? 'Tersimpan dan terbit.' : 'Draf tersimpan.')
      if (!page) leave(() => void navigate(`/admin/pages/${saved.id}/edit`, { replace: true }))
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) setConflict((failure.data as { current: Page }).current)
      else { setFields(fieldsOf(failure)); setError(failure instanceof Error ? failure.message : 'Gagal menyimpan halaman.') }
    } finally {
      setBusy(false)
    }
  }

  const actions: FormAction[] = !page || page.status === 'draft'
    ? [{ id: 'publish', label: 'Terbitkan', primary: true }, { id: 'save', label: 'Simpan draf', secondary: true }]
    : [{ id: 'save', label: 'Simpan', primary: true }, { id: 'unpublish', label: 'Batalkan terbit (jadikan draf)' }]

  return <FormPage title={page ? 'Sunting halaman' : 'Halaman baru'} back={{ to: '/admin/pages', label: 'Semua halaman' }}
    dirty={dirty} busy={busy} actions={actions} onAction={(id, leave) => void run(id, leave)}
    status={<>{page && <StateBadge state={page.state} />}{dirty && <span className="text-amber-700 dark:text-amber-400">Ada perubahan belum disimpan</span>}</>}>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {conflict && <Alert variant="destructive" role="alert"><AlertDescription className="flex flex-wrap items-center gap-3">
      Halaman ini sudah diubah di tempat lain sejak dibuka. Isian Anda masih di sini; salin bagian yang perlu, lalu muat versi terbaru.
      <Button type="button" size="sm" variant="outline" onClick={() => accept(conflict)}>Muat versi terbaru</Button>
    </AlertDescription></Alert>}
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="min-w-0"><CardContent className="space-y-6">
        <Field id="title" label="Judul" error={fields.title}>
          <Input id="title" autoFocus={!page} className="h-12 text-lg" maxLength={LIMITS.title} value={form.title} disabled={busy} onChange={(event) => set('title', event.target.value)} />
        </Field>
        <BodyField value={form.body} onChange={(body) => set('body', body)} error={fields.body} busy={busy} />
      </CardContent></Card>
      <aside className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Pengaturan</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <Field id="slug" label="Alamat" error={fields.slug} hint={<>/{form.slug || slugify(form.title) || '…'}{!form.slug && ' (dari judul; dibuat unik saat disimpan)'}{page?.status === 'published' && form.slug !== page.slug && <span className="block text-amber-700 dark:text-amber-400">Alamat lama akan menampilkan 404.</span>}</>}>
              <Input id="slug" maxLength={LIMITS.slug} value={form.slug} disabled={busy} placeholder={slugify(form.title) || 'dari judul'} onChange={(event) => set('slug', event.target.value)} />
            </Field>
            <Field id="menu_order" label="Urutan di menu" error={fields.menu_order} hint="Kosongkan agar tidak tampil di menu. Angka kecil tampil lebih dulu.">
              <Input id="menu_order" type="number" min={0} max={MENU_ORDER_MAX} step={1} inputMode="numeric" value={form.menu_order} disabled={busy} onChange={(event) => set('menu_order', event.target.value)} />
            </Field>
            {page && <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" asChild><a href={`/pratinjau/halaman/${page.id}`} target="_blank" rel="noreferrer"><Eye />Pratinjau</a></Button>
              {page.state === 'published' && <Button type="button" variant="outline" size="sm" asChild><a href={`/${page.slug}`} target="_blank" rel="noreferrer"><ExternalLink />Lihat di situs</a></Button>}
            </div>}
          </CardContent>
        </Card>
      </aside>
    </div>
  </FormPage>
}

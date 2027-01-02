/** @jsxImportSource react */
// The generated editor: the active definition chooses a control per field. Field errors show at their inputs, and a
// rejected or stale save keeps what the editor typed.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { isShown, leaves, publicData, singularOf, valueAt, type ContentType, type Definition } from '@/features/cms/content-types/contract'
import { slugify, type Entry, type FieldErrors } from '@/features/cms/entries/contract'
import Missing from '@/ui/Missing'
import type { Binding } from '@/features/cms/templates/contract'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { FieldControl, Row } from './FieldControl'
import { EntryPicker } from './pickers'
import { SearchCard, roughText, type SearchForm } from './SearchCard'
import { StatusBadge, deleteMessage, entryPath, when } from './shared'
import { useAdvanced, useTimeZone } from '../NavSync'
import { dataValues, formValues, type Value } from './values'

type Form = { slug: string; parent: number | null; values: Record<string, Value>; seo: SearchForm }

/** /admin/types/:id/new */
export function NewEntry() {
  const { id = '' } = useParams()
  const { data: type, error } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${id}`] })
  if (error) return <Missing />
  return type ? <Editor key="new" type={type} /> : <Loading />
}

/** /admin/types/:id/entries/:entry */
export default function EditEntry() {
  const { id = '', entry: entryId = '' } = useParams()
  const { data: entry, error } = useQuery<Entry>({ queryKey: [`/api/admin/entries/${entryId}`], gcTime: 0, refetchOnWindowFocus: false })
  const { data: type } = useQuery<ContentType>({ queryKey: [`/api/admin/types/${entry?.type}`], enabled: !!entry })
  if (error || (entry && entry.type !== id)) return <Missing />
  return entry && type ? <Editor key={entry.id} type={type} initial={entry} /> : <Loading />
}

const Loading = () => <p role="status" className="text-sm text-muted-foreground">Memuat…</p>

function formOf(definition: Definition, entry?: Entry): Form {
  const seo = entry?.draft.seo
  return {
    slug: entry?.draft.slug ?? '', parent: entry?.draft.parent ?? null, values: formValues(definition.fields, entry?.draft.data ?? {}, !entry),
    seo: { description: seo?.description ?? '', image: seo?.image ?? null, hidden: seo?.hidden ?? false },
  }
}

/** A write that met a newer version: what is stored now, and the same write again over it, when that makes sense. */
type Conflict = { current: Entry; over?: () => void }

function Editor({ type, initial }: { type: ContentType; initial?: Entry }) {
  const { definition } = type
  const [entry, setEntry] = useState(initial)
  const [form, setForm] = useState<Form>(() => formOf(definition, initial))
  const [baseline, setBaseline] = useState<Form>(form)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [noPage, setNoPage] = useState(false)
  const advanced = useAdvanced()
  const zone = useTimeZone()
  /** Counts the times the form was filled from the server: editors that read their value once start again. */
  const [loads, setLoads] = useState(0)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()
  const { data: bindings } = useQuery<Binding[]>({ queryKey: ['/api/admin/bindings'] })
  const hasPage = !!bindings?.some(binding => binding.type === type.id && binding.view === 'detail')
  const { data: live } = useQuery<{ url: string | null }>({
    queryKey: [`/api/admin/entries/${entry?.id}/address`, entry?.publishedRevision, entry?.updatedAt], enabled: !!entry && entry.publishedRevision !== null, gcTime: 0,
  })

  // After a rejected write, the first field it marked takes the focus (once the form is enabled again).
  const toError = useRef(false)
  useEffect(() => {
    if (busy || !toError.current) return
    toError.current = false
    document.querySelector<HTMLElement>('form :is([aria-invalid="true"], [data-invalid])')?.focus()
  }, [busy, errors])

  function applied(saved: Entry) {
    const next = formOf(definition, saved)
    setEntry(saved); setForm(next); setBaseline(next); setErrors({}); setMessage(''); setConflict(null); setLoads(count => count + 1)
  }

  /** Runs a write; field errors and conflicts keep the form as typed. Returns what was stored, or null. */
  async function run(write: () => Promise<Entry>, done: (saved: Entry) => void | Promise<void>, over?: (current: Entry) => void): Promise<Entry | null> {
    if (busy) return null
    setBusy(true); setMessage(''); setConflict(null)
    try {
      const saved = await write()
      applied(saved)
      await done(saved)
      return saved
    } catch (error) {
      if (!(error instanceof RequestError)) { setMessage('Permintaan gagal. Coba lagi.'); return null }
      const data = error.data as { fields?: FieldErrors; current?: Entry }
      if (data.current) { const current = data.current; setConflict({ current, over: over && (() => over(current)) }) }
      else { toError.current = true; setErrors(data.fields ?? {}); setMessage(error.message) }
      return null
    } finally { setBusy(false) }
  }

  const body = () => ({ slug: form.slug.trim(), parent: form.parent, data: dataValues(definition.fields, form.values), seo: form.seo })

  /** "Simpan draf" and "Terbitkan". `expected` is the version this write may replace. */
  function write(publish: boolean, expected = entry?.revision): Promise<Entry | null> {
    const id = entry?.id
    return run(
      () => id === undefined
        ? request<Entry>(`/api/admin/types/${type.id}/entries`, 'POST', { ...body(), publish })
        : request<Entry>(`/api/admin/entries/${id}${publish ? '/publish' : ''}`, publish ? 'POST' : 'PUT', { expectedRevision: expected, ...body() }),
      async saved => {
        toast.success(publish ? (hasPage ? 'Terbit. Sudah bisa dilihat di situs.' : 'Terbit.') : 'Draf tersimpan. Situs tidak berubah.')
        if (id !== undefined) return
        bypass.current = true
        await navigate(entryPath(saved), { replace: true })
      },
      current => void write(publish, current.revision),
    )
  }

  async function preview() {
    if (!hasPage) { setNoPage(true); return }
    // The tab is opened before saving: a browser blocks one opened after a wait.
    const tab = window.open('', '_blank')
    const saved = !entry || dirty ? await write(false) : entry
    if (!saved) { tab?.close(); return }
    if (!tab) { toast.error('Izinkan jendela baru di browser untuk membuka pratinjau.'); return }
    tab.opener = null
    tab.location.replace(`/api/admin/entries/${saved.id}/preview`)
  }

  const act = (path: string, extra: Record<string, unknown>, notice: string) => {
    if (!entry) return
    void run(() => request<Entry & { leftOut?: string[] }>(`/api/admin/entries/${entry.id}/${path}`, 'POST', { expectedRevision: entry.revision, ...extra }), saved => {
      // A restored version can hold values the content type no longer has room for.
      const { leftOut } = saved as Entry & { leftOut?: string[] }
      if (leftOut?.length) toast.warning(`${notice} Tidak ikut dikembalikan: ${leftOut.join(', ')}.`, { duration: 10_000 })
      else toast.success(notice)
    })
  }
  async function remove() {
    if (!entry) return
    setBusy(true); setMessage('')
    try {
      await request(`/api/admin/entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
      bypass.current = true
      toast.success(`${definition.label} dihapus.`)
      await navigate(`/admin/types/${type.id}`)
    } catch (error) {
      const current = error instanceof RequestError ? (error.data as { current?: Entry }).current : undefined
      if (current) setConflict({ current })
      else setMessage(deleteMessage(error))
    } finally { setBusy(false) }
  }

  const title = form.values[definition.titleField]
  const heading = (entry && ((typeof title === 'string' && title) || entry.draft.slug)) || (definition.singular ? `Tambah ${definition.singular}` : `${definition.label} baru`)
  /** What the form shows now; a hidden field keeps what was typed into it. */
  const visible = definition.fields.filter(field => isShown(field, form.values))
  const suggested = typeof title === 'string' ? slugify(title) : ''
  // What a search engine takes when the owner writes nothing: the first public text.
  const fallback = roughText(leaves(definition, publicData(definition, form.values)).flatMap(({ field, name, value }) =>
    name !== definition.titleField && ['text', 'textarea', 'markdown'].includes(field.type) && typeof value === 'string' && value ? [value] : [])[0] ?? '')
  /** An error clears when its field is edited. */
  function edit(next: Form, field: string, also: string[] = []) {
    setForm(next)
    // An empty address is taken from the title, so editing the title answers an address error too.
    const cleared = [field, ...also, ...(field === definition.titleField && !next.slug ? ['slug'] : [])]
    if (!cleared.some(name => errors[name])) return
    const rest = Object.fromEntries(Object.entries(errors).filter(([name]) => !cleared.includes(name)))
    setErrors(rest)
    if (!Object.keys(rest).length) setMessage('')
  }
  const set = (name: string, value: Value) => {
    const values = { ...form.values, [name]: value }
    // In groups and rows, the errors of what changed go with it; a row that moved takes none along.
    const changed = Object.keys(errors).filter(path => path.startsWith(`${name}.`) && JSON.stringify(valueAt(form.values, path)) !== JSON.stringify(valueAt(values, path)))
    edit({ ...form, values }, name, changed)
  }
  const theirs = conflict?.current.draft.createdBy ?? 'Orang lain'

  return <>
    <div className="mb-4">
      <p className="mb-2 text-sm"><Link className="text-muted-foreground hover:underline" to={`/admin/types/${type.id}`}>← {definition.label}</Link></p>
      <h1 className="text-3xl font-semibold tracking-tight break-words">{heading}</h1>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
        {entry && <StatusBadge status={entry.status} />}
        {dirty ? 'Ada perubahan yang belum disimpan.' : entry ? `Disimpan ${when(entry.draft.createdAt, zone)}${entry.draft.createdBy ? ` oleh ${entry.draft.createdBy}` : ''}.` : 'Belum disimpan.'}
      </p>
    </div>

    {message && <Alert variant="destructive" className="mb-4" role="alert"><AlertDescription>
      <p>{message}</p>
      {errors.data && <p>{errors.data}</p>}
    </AlertDescription></Alert>}

    <form onSubmit={(event: FormEvent) => { event.preventDefault(); void write(false) }} noValidate>
      <div className="sticky top-14 z-10 -mx-1 mb-4 flex flex-wrap items-center gap-2 bg-background px-1 py-2">
        {/* First in the form, so that Enter in a field saves a draft and never publishes. */}
        <Button type="submit" variant="outline" className="order-2" disabled={busy}>Simpan draf</Button>
        <Button type="button" className="order-1" disabled={busy || (!dirty && entry?.status === 'published')} onClick={() => void write(true)}>{busy ? 'Memproses…' : 'Terbitkan'}</Button>
        <Button type="button" variant="outline" className="order-3" disabled={busy || !bindings} onClick={() => void preview()}>Pratinjau</Button>
        {live?.url && entry?.publishedRevision !== null && <Button variant="ghost" className="order-4" asChild><a href={live.url} target="_blank" rel="noreferrer">Lihat di situs</a></Button>}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0"><CardContent className="space-y-6">
          {visible.map(field => <FieldControl key={`${field.name} ${loads}`} field={field} value={form.values[field.name] ?? null} errors={errors} disabled={busy} onChange={value => set(field.name, value)} />)}
          {Object.entries(errors).filter(([name]) => !visible.some(field => field.name === name || name.startsWith(`${field.name}.`)) && !['slug', 'parent', 'data', 'seo'].includes(name)).map(([name, error]) => <p key={name} className="text-sm text-destructive">{error}</p>)}
        </CardContent></Card>
        <aside className="space-y-6">
          <Card><CardHeader><CardTitle>Alamat</CardTitle></CardHeader><CardContent className="space-y-4">
            <Row id="slug" label="Alamat halaman" error={errors.slug} hint="Huruf kecil, angka, dan tanda hubung. Kosongkan untuk memakai saran dari judul.">
              <Input id="slug" value={form.slug} placeholder={suggested} maxLength={160} disabled={busy} aria-invalid={!!errors.slug} onChange={event => edit({ ...form, slug: event.target.value }, 'slug')} />
            </Row>
            {definition.hierarchical && <Row id="parent" label="Induk" error={errors.parent} hint="Kosongkan untuk halaman di tingkat atas.">
              <EntryPicker id="parent" typeId={type.id} value={form.parent} exclude={entry?.id} invalid={!!errors.parent} disabled={busy} onChange={parent => edit({ ...form, parent }, 'parent')} />
            </Row>}
          </CardContent></Card>
          {hasPage && <SearchCard key={loads} value={form.seo} title={typeof title === 'string' ? title : ''} error={errors.seo} disabled={busy}
            address={window.location.host + (live?.url ?? '')} fallback={fallback} onChange={seo => edit({ ...form, seo }, 'seo')} />}
          {entry && <Card><CardHeader><CardTitle>Riwayat</CardTitle></CardHeader><CardContent>
            <ol className="max-h-80 space-y-2 overflow-y-auto text-sm">
              {entry.history.map(revision => <li key={revision.revision} className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{when(revision.createdAt, zone)}{advanced && ` · revisi ${revision.revision}`}{revision.revision === entry.revision && ' · draf'}{revision.revision === entry.publishedRevision && ' · terbit'}</p>
                  <p className="text-xs text-muted-foreground">{ACTION[revision.action]}{revision.createdBy && ` oleh ${revision.createdBy}`}</p>
                </div>
                {revision.revision !== entry.revision && <Button type="button" variant="ghost" size="sm" disabled={busy || dirty} aria-label={`Kembalikan versi ${when(revision.createdAt, zone)}`} onClick={() => act('restore', { revision: revision.revision }, `Versi ${when(revision.createdAt, zone)} dikembalikan sebagai draf.`)}>Kembalikan</Button>}
              </li>)}
            </ol>
          </CardContent></Card>}
          {entry && <Card><CardContent className="flex flex-wrap gap-2">
            {entry.publishedRevision !== null && <Button type="button" variant="outline" size="sm" disabled={busy || dirty} onClick={() => act('unpublish', {}, 'Tidak lagi tampil di situs. Draf tetap ada.')}>Tarik dari situs</Button>}
            <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => setRemoving(true)}>Hapus {singularOf(definition)}</Button>
          </CardContent></Card>}
        </aside>
      </div>
    </form>

    <Dialog open={conflict !== null} onOpenChange={open => { if (!open) setConflict(null) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{definition.label} ini baru saja diubah orang lain</DialogTitle>
          <DialogDescription>
            {conflict && `${theirs} menyimpan perubahan pada ${when(conflict.current.updatedAt, zone)}. `}
            {conflict?.over ? 'Perubahan Anda belum disimpan. “Simpan versi saya” menggantikan versi mereka, yang tetap ada di riwayat. “Pakai versi mereka” membuang isian Anda.' : '“Pakai versi mereka” memuat versi itu dan membuang isian yang belum Anda simpan.'}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setConflict(null)}>Kembali mengedit</Button>
          <Button type="button" variant="outline" onClick={() => { if (conflict) applied(conflict.current) }}>Pakai versi mereka</Button>
          {conflict?.over && <Button type="button" onClick={conflict.over}>Simpan versi saya</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <AlertDialog open={removing} onOpenChange={setRemoving}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus “{heading}”?</AlertDialogTitle>
          <AlertDialogDescription>{definition.singular ? `${definition.singular[0]!.toUpperCase()}${definition.singular.slice(1)}` : definition.label} ini dan seluruh riwayatnya hilang permanen.{entry && entry.publishedRevision !== null && ' Halamannya tidak bisa lagi dibuka pengunjung.'}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void remove()}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <Dialog open={noPage} onOpenChange={setNoPage}>
      <DialogContent>
        <DialogHeader><DialogTitle>Pratinjau belum tersedia</DialogTitle><DialogDescription>Jenis konten ini belum punya halaman di situs.</DialogDescription></DialogHeader>
        <DialogFooter><Button type="button" onClick={() => setNoPage(false)}>Mengerti</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

const ACTION = { save: 'Disimpan', restore: 'Dikembalikan', clear: 'Tautan ke konten lain dikosongkan', migrate: 'Disesuaikan sistem' } as const

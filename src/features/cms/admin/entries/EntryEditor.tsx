/** @jsxImportSource react */
// The generated editor: the active definition chooses a control per field. Field errors show at their inputs, and a
// rejected or stale save keeps what the editor typed.
import { Suspense, lazy, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { maxLengthOf, type ContentType, type Definition, type Field } from '@/features/cms/content-types/contract'
import { slugify, type Entry, type FieldErrors } from '@/features/cms/entries/contract'
import Missing from '@/ui/Missing'
import { RequestError, date, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { EntryPicker, ImagePicker } from './pickers'
import { StatusBadge, deleteMessage, entryPath } from './shared'

// The visual editor is large: only an entry screen with a Markdown field downloads it.
const MarkdownEditor = lazy(() => import('./MarkdownEditor'))

type Value = string | boolean | number | null
type Form = { slug: string; parent: number | null; values: Record<string, Value> }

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

const Loading = () => <p role="status" className="text-sm text-muted-foreground">Memuat entri…</p>

function formOf(definition: Definition, entry?: Entry): Form {
  const values: Record<string, Value> = {}
  for (const field of definition.fields) {
    const stored = entry?.draft.data[field.name]
    const fallback = entry ? undefined : 'default' in field ? field.default : undefined
    const value = stored ?? fallback
    values[field.name] = field.type === 'boolean' ? value === true
      : field.type === 'relation' || field.type === 'image' ? (value as number | undefined) ?? null
      : value === undefined ? '' : String(value)
  }
  return { slug: entry?.draft.slug ?? '', parent: entry?.draft.parent ?? null, values }
}

/** What the API takes: empty values left out, whole numbers as numbers (anything else is sent as typed, for the server to reject). */
function dataOf(definition: Definition, values: Record<string, Value>): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const field of definition.fields) {
    const value = values[field.name]
    if (value === '' || value === null || value === undefined) continue
    data[field.name] = field.type === 'integer' && typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : value
  }
  return data
}

function Editor({ type, initial }: { type: ContentType; initial?: Entry }) {
  const { definition } = type
  const [entry, setEntry] = useState(initial)
  const [form, setForm] = useState<Form>(() => formOf(definition, initial))
  const [baseline, setBaseline] = useState<Form>(form)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState<Entry | null>(null)
  const [busy, setBusy] = useState(false)
  /** Counts the times the form was filled from the server: editors that read their value once start again. */
  const [loads, setLoads] = useState(0)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()

  function applied(saved: Entry) {
    const next = formOf(definition, saved)
    setEntry(saved); setForm(next); setBaseline(next); setErrors({}); setMessage(''); setConflict(null); setLoads(count => count + 1)
  }

  /** Runs a write; field errors and conflicts keep the form as typed. */
  async function run(write: () => Promise<Entry>, done: (saved: Entry) => void | Promise<void>) {
    if (busy) return
    setBusy(true); setMessage('')
    try { const saved = await write(); applied(saved); await done(saved) }
    catch (error) {
      if (!(error instanceof RequestError)) { setMessage('Permintaan gagal. Coba lagi.'); return }
      const data = error.data as { fields?: FieldErrors; current?: Entry }
      setErrors(data.fields ?? {})
      setMessage(error.message)
      if (data.current) setConflict(data.current)
    } finally { setBusy(false) }
  }

  const body = () => ({ slug: form.slug.trim(), parent: form.parent, data: dataOf(definition, form.values) })
  function save(event: FormEvent) {
    event.preventDefault()
    if (!entry) {
      void run(() => request<Entry>(`/api/admin/types/${type.id}/entries`, 'POST', body()), async saved => {
        bypass.current = true
        toast.success('Draf dibuat.')
        await navigate(entryPath(saved), { replace: true })
      })
    } else {
      void run(() => request<Entry>(`/api/admin/entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, ...body() }), () => { toast.success('Draf tersimpan. Situs publik belum berubah.') })
    }
  }
  const act = (path: string, extra: Record<string, unknown>, notice: string) => {
    if (!entry) return
    void run(() => request<Entry>(`/api/admin/entries/${entry.id}/${path}`, 'POST', { expectedRevision: entry.revision, ...extra }), () => { toast.success(notice) })
  }
  async function remove() {
    if (!entry || !window.confirm('Hapus entri ini beserta semua revisinya?')) return
    setBusy(true)
    try {
      await request(`/api/admin/entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
      bypass.current = true
      toast.success('Entri dihapus.')
      await navigate(`/admin/types/${type.id}`)
    } catch (error) { setMessage(deleteMessage(error)); if (error instanceof RequestError) { const current = (error.data as { current?: Entry }).current; if (current) setConflict(current) } }
    finally { setBusy(false) }
  }

  const title = form.values[definition.titleField]
  const suggested = typeof title === 'string' ? slugify(title) : ''
  const set = (name: string, value: Value) => setForm(current => ({ ...current, values: { ...current.values, [name]: value } }))

  return <>
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground"><Link className="hover:underline" to={`/admin/types/${type.id}`}>{definition.label.toUpperCase()}</Link> / {entry ? `#${entry.id}` : 'BARU'}</p>
        <h1 className="text-3xl font-semibold tracking-tight">{entry ? (typeof title === 'string' && title) || entry.draft.slug : `${definition.label} baru`}</h1>
        {entry && <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><StatusBadge status={entry.status} /> Draf revisi {entry.revision}{entry.publishedRevision !== null && ` · terbit revisi ${entry.publishedRevision}`}</p>}
      </div>
      <Button variant="ghost" asChild><Link to={`/admin/types/${type.id}`}>← Semua {definition.label.toLowerCase()}</Link></Button>
    </div>

    {message && <Alert variant="destructive" className="mb-4" role="alert"><AlertDescription>
      <p>{message}</p>
      {errors.data && <p>{errors.data}</p>}
      {conflict && <div className="mt-3 space-y-2">
        <p>Versi terbaru: draf revisi {conflict.revision}{conflict.draft.createdBy && ` oleh ${conflict.draft.createdBy}`}, {date.format(new Date(conflict.updatedAt))}. Isianmu masih ada di form.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { setEntry(conflict); setConflict(null); setMessage('') }}>Pakai isianku di atas versi terbaru</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => applied(conflict)}>Buang isianku, muat versi terbaru</Button>
        </div>
      </div>}
    </AlertDescription></Alert>}

    <form className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]" onSubmit={save} noValidate>
      <Card className="min-w-0"><CardContent className="space-y-6">
        {definition.fields.map(field => <FieldControl key={`${field.name} ${loads}`} field={field} value={form.values[field.name] ?? null} error={errors[field.name]} disabled={busy} onChange={value => set(field.name, value)} />)}
        {Object.entries(errors).filter(([name]) => !definition.fields.some(field => field.name === name) && !['slug', 'parent', 'data'].includes(name)).map(([name, error]) => <p key={name} className="text-sm text-destructive">{error}</p>)}
      </CardContent></Card>
      <aside className="space-y-6">
        <Card><CardHeader><CardTitle>Alamat</CardTitle></CardHeader><CardContent className="space-y-4">
          <Row id="slug" label="Slug" error={errors.slug} hint="Huruf kecil, angka, dan tanda hubung. Kosongkan untuk memakai saran dari judul.">
            <Input id="slug" value={form.slug} placeholder={suggested} maxLength={160} disabled={busy} aria-invalid={!!errors.slug} onChange={event => setForm({ ...form, slug: event.target.value })} />
          </Row>
          {definition.hierarchical && <Row id="parent" label="Induk" error={errors.parent} hint="Kosongkan untuk entri di tingkat atas.">
            <EntryPicker id="parent" typeId={type.id} value={form.parent} exclude={entry?.id} invalid={!!errors.parent} disabled={busy} onChange={parent => setForm({ ...form, parent })} />
          </Row>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Publikasi</CardTitle></CardHeader><CardContent className="space-y-3">
          <Button className="w-full" type="submit" disabled={busy}>{busy ? 'Memproses…' : entry ? 'Simpan draf' : 'Buat draf'}</Button>
          {entry && <Button className="w-full" type="button" variant="secondary" disabled={busy || dirty || entry.status === 'published'} onClick={() => act('publish', {}, 'Revisi ini sekarang tampil di situs.')}>Terbitkan revisi {entry.revision}</Button>}
          {entry && entry.publishedRevision !== null && <Button className="w-full" type="button" variant="outline" disabled={busy || dirty} onClick={() => act('unpublish', {}, 'Entri ditarik dari situs. Draf tetap ada.')}>Tarik dari situs</Button>}
          {dirty && <p className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan. Simpan draf sebelum menerbitkan.</p>}
          {entry && <Button className="w-full" type="button" variant="ghost" disabled={busy} onClick={() => void remove()}>Hapus entri</Button>}
        </CardContent></Card>
        {entry && <Card><CardHeader><CardTitle>Riwayat</CardTitle></CardHeader><CardContent>
          <ol className="space-y-2 text-sm">
            {entry.history.map(revision => <li key={revision.revision} className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium">Revisi {revision.revision}{revision.revision === entry.revision && ' · draf'}{revision.revision === entry.publishedRevision && ' · terbit'}</p>
                <p className="text-xs text-muted-foreground">{ACTION[revision.action]} · skema v{revision.schemaVersion} · {date.format(new Date(revision.createdAt))}{revision.createdBy && ` · ${revision.createdBy}`}</p>
              </div>
              {revision.revision !== entry.revision && <Button type="button" variant="ghost" size="sm" disabled={busy || dirty} onClick={() => act('restore', { revision: revision.revision }, `Revisi ${revision.revision} dipulihkan sebagai draf baru.`)}>Pulihkan</Button>}
            </li>)}
          </ol>
        </CardContent></Card>}
      </aside>
    </form>
  </>
}

const ACTION = { save: 'Disimpan', restore: 'Dipulihkan', clear: 'Relasi dikosongkan', migrate: 'Dimigrasi' } as const

function Row({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2">
    <Label htmlFor={id} id={`${id}-label`}>{label}</Label>
    {children}
    {error ? <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive'

/** The control for one field type. */
function FieldControl({ field, value, error, disabled, onChange }: { field: Field; value: Value; error?: string; disabled: boolean; onChange: (value: Value) => void }) {
  const id = `field-${field.name}`
  const label = <>{field.label}{field.required && <span className="text-destructive"> *</span>}{!field.public && <span className="ml-2 text-xs font-normal text-muted-foreground">privat</span>}</>
  const common = { id, disabled, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-error` : undefined }
  const text = typeof value === 'string' ? value : ''
  switch (field.type) {
    case 'text':
      return <Row id={id} label={label} error={error} hint={`Paling panjang ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`}><Input {...common} value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'textarea':
      return <Row id={id} label={label} error={error} hint={`${text.length.toLocaleString('id-ID')} / ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`}>
        <Textarea {...common} className="min-h-28" value={text} onChange={event => onChange(event.target.value)} />
      </Row>
    case 'markdown':
      return <Row id={id} label={label} error={error} hint={`${text.length.toLocaleString('id-ID')} / ${maxLengthOf(field).toLocaleString('id-ID')} karakter.`}>
        <Suspense fallback={<div role="status" className="min-h-64 rounded-md border border-input p-3 text-sm text-muted-foreground">Memuat editor…</div>}>
          <MarkdownEditor id={id} value={text} disabled={disabled} invalid={!!error} describedBy={common['aria-describedby']} onChange={onChange} />
        </Suspense>
      </Row>
    case 'integer':
      return <Row id={id} label={label} error={error} hint={[field.min !== undefined && `min ${field.min.toLocaleString('id-ID')}`, field.max !== undefined && `maks ${field.max.toLocaleString('id-ID')}`].filter(Boolean).join(', ') || 'Bilangan bulat.'}>
        <Input {...common} inputMode="numeric" value={text} onChange={event => onChange(event.target.value)} />
      </Row>
    case 'boolean':
      return <div className="space-y-2">
        <div className="flex items-center gap-3"><Switch {...common} checked={value === true} onCheckedChange={checked => onChange(checked)} /><Label htmlFor={id}>{label}</Label></div>
        {error && <p className="text-sm text-destructive" id={`${id}-error`}>{error}</p>}
      </div>
    case 'date':
      return <Row id={id} label={label} error={error}><Input {...common} type="date" value={text} onChange={event => onChange(event.target.value)} /></Row>
    case 'select':
      return <Row id={id} label={label} error={error}>
        <select {...common} className={selectClass} value={text} onChange={event => onChange(event.target.value)}>
          <option value="">{field.required ? 'Pilih…' : '(kosong)'}</option>
          {field.options.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </Row>
    case 'relation':
      return <Row id={id} label={label} error={error}><EntryPicker id={id} typeId={field.target} value={typeof value === 'number' ? value : null} invalid={!!error} disabled={disabled} onChange={onChange} /></Row>
    case 'image':
      return <Row id={id} label={label} error={error}><ImagePicker id={id} value={typeof value === 'number' ? value : null} invalid={!!error} disabled={disabled} onChange={onChange} /></Row>
  }
}


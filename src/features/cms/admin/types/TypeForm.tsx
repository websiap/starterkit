/** @jsxImportSource react */
// The type form (SPEC §7.6). Nothing is written while editing: "Simpan" first asks the server what would happen, shows
// it in plain words, and saves only what was shown.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { isShown, singularOf, type ContentTypeSummary, type Definition, type DefinitionError, type FieldType } from '@/features/cms/content-types/contract'
import { EXAMPLES, KINDS, type TypeInfo, type TypePlan } from '@/features/cms/content-types/form'
import { FieldControl, type Value } from '@/features/cms/admin/entries/EntryEditor'
import Missing from '@/ui/Missing'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Check, FieldCard, Setting } from './FieldCard'
import { addRow, definitionOf, draftErrors, draftOf, newRow, type Draft, type Row } from './draft'

const Loading = () => <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
const useTypes = () => useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })

/** /admin/content-types/:id */
export default function EditType() {
  const { id = '' } = useParams()
  const { data, error, refetch } = useQuery<TypeInfo>({ queryKey: [`/api/admin/type-editor/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  const { data: types } = useTypes()
  // What the form was filled with: a later answer never replaces what the owner is editing.
  const [loaded, setLoaded] = useState<{ info: TypeInfo; turn: number } | null>(null)
  if (data && loaded?.info.definition.id !== id) setLoaded({ info: data, turn: 0 })
  if (error) return <Missing />
  if (!loaded || !types || loaded.info.definition.id !== id) return <Loading />
  const reload = async () => {
    const fresh = await refetch()
    if (fresh.data) setLoaded(current => ({ info: fresh.data!, turn: (current?.turn ?? 0) + 1 }))
  }
  return <Form key={`${id} ${loaded.turn}`} info={loaded.info} types={types} reload={reload} />
}

/** /admin/content-types/new?contoh= */
export function NewType() {
  const [params] = useSearchParams()
  const { data: types } = useTypes()
  return types ? <Form key={params.get('contoh') ?? ''} info={null} types={types} example={params.get('contoh')} /> : <Loading />
}

function startDraft(info: TypeInfo | null, example: string | null | undefined, types: ContentTypeSummary[]): Draft {
  if (info) return draftOf(info.definition)
  const from = EXAMPLES.find(candidate => candidate.key === example)
  if (!from) return draftOf(null)
  const draft = draftOf({ formatVersion: 1, id: from.key, label: from.label, singular: from.singular, titleField: from.fields[0]!.name, fields: from.fields })
  // The example is a starting point, not a stored type: its fields are new ones, named from their labels.
  const keys = new Map(draft.rows.map(row => [row.key, newRow(row.type).key]))
  const taken = types.some(type => type.label.toLowerCase() === from.label.toLowerCase())
  return {
    ...draft, label: taken ? '' : from.label, singular: taken ? '' : from.singular, titleKey: keys.get(draft.titleKey)!,
    rows: draft.rows.map(row => ({ ...row, key: keys.get(row.key)!, stored: null, showIf: row.showIf && { ...row.showIf, source: keys.get(row.showIf.source)! } })),
  }
}

/** Where a server error belongs in the form. */
function serverErrors(errors: DefinitionError[], draft: Draft): Record<string, string> {
  return Object.fromEntries(errors.map(error => {
    const field = /^fields\[(\d+)\]\.(\w+)/.exec(error.path)
    const row = field && draft.rows[Number(field[1])]
    return [row ? `${row.key}.${field![2] === 'label' ? 'label' : 'limits'}` : error.path, error.message]
  }))
}

type Asked = { plan: TypePlan; definition: Definition }

function Form({ info, types, example, reload }: { info: TypeInfo | null; types: ContentTypeSummary[]; example?: string | null; reload?: () => Promise<void> }) {
  const before = info?.definition ?? null
  const [initial] = useState(() => startDraft(info, example, types))
  const [draft, setDraft] = useState(initial)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<Asked | null>(null)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Row | null>(null)
  const [view, setView] = useState<'edit' | 'preview'>('edit')
  const [announcement, setAnnouncement] = useState('')
  const [values, setValues] = useState<Record<string, Value>>({})
  const dragged = useRef<string | null>(null)
  const focus = useRef('')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial) || (!info && !!example)
  const bypass = useUnsaved(dirty, busy)
  const builtin = info?.builtin ?? false
  const ids = new Set(types.map(type => type.id))
  const definition = definitionOf(draft, before, ids)

  useEffect(() => {
    if (!focus.current) return
    const target = document.getElementById(focus.current)
    focus.current = ''
    target?.focus()
  })

  function change(next: Draft) {
    setDraft(next); setMessage(''); setStale(false)
    if (Object.keys(errors).length) setErrors({})
  }
  const changeRow = (key: string, part: Partial<Row>) => change({ ...draft, rows: draft.rows.map(row => row.key === key ? { ...row, ...part } : row) })
  function move(key: string, to: number) {
    const from = draft.rows.findIndex(row => row.key === key)
    if (from < 0 || to < 0 || to >= draft.rows.length || from === to) return
    const rows = [...draft.rows]
    const [row] = rows.splice(from, 1)
    rows.splice(to, 0, row!)
    change({ ...draft, rows })
    setAnnouncement(`${row!.label || 'Isian tanpa nama'} dipindah ke urutan ${to + 1}.`)
    focus.current = `row-${key}-${to < from ? (to ? 'up' : 'down') : (to < rows.length - 1 ? 'down' : 'up')}`
  }
  function remove(row: Row) {
    change({ ...draft, rows: draft.rows.filter(candidate => candidate.key !== row.key).map(candidate => candidate.showIf?.source === row.key ? { ...candidate, showIf: null } : candidate) })
    setAnnouncement(`${row.label || 'Isian'} dihapus.`)
    setRemoving(null)
  }
  function add(type: FieldType) {
    // A new field is on the site by default (SPEC §7.6).
    const next = addRow(draft, type, { public: true })
    const key = next.rows.at(-1)!.key
    change(next); setOpen(new Set([...open, key])); setAdding(false)
    focus.current = `row-${key}-label`
  }

  function fail(found: Record<string, string>, text?: string) {
    setErrors(found)
    setMessage(text ?? `Belum bisa disimpan. Periksa ${Object.keys(found).length} isian yang ditandai.`)
    const rows = draft.rows.filter(row => Object.keys(found).some(key => key.startsWith(`${row.key}.`)))
    setOpen(new Set([...open, ...rows.map(row => row.key)]))
    setView('edit')
    focus.current = rows.length ? `row-${rows[0]!.key}-label` : found.label ? 'type-label' : 'type-message'
  }

  function failed(error: unknown) {
    if (!(error instanceof RequestError)) { setMessage('Permintaan gagal. Coba lagi.'); return }
    const data = error.data as { errors?: DefinitionError[] }
    if (data.errors) fail(serverErrors(data.errors, draft), data.errors[0]?.message)
    else { setMessage(error.message); setStale(/diubah orang lain/.test(error.message)); focus.current = 'type-message' }
  }

  /** Asks what saving would do. */
  async function review(event?: FormEvent) {
    event?.preventDefault()
    if (busy) return
    const found = draftErrors(draft)
    if (Object.keys(found).length) { fail(found); return }
    setBusy(true); setMessage(''); setStale(false)
    try {
      const plan = await request<TypePlan>('/api/admin/type-editor/preview', 'POST', { definition, schemaVersion: info?.schemaVersion ?? 0 })
      setAsked({ plan, definition })
    } catch (error) { failed(error) } finally { setBusy(false) }
  }

  async function save({ plan, definition }: Asked) {
    setBusy(true); setMessage('')
    try {
      await request('/api/admin/type-editor', 'POST', { definition, schemaVersion: info?.schemaVersion ?? 0, token: plan.token })
      setAsked(null)
      if (info) { toast.success('Perubahan tersimpan.'); await reload!() }
      else { bypass.current = true; void navigate(`/admin/content-types/${definition.id}?baru=1`) }
    } catch (error) { setAsked(null); failed(error) } finally { setBusy(false) }
  }

  const name = draft.label.trim() || 'Jenis konten baru'
  const one = singularOf(definition)
  const visible = definition.fields.filter(field => isShown(field, values))

  return <>
    <div className="mb-4">
      <p className="mb-2 text-sm"><Link className="text-muted-foreground hover:underline" to="/admin/content-types">← Jenis konten</Link></p>
      <h1 className="text-3xl font-semibold tracking-tight break-words">{name}{builtin && <Badge variant="secondary" className="ml-3 align-middle">Bawaan</Badge>}</h1>
      <p className="mt-2 text-sm text-muted-foreground" role="status">{dirty ? 'Ada perubahan yang belum disimpan.' : info ? 'Tidak ada perubahan.' : 'Belum disimpan.'}</p>
    </div>
    <p className="sr-only" aria-live="polite">{announcement}</p>

    {info && params.get('baru') && !dirty && <Alert className="mb-4" role="status"><AlertDescription className="flex flex-wrap items-center gap-3">
      <span className="font-medium text-foreground">“{info.definition.label}” sudah dibuat.</span>
      <Button size="sm" asChild><Link to={`/admin/types/${info.definition.id}/new`}>Tambah {singularOf(info.definition)} pertama</Link></Button>
    </AlertDescription></Alert>}
    {message && <Alert variant="destructive" className="mb-4" role="alert" id="type-message" tabIndex={-1}><AlertDescription className="space-y-2">
      <p>{message}</p>
      {stale && reload && <Button type="button" size="sm" variant="outline" onClick={() => void reload()}>Muat versi terbaru (isian Anda dibuang)</Button>}
    </AlertDescription></Alert>}

    <div className="mb-4 flex gap-2 xl:hidden">
      <Button type="button" size="sm" variant={view === 'edit' ? 'default' : 'outline'} aria-pressed={view === 'edit'} onClick={() => setView('edit')}>Atur</Button>
      <Button type="button" size="sm" variant={view === 'preview' ? 'default' : 'outline'} aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Pratinjau</Button>
    </div>

    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <form className={`min-w-0 space-y-4 ${view === 'edit' ? '' : 'hidden xl:block'}`} onSubmit={event => void review(event)} noValidate>
        <div className="sticky top-14 z-10 -mx-1 flex flex-wrap gap-2 bg-background px-1 py-2">
          <Button type="submit" disabled={busy || (!!info && !dirty)}>{busy ? 'Memproses…' : 'Simpan'}</Button>
          {info && <Button type="button" variant="outline" asChild><Link to={`/admin/types/${info.definition.id}`}>Lihat isi</Link></Button>}
        </div>
        <Card><CardContent className="space-y-4">
          {builtin && <p className="text-sm text-muted-foreground">Ini jenis bawaan. Anda bisa menambah isian dan mengganti nama isiannya; nama dan susunannya tetap.</p>}
          <Setting id="type-label" label="Nama jenis konten" error={errors.label} hint="Tampil di menu samping, misalnya “Produk”.">
            <Input id="type-label" value={draft.label} maxLength={100} disabled={builtin} aria-invalid={!!errors.label} onChange={event => change({ ...draft, label: event.target.value })} />
          </Setting>
          <Setting id="type-singular" label="Sebutan untuk satu isi" error={errors.singular} hint={`Dipakai di tombol: “Tambah ${one || 'produk'}”.`}>
            <Input id="type-singular" value={draft.singular} maxLength={100} disabled={builtin} placeholder={draft.label.trim().toLowerCase()} aria-invalid={!!errors.singular} onChange={event => change({ ...draft, singular: event.target.value })} />
          </Setting>
          <Check id="type-nested" checked={draft.hierarchical} disabled={builtin} title="Halaman bisa berada di bawah halaman lain" about="Saat mengisi, Anda bisa memilih induknya." onChange={hierarchical => change({ ...draft, hierarchical })} />
        </CardContent></Card>

        <h2 className="text-lg font-semibold">Isian</h2>
        <ol className="space-y-2">
          {draft.rows.map((row, index) => <li key={row.key}>
            <FieldCard row={row} draft={draft} index={index} open={open.has(row.key)} builtin={builtin} locked={info?.locked.includes(row.key) ?? false}
              filled={row.stored ? info?.filled[row.stored.name] ?? 0 : 0} entries={info?.entries ?? 0} types={types} errors={errors}
              onToggle={() => setOpen(new Set(open.has(row.key) ? [...open].filter(key => key !== row.key) : [...open, row.key]))}
              onChange={part => changeRow(row.key, part)}
              onTitle={() => change({ ...draft, titleKey: row.key, rows: draft.rows.map(candidate => candidate.key === row.key ? { ...candidate, required: true, public: true, showIf: null } : candidate) })}
              onMove={to => move(row.key, to)} onDrag={key => { dragged.current = key }} onDrop={() => { if (dragged.current) move(dragged.current, index) }}
              onCopy={() => {
                const copy = { ...row, key: newRow(row.type).key, stored: null, label: `${row.label} (salinan)`.slice(0, 100) }
                change({ ...draft, rows: draft.rows.flatMap(candidate => candidate.key === row.key ? [candidate, copy] : [candidate]) })
                setOpen(new Set([...open, copy.key])); focus.current = `row-${copy.key}-label`
              }}
              onRemove={() => { if ((row.stored && info?.filled[row.stored.name]) || draft.rows.some(candidate => candidate.showIf?.source === row.key)) setRemoving(row); else remove(row) }} />
          </li>)}
        </ol>
        <Button type="button" variant="outline" disabled={draft.rows.length >= 50} onClick={() => setAdding(true)}><Plus />Tambah isian</Button>
      </form>

      <aside className={`min-w-0 xl:sticky xl:top-16 ${view === 'preview' ? '' : 'hidden xl:block'}`} aria-label="Pratinjau">
        <Card><CardHeader><CardTitle>Formulir isi</CardTitle></CardHeader><CardContent className="space-y-6">
          <p className="text-xs text-muted-foreground">Contoh saja: yang diketik di sini tidak disimpan.</p>
          {visible.map(field => <FieldControl key={field.name} field={{ ...field, label: field.label || 'Isian tanpa nama', ...(field.type === 'select' ? { options: field.options } : {}) }}
            value={values[field.name] ?? null} disabled={false} onChange={value => setValues({ ...values, [field.name]: value })} />)}
        </CardContent></Card>
      </aside>
    </div>

    <Dialog open={adding} onOpenChange={setAdding}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Tambah isian</DialogTitle><DialogDescription>Pilih jenis isiannya.</DialogDescription></DialogHeader>
        <ul className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(KINDS) as FieldType[]).map(kind => <li key={kind}>
            <button type="button" className="h-full w-full rounded-lg border p-3 text-left outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => add(kind)}>
              <span className="font-medium">{KINDS[kind].label}</span>
              <span className="block text-sm text-muted-foreground">{KINDS[kind].about}</span>
              <span className="block text-xs text-muted-foreground">Contoh: {KINDS[kind].example}</span>
            </button>
          </li>)}
        </ul>
      </DialogContent>
    </Dialog>

    <AlertDialog open={removing !== null} onOpenChange={value => { if (!value) setRemoving(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Hapus isian “{removing?.label}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {removing?.stored && info?.filled[removing.stored.name] ? `${info.filled[removing.stored.name]} ${one} sudah mengisinya. Isinya baru hilang setelah Anda menekan Simpan. ` : ''}
            {draft.rows.some(candidate => candidate.showIf?.source === removing?.key) ? 'Isian yang tampil bergantung pada isian ini akan selalu tampil.' : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => { if (removing) remove(removing) }}>Hapus</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <Dialog open={asked !== null} onOpenChange={value => { if (!value && !busy) setAsked(null) }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        {asked && <>
          <DialogHeader>
            <DialogTitle>{asked.plan.blocked.length ? 'Belum bisa disimpan' : asked.plan.isNew ? `Buat jenis konten “${asked.definition.label}”?` : 'Sebelum disimpan'}</DialogTitle>
            <DialogDescription>{asked.plan.blocked.length ? 'Belum ada yang diubah.' : 'Belum ada yang diubah sampai Anda menyetujuinya.'}</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-2 pl-5 text-sm">
            {(asked.plan.blocked.length ? asked.plan.blocked.map(text => ({ text })) : asked.plan.lines).map((line, index) => <li key={index}>{line.text}</li>)}
          </ul>
          <DialogFooter>
            {asked.plan.blocked.length
              ? <Button type="button" onClick={() => setAsked(null)}>Kembali</Button>
              : <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setAsked(null)}>Batal</Button>
                  <Button type="button" disabled={busy} onClick={() => void save(asked)}>{busy ? 'Menyimpan…' : asked.plan.isNew ? 'Buat jenis konten' : 'Simpan perubahan'}</Button>
                </>}
          </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </>
}

/** @jsxImportSource react */
// One template: the draft document as JSON, layout errors, a preview of the saved draft with draft entry values,
// publishing, and the revision history. A stale save keeps the typed document.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { Template, TemplateError } from '@/features/cms/templates/contract'
import Missing from '@/ui/Missing'
import { RequestError, date, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { EntryPicker } from '@/features/cms/admin/entries/pickers'
import { ErrorList, TemplateStatusBadge, VIEW_LABEL } from './shared'

/** /admin/templates/:id */
export default function TemplateEditor() {
  const { id = '' } = useParams()
  const { data: template, error } = useQuery<Template>({ queryKey: [`/api/admin/templates/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  if (error) return <Missing />
  return template ? <Editor key={template.id} initial={template} /> : <p role="status" className="text-sm text-muted-foreground">Memuat template…</p>
}

const documentOf = (template: Template) =>
  JSON.stringify({ formatVersion: 1, id: template.id, source: { type: template.type, view: template.view }, layout: template.draft.layout }, null, 2)

const ACTION = { save: 'Disimpan', restore: 'Dipulihkan', migrate: 'Disesuaikan dengan skema' } as const

function Editor({ initial }: { initial: Template }) {
  const [template, setTemplate] = useState(initial)
  const [text, setText] = useState(() => documentOf(initial))
  const [saved, setSaved] = useState(text)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<TemplateError[]>([])
  const [conflict, setConflict] = useState<Template | null>(null)
  const [busy, setBusy] = useState(false)
  const [entry, setEntry] = useState<number | null>(null)
  const [previewKey, setPreviewKey] = useState(0)
  const dirty = text !== saved
  useUnsaved(dirty, busy)

  function applied(next: Template, keepText = false) {
    setTemplate(next); setConflict(null)
    const document = documentOf(next)
    setSaved(document)
    if (!keepText) setText(document)
    setPreviewKey(key => key + 1)
  }

  async function run(write: () => Promise<Template>, notice: string) {
    setBusy(true); setMessage(''); setErrors([]); setConflict(null)
    try { applied(await write()); toast.success(notice) }
    catch (error) {
      if (!(error instanceof RequestError)) { setMessage('Permintaan gagal. Coba lagi.'); return }
      const data = error.data as { errors?: TemplateError[]; current?: Template }
      setMessage(error.message); setErrors(data.errors ?? [])
      if (data.current) setConflict(data.current)
    } finally { setBusy(false) }
  }

  function save() {
    let document: unknown
    try { document = JSON.parse(text) } catch { setMessage('Isi bukan JSON yang valid.'); setErrors([]); return }
    void run(() => request<Template>(`/api/admin/templates/${template.id}`, 'PUT', { expectedRevision: template.revision, document }), 'Draf tersimpan. Situs publik belum berubah.')
  }
  const act = (path: string, extra: Record<string, unknown>, notice: string) =>
    void run(() => request<Template>(`/api/admin/templates/${template.id}/${path}`, 'POST', { expectedRevision: template.revision, ...extra }), notice)

  const preview = `/api/admin/templates/${template.id}/preview?${new URLSearchParams({ ...(entry ? { entry: String(entry) } : {}), v: String(previewKey) })}`

  return <>
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground"><Link className="hover:underline" to="/admin/templates">TEMPLATE</Link> / {template.type.toUpperCase()} · {VIEW_LABEL[template.view].toUpperCase()}</p>
        <h1 className="text-3xl font-semibold tracking-tight">{template.id}</h1>
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><TemplateStatusBadge status={template.status} /> Draf revisi {template.revision}{template.publishedRevision !== null && ` · terbit revisi ${template.publishedRevision}`}</p>
      </div>
      <Button variant="ghost" asChild><Link to="/admin/templates">← Semua template</Link></Button>
    </div>

    {message && <Alert variant="destructive" className="mb-4" role="alert"><AlertDescription>
      <p>{message}</p>
      <ErrorList errors={errors} />
      {conflict && <div className="mt-3 space-y-2">
        <p>Versi terbaru: draf revisi {conflict.revision}{conflict.draft.createdBy && ` oleh ${conflict.draft.createdBy}`}, {date.format(new Date(conflict.updatedAt))}. Isianmu masih ada di editor.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => { applied(conflict, true); setMessage('') }}>Pakai isianku di atas versi terbaru</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => { applied(conflict); setMessage('') }}>Buang isianku, muat versi terbaru</Button>
        </div>
      </div>}
    </AlertDescription></Alert>}

    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-6">
        <Card><CardContent className="space-y-2">
          <Label htmlFor="template-json">Dokumen template</Label>
          <Textarea id="template-json" className="min-h-96 font-mono text-xs" spellCheck={false} value={text} disabled={busy} aria-invalid={errors.length > 0} onChange={event => setText(event.target.value)} />
          <p className="text-xs text-muted-foreground">id dan sumber tidak bisa diubah. Node, props, dan binding diperiksa terhadap skema aktif saat menyimpan dan menerbitkan.</p>
        </CardContent></Card>
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <CardTitle>Pratinjau draf tersimpan</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {template.view === 'detail' && <div className="w-64"><EntryPicker id="preview-entry" typeId={template.type} value={entry} onChange={setEntry} /></div>}
              <Button type="button" variant="outline" size="sm" onClick={() => setPreviewKey(key => key + 1)}><RefreshCw />Muat ulang</Button>
            </div>
          </CardHeader>
          <CardContent>
            {dirty && <p className="mb-2 text-xs text-amber-700" role="status">Pratinjau menampilkan draf tersimpan. Simpan untuk melihat perubahanmu.</p>}
            <iframe title="Pratinjau template" src={preview} className="h-[600px] w-full rounded-md border bg-white" sandbox="allow-same-origin" />
          </CardContent>
        </Card>
      </div>
      <aside className="space-y-6">
        <Card><CardHeader><CardTitle>Publikasi</CardTitle></CardHeader><CardContent className="space-y-3">
          <Button className="w-full" disabled={busy || !dirty} onClick={save}>{busy ? 'Memproses…' : 'Simpan draf'}</Button>
          <Button className="w-full" variant="secondary" disabled={busy || dirty || template.status === 'published'} onClick={() => act('publish', {}, 'Revisi ini sekarang dipakai halaman publik.')}>Terbitkan revisi {template.revision}</Button>
          {dirty && <p className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan. Simpan draf sebelum menerbitkan.</p>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Riwayat</CardTitle></CardHeader><CardContent>
          <ol className="space-y-2 text-sm">
            {template.history.map(revision => <li key={revision.revision} className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium">Revisi {revision.revision}{revision.revision === template.revision && ' · draf'}{revision.revision === template.publishedRevision && ' · terbit'}</p>
                <p className="text-xs text-muted-foreground">{ACTION[revision.action]} · {date.format(new Date(revision.createdAt))}{revision.createdBy && ` · ${revision.createdBy}`}</p>
              </div>
              {revision.revision !== template.revision && <Button variant="ghost" size="sm" disabled={busy || dirty} onClick={() => act('restore', { revision: revision.revision }, `Revisi ${revision.revision} dipulihkan sebagai draf baru.`)}>Pulihkan</Button>}
            </li>)}
          </ol>
        </CardContent></Card>
      </aside>
    </div>
  </>
}

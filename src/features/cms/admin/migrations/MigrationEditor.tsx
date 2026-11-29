/** @jsxImportSource react */
// One migration: its draft document, the dry run review (entries with values before and after, failures, templates),
// and activation with the dry run's token. Only this screen activates a migration.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { Migration, MigrationDryRun, MigrationError } from '@/features/cms/migrations/contract'
import Missing from '@/ui/Missing'
import { RequestError, date, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { entryPath } from '../entries/shared'
import { MigrationStatus } from './MigrationList'

/** /admin/migrations/:id */
export default function MigrationEditor() {
  const { id = '' } = useParams()
  const { data: migration, error } = useQuery<Migration>({ queryKey: [`/api/admin/migrations/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  if (error) return <Missing />
  return migration ? <Editor key={migration.id} initial={migration} /> : <p role="status" className="text-sm text-muted-foreground">Memuat migrasi…</p>
}

const show = (value: unknown) => (value === null || value === undefined ? '—' : typeof value === 'string' ? `“${value}”` : JSON.stringify(value))
const WHICH = { draft: 'draf', published: 'terbit', both: 'draf dan terbit' } as const

function Editor({ initial }: { initial: Migration }) {
  const [migration, setMigration] = useState(initial)
  const [text, setText] = useState(() => JSON.stringify(initial.document, null, 2))
  const [saved, setSaved] = useState(text)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<MigrationError[]>([])
  const [report, setReport] = useState<MigrationDryRun | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = text !== saved
  const activated = migration.status === 'activated'
  useUnsaved(dirty, busy)

  function fail(error: unknown, fallback: string) {
    setMessage(error instanceof Error ? error.message : fallback)
    if (!(error instanceof RequestError)) return
    const data = error.data as { errors?: MigrationError[]; current?: Migration; dryRun?: MigrationDryRun | null }
    setErrors(data.errors ?? [])
    if (data.dryRun) setReport(data.dryRun)
  }

  async function save() {
    let document: unknown
    try { document = JSON.parse(text) } catch { setMessage('Isi bukan JSON yang valid.'); return }
    setBusy(true); setMessage(''); setErrors([]); setReport(null)
    try {
      const next = await request<Migration>(`/api/admin/migrations/${migration.id}`, 'PUT', { expectedRevision: migration.revision, document })
      setMigration(next)
      const formatted = JSON.stringify(next.document, null, 2)
      setText(formatted); setSaved(formatted)
      toast.success('Draf migrasi tersimpan.')
    } catch (error) { fail(error, 'Gagal menyimpan.') } finally { setBusy(false) }
  }

  async function dryRun() {
    setBusy(true); setMessage(''); setErrors([])
    try { setReport(await request<MigrationDryRun>(`/api/admin/migrations/${migration.id}/dry-run`, 'POST')) }
    catch (error) { fail(error, 'Uji coba gagal.') } finally { setBusy(false) }
  }

  async function activate() {
    if (!report || !window.confirm(`Aktifkan migrasi ini? Skema ${migration.type} menjadi v${report.baseVersion + 1} dan ${report.entries.length} entri mendapat revisi baru.`)) return
    setBusy(true); setMessage('')
    try {
      const result = await request<{ migration: Migration; schemaVersion: number }>(`/api/admin/migrations/${migration.id}/activate`, 'POST', { revision: report.revision, expectedSchemaVersion: report.baseVersion, token: report.token })
      setMigration(result.migration); setReport(null)
      toast.success(`Migrasi aktif. Skema ${migration.type} sekarang v${result.schemaVersion}.`)
    } catch (error) { fail(error, 'Aktivasi gagal.') } finally { setBusy(false) }
  }

  const ready = report !== null && report.failures.length === 0 && report.revision === migration.revision && !dirty
  return <>
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground"><Link className="hover:underline" to="/admin/migrations">MIGRASI SKEMA</Link> / {migration.type.toUpperCase()}</p>
        <h1 className="text-3xl font-semibold tracking-tight">Migrasi #{migration.id}</h1>
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><MigrationStatus migration={migration} /> Revisi {migration.revision}{migration.activatedAt && ` · diaktifkan ${date.format(new Date(migration.activatedAt))}`}</p>
      </div>
      <Button variant="ghost" asChild><Link to="/admin/migrations">← Semua migrasi</Link></Button>
    </div>

    {message && <Alert variant="destructive" className="mb-4" role="alert"><AlertDescription>
      <p>{message}</p>
      {errors.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">{errors.map(error => <li key={error.path + error.message}><code className="text-xs">{error.path}</code>: {error.message}</li>)}</ul>}
    </AlertDescription></Alert>}

    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-6">
        <Card><CardContent className="space-y-2">
          <Label htmlFor="migration-json">Dokumen migrasi</Label>
          <Textarea id="migration-json" className="min-h-80 font-mono text-xs" spellCheck={false} value={text} disabled={busy || activated} onChange={event => setText(event.target.value)} />
          <p className="text-xs text-muted-foreground">Operasi: rename, remove, changeType (konverter digits, text, textarea, markdown, date, boolean, select), dan require. values mengisi nilai per entri (draft, published, atau both).</p>
        </CardContent></Card>
        {report && <Review report={report} type={migration.type} />}
      </div>
      <aside className="space-y-6">
        <Card><CardHeader><CardTitle>Aktivasi</CardTitle></CardHeader><CardContent className="space-y-3">
          {activated ? <p className="text-sm text-muted-foreground">Migrasi ini sudah aktif. Untuk membatalkannya, buat migrasi balik.</p> : <>
            <Button className="w-full" variant="outline" disabled={busy || !dirty} onClick={() => void save()}>Simpan draf</Button>
            <Button className="w-full" variant="secondary" disabled={busy || dirty} onClick={() => void dryRun()}>Uji coba</Button>
            <Button className="w-full" disabled={busy || !ready} onClick={() => void activate()}>Aktifkan migrasi</Button>
            <p className="text-xs text-muted-foreground" role="status">{dirty ? 'Simpan draf sebelum uji coba.' : !report ? 'Jalankan uji coba untuk melihat dampaknya.' : report.failures.length ? 'Selesaikan semua masalah di uji coba dulu.' : 'Siap diaktifkan. Perubahan setelah uji coba membuat aktivasi ditolak.'}</p>
          </>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Riwayat</CardTitle></CardHeader><CardContent>
          <ol className="space-y-2 text-sm">
            {migration.history.map(revision => <li key={revision.revision}>
              <p className="font-medium">Revisi {revision.revision}</p>
              <p className="text-xs text-muted-foreground">{date.format(new Date(revision.createdAt))}{revision.createdBy && ` · ${revision.createdBy}`}</p>
            </li>)}
          </ol>
        </CardContent></Card>
      </aside>
    </div>
  </>
}

function Review({ report, type }: { report: MigrationDryRun; type: string }) {
  return <Card>
    <CardHeader><CardTitle>Hasil uji coba (skema v{report.baseVersion} → v{report.baseVersion + 1})</CardTitle></CardHeader>
    <CardContent className="space-y-6 text-sm">
      {report.failures.length > 0 && <section className="space-y-2" aria-label="Masalah">
        <h3 className="font-medium text-destructive">{report.failures.length} masalah</h3>
        <ul className="list-disc space-y-1 pl-4 text-destructive">
          {report.failures.map((failure, index) => <li key={index}>
            {failure.entry !== null && <>Entri #{failure.entry}{failure.which && ` (${WHICH[failure.which]})`}{failure.field && `, ${failure.field}`}: </>}
            {failure.template && <>Template {failure.template}: </>}
            {failure.message}
          </li>)}
        </ul>
      </section>}
      {report.changes.length > 0 && <section className="space-y-1"><h3 className="font-medium">Definisi</h3>
        <ul className="list-disc space-y-1 pl-4">{report.changes.map((change, index) => <li key={index}>{change.message}</li>)}</ul>
      </section>}
      <section className="space-y-2">
        <h3 className="font-medium">{report.entries.length} entri berubah <span className="font-normal text-muted-foreground">(batas {report.limit})</span></h3>
        {report.entries.length > 0 && <Table>
          <TableHeader><TableRow><TableHead>Entri</TableHead><TableHead>Revisi</TableHead><TableHead>Field</TableHead><TableHead>Sebelum</TableHead><TableHead>Sesudah</TableHead></TableRow></TableHeader>
          <TableBody>
            {report.entries.flatMap(entry => entry.revisions.flatMap(revision => (revision.changes.length ? revision.changes : [null]).map((change, index) =>
              <TableRow key={`${entry.id}-${revision.which}-${index}`}>
                <TableCell>{index === 0 && <Link className="hover:underline" to={entryPath({ type, id: entry.id })}>#{entry.id} {entry.title}</Link>}</TableCell>
                <TableCell>{index === 0 && <Badge variant="outline">{WHICH[revision.which]}</Badge>}</TableCell>
                {change ? <><TableCell><code className="text-xs">{change.field}</code></TableCell><TableCell className="text-muted-foreground">{show(change.before)}</TableCell><TableCell>{show(change.after)}</TableCell></>
                  : <TableCell colSpan={3} className="text-muted-foreground">Hanya nama field yang berubah.</TableCell>}
              </TableRow>)))}
          </TableBody>
        </Table>}
      </section>
      {report.templates.length > 0 && <section className="space-y-1"><h3 className="font-medium">Template</h3>
        <ul className="list-disc space-y-1 pl-4">{report.templates.map(template => <li key={template.id}>{template.id}: {template.source === 'document' ? 'layout baru dari dokumen' : template.source === 'renamed' ? 'binding mengikuti nama field baru' : 'tidak berubah'}</li>)}</ul>
      </section>}
    </CardContent>
  </Card>
}

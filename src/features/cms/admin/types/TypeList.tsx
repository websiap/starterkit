/** @jsxImportSource react */
// Content types: the list, and the import flow (dry run, then activation with the dry run's schema version).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, FileUp, ListTree } from 'lucide-react'
import { toast } from 'sonner'
import type { ContentTypeSummary, DefinitionError, DryRun } from '@/features/cms/content-types/contract'
import { RequestError, date, request } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'

export default function TypeList() {
  const { data: types, error } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const [importing, setImporting] = useState<{ text: string } | null>(null)

  async function startUpdate(id: string) {
    const response = await fetch(`/api/admin/types/${id}/export`)
    setImporting({ text: await response.text() })
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Impor &amp; ekspor jenis</h1>
        <p className="text-sm text-muted-foreground">Setiap tipe didefinisikan dalam berkas JSON. Impor berkas untuk menambah tipe atau mengubah skemanya.</p>
      </div>
      <Button onClick={() => setImporting({ text: '' })}><FileUp />Impor definisi</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Card className="py-0"><CardContent className="px-0">
      <Table>
        <TableHeader><TableRow><TableHead>Tipe</TableHead><TableHead>Field</TableHead><TableHead>Skema</TableHead><TableHead>Diperbarui</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
        <TableBody>
          {types?.length === 0 && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Belum ada tipe konten. Impor berkas definisi pertama.</TableCell></TableRow>}
          {types?.map(type => <TableRow key={type.id}>
            <TableCell>
              <Link className="font-medium hover:text-primary hover:underline" to={`/admin/types/${type.id}`}>{type.label}</Link>
              <span className="block text-xs text-muted-foreground">{type.id}{type.hierarchical && ' · berjenjang'}</span>
            </TableCell>
            <TableCell>{type.fieldCount}</TableCell>
            <TableCell><Badge variant="secondary">v{type.schemaVersion}</Badge></TableCell>
            <TableCell className="text-muted-foreground">{date.format(new Date(type.updatedAt))}</TableCell>
            <TableCell>
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="sm" asChild><Link to={`/admin/types/${type.id}`}><ListTree />Entri</Link></Button>
                <Button variant="ghost" size="sm" asChild><a href={`/api/admin/types/${type.id}/export`} download><Download />Ekspor</a></Button>
                <Button variant="ghost" size="sm" onClick={() => void startUpdate(type.id)}><FileUp />Ubah skema</Button>
              </div>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </CardContent></Card>
    {importing && <ImportDialog initial={importing.text} onClose={() => setImporting(null)} />}
  </div>
}

type Report = { definition: unknown; dryRun: DryRun }

/** Paste or open a definition, dry-run it, and activate it at the version the dry run saw. */
export function ImportDialog({ initial, onClose }: { initial: string; onClose: () => void }) {
  const [text, setText] = useState(initial)
  const [report, setReport] = useState<Report | null>(null)
  const [errors, setErrors] = useState<DefinitionError[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function edit(value: string) { setText(value); setReport(null); setErrors([]); setMessage('') }

  async function dryRun() {
    setBusy(true); setErrors([]); setMessage(''); setReport(null)
    try {
      let parsed: unknown
      try { parsed = JSON.parse(text) } catch { setMessage('Isi berkas bukan JSON yang valid.'); return }
      setReport(await request<Report>('/api/admin/types/dry-run', 'POST', parsed))
    } catch (error) {
      if (error instanceof RequestError) { setMessage(error.message); setErrors((error.data as { errors?: DefinitionError[] }).errors ?? []) }
      else setMessage('Uji coba gagal. Coba lagi.')
    } finally { setBusy(false) }
  }

  async function activate() {
    if (!report) return
    setBusy(true); setMessage('')
    try {
      const type = await request<{ id: string; schemaVersion: number }>('/api/admin/types', 'POST', { definition: report.definition, expectedSchemaVersion: report.dryRun.baseVersion })
      toast.success(`Skema ${type.id} aktif di versi ${type.schemaVersion}.`)
      onClose()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Aktivasi gagal.')
      const data = error instanceof RequestError ? error.data as { dryRun?: DryRun } : {}
      if (data.dryRun) setReport({ ...report, dryRun: data.dryRun })
      else setReport(null)
    } finally { setBusy(false) }
  }

  const blocked = !report || report.dryRun.conflicts.length > 0
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Impor definisi tipe konten</DialogTitle>
        <DialogDescription>Uji coba dulu. Aktivasi memakai versi skema dari uji coba, jadi perubahan orang lain di antaranya tidak tertimpa.</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="definition">Isi berkas JSON</Label>
          <label className="cursor-pointer text-xs text-primary underline-offset-4 hover:underline">
            Buka berkas…
            <input type="file" accept="application/json,.json" className="sr-only" onChange={async event => { const file = event.target.files?.[0]; if (file) edit(await file.text()) }} />
          </label>
        </div>
        <Textarea id="definition" className="min-h-64 font-mono text-xs" spellCheck={false} value={text} disabled={busy} onChange={event => edit(event.target.value)} />
      </div>
      {message && <Alert variant="destructive" role="alert"><AlertDescription>
        <p>{message}</p>
        {errors.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">{errors.map(error => <li key={error.path + error.message}><code className="text-xs">{error.path}</code>: {error.message}</li>)}</ul>}
      </AlertDescription></Alert>}
      {report && <div className="space-y-3 rounded-md border p-3 text-sm" role="status">
        <p className="font-medium">{report.dryRun.isNew ? 'Tipe baru.' : `Perubahan dari skema v${report.dryRun.baseVersion}:`}</p>
        {report.dryRun.changes.length === 0 ? <p className="text-muted-foreground">Tidak ada perubahan. Aktivasi tidak menambah versi.</p>
          : <ul className="list-disc space-y-1 pl-4">{report.dryRun.changes.map((change, index) => <li key={index}>{change.message}</li>)}</ul>}
        {report.dryRun.conflicts.length > 0 && <div className="space-y-1 text-destructive">
          <p className="font-medium">Bentrok dengan data yang ada:</p>
          <ul className="list-disc space-y-1 pl-4">{report.dryRun.conflicts.map((conflict, index) => <li key={index}>{conflict.message} <span className="text-xs">({[conflict.entries.length > 0 && `entri #${conflict.entries.join(', #')}`, conflict.templates?.length && `template ${conflict.templates.join(', ')}`].filter(Boolean).join('; ')})</span></li>)}</ul>
        </div>}
      </div>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
        <Button variant="secondary" onClick={() => void dryRun()} disabled={busy || !text.trim()}>Uji coba</Button>
        <Button onClick={() => void activate()} disabled={busy || blocked}>Aktifkan</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

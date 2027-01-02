/** @jsxImportSource react */
// Schema migrations: the list, and a new draft from a JSON document (an MCP client can write drafts too).
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FileUp } from 'lucide-react'
import { toast } from 'sonner'
import type { ContentType, ContentTypeSummary } from '@/features/cms/content-types/contract'
import type { Migration, MigrationError, MigrationSummary } from '@/features/cms/migrations/contract'
import { DeleteButton } from '@/features/cms/admin/types/DeleteButton'
import { RequestError, date, request } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'

export function MigrationStatus({ migration }: { migration: MigrationSummary }) {
  return migration.status === 'activated'
    ? <Badge>Aktif di v{migration.activatedSchemaVersion}</Badge>
    : <Badge variant="secondary">Draf dari v{migration.baseSchemaVersion}</Badge>
}

export default function MigrationList() {
  const { data: migrations, error } = useQuery<MigrationSummary[]>({ queryKey: ['/api/admin/migrations'] })
  const [creating, setCreating] = useState(false)
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Migrasi skema</h1>
        <p className="text-sm text-muted-foreground">Mengganti nama, menghapus, atau mengubah jenis field yang sudah berisi data. Uji coba dulu, lalu aktifkan di sini.</p>
      </div>
      <Button onClick={() => setCreating(true)}><FileUp />Migrasi baru</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Card className="py-0"><CardContent className="px-0">
      <Table>
        <TableHeader><TableRow><TableHead>Migrasi</TableHead><TableHead>Tipe</TableHead><TableHead>Status</TableHead><TableHead>Diperbarui</TableHead><TableHead><span className="sr-only">Hapus</span></TableHead></TableRow></TableHeader>
        <TableBody>
          {migrations?.length === 0 && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Belum ada migrasi.</TableCell></TableRow>}
          {migrations?.map(migration => <TableRow key={migration.id}>
            <TableCell><Link className="font-medium hover:text-primary hover:underline" to={`/admin/migrations/${migration.id}`}>Migrasi #{migration.id}</Link> <span className="text-xs text-muted-foreground">revisi {migration.revision}</span></TableCell>
            <TableCell>{migration.type}</TableCell>
            <TableCell><MigrationStatus migration={migration} /></TableCell>
            <TableCell className="text-muted-foreground">{date.format(new Date(migration.updatedAt))}</TableCell>
            <TableCell className="text-right">{migration.status === 'draft' && <DeleteButton path={`/api/admin/migrations/${migration.id}`} name={`migrasi #${migration.id}`}
              title={`Hapus draf migrasi #${migration.id}?`} done="Draf migrasi dihapus."><p>Skema dan isi tidak berubah. Draf ini tidak bisa dikembalikan.</p></DeleteButton>}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </CardContent></Card>
    {creating && <NewMigration onClose={() => setCreating(false)} />}
  </div>
}

/** A starting document: the type's active definition at its version, with no operations yet. */
async function starter(id: string) {
  const type = await request<ContentType>(`/api/admin/types/${id}`)
  return JSON.stringify({ formatVersion: 1, type: id, baseSchemaVersion: type.schemaVersion, definition: type.definition, operations: [], values: {}, templates: {} }, null, 2)
}

function NewMigration({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { data: types } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<MigrationError[]>([])
  const [busy, setBusy] = useState(false)

  async function create() {
    setMessage(''); setErrors([])
    let document: unknown
    try { document = JSON.parse(text) } catch { setMessage('Isi bukan JSON yang valid.'); return }
    setBusy(true)
    try {
      const migration = await request<Migration>('/api/admin/migrations', 'POST', document)
      toast.success('Draf migrasi tersimpan. Skema belum berubah.')
      await navigate(`/admin/migrations/${migration.id}`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Gagal menyimpan migrasi.')
      if (error instanceof RequestError) setErrors((error.data as { errors?: MigrationError[] }).errors ?? [])
    } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Migrasi baru</DialogTitle>
        <DialogDescription>Mulai dari definisi aktif sebuah tipe, ubah definisinya, lalu tulis operasi yang menjelaskan perubahan itu.</DialogDescription>
      </DialogHeader>
      {types && <div className="flex flex-wrap gap-2">
        {types.map(type => <Button key={type.id} type="button" size="sm" variant="outline" disabled={busy} onClick={() => void starter(type.id).then(setText)}>{type.label} (v{type.schemaVersion})</Button>)}
      </div>}
      <div className="space-y-2">
        <Label htmlFor="migration-document">Dokumen JSON</Label>
        <Textarea id="migration-document" className="min-h-72 font-mono text-xs" spellCheck={false} value={text} disabled={busy} onChange={event => setText(event.target.value)} />
      </div>
      {message && <Alert variant="destructive" role="alert"><AlertDescription>
        <p>{message}</p>
        {errors.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4">{errors.map(error => <li key={error.path + error.message}><code className="text-xs">{error.path}</code>: {error.message}</li>)}</ul>}
      </AlertDescription></Alert>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
        <Button onClick={() => void create()} disabled={busy || !text.trim()}>Simpan draf</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

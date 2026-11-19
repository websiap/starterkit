/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { Skeleton } from '@/ui/components/skeleton'
import { RequestError, request } from '@/ui/shared'
import { Field } from '@/features/ledger/app/ui'

type Row = { id: number; name: string; active?: boolean; items: number }

/**
 * A simple list of named things with an item count: add, rename, (deactivate,) delete when unused. Used by the
 * Kategori and Satuan pages. `endpoint` answers `{ items }` and takes `{ name, active? }` on POST and PUT `/:id`.
 */
function NamedList({ title, description, noun, endpoint, withActive }: { title: string; description: string; noun: string; endpoint: string; withActive: boolean }) {
  const { data, isPending, error, refetch } = useQuery<{ items: Row[] }>({ queryKey: [endpoint] })
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Row | null>(null)
  const rows = data?.items ?? []

  return <div className="space-y-6">
    <PageHeader title={title} description={description} actions={<Button onClick={() => setEditing('new')}><Plus />{noun[0]!.toUpperCase() + noun.slice(1)} baru</Button>} />
    {isPending ? <div className="space-y-2">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-9 w-full" />)}</div>
      : error ? <EmptyState title={`Gagal memuat ${noun}.`} description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : rows.length === 0 ? <EmptyState title={`Belum ada ${noun}.`} action={<Button onClick={() => setEditing('new')}><Plus />{noun[0]!.toUpperCase() + noun.slice(1)} baru</Button>} />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead className="w-32 text-right">Barang</TableHead><TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((row) => <TableRow key={row.id} className={row.active === false ? 'text-muted-foreground' : undefined}>
              <TableCell><span className="flex items-center gap-1.5">{row.name}{row.active === false && <Badge variant="outline">Nonaktif</Badge>}</span></TableCell>
              <TableCell className="text-right tabular-nums">{row.items}</TableCell>
              <TableCell><RowActions label={`Aksi untuk ${row.name}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setEditing(row) }]}
                danger={[{ label: row.items > 0 ? 'Hapus (masih dipakai)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(row), disabled: row.items > 0 }]} /></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div>}
    <NameSheet target={editing} noun={noun} endpoint={endpoint} withActive={withActive} onClose={() => setEditing(null)} />
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.name ?? ''}?`}
      description={`Tindakan ini tidak bisa dibatalkan.`} confirmLabel="Hapus" destructive
      onConfirm={async () => { const row = deleting!; await request(`${endpoint}/${row.id}`, 'DELETE'); toast.success(`${row.name} dihapus.`) }} />
  </div>
}

function NameSheet({ target, noun, endpoint, withActive, onClose }: { target: Row | 'new' | null; noun: string; endpoint: string; withActive: boolean; onClose: () => void }) {
  const row = target && target !== 'new' ? target : null
  const [name, setName] = useState('')
  const [active, setActive] = useState(true)
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (target) { setName(row?.name ?? ''); setActive(row?.active ?? true); setError(null) } }, [target, row])

  async function save() {
    setBusy(true); setError(null)
    try {
      await request(row ? `${endpoint}/${row.id}` : endpoint, row ? 'PUT' : 'POST', { name, active })
      toast.success(row ? 'Disimpan.' : `${noun[0]!.toUpperCase() + noun.slice(1)} ${name.trim()} dibuat.`)
      onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} busy={busy} onSubmit={() => void save()}
    dirty={name !== (row?.name ?? '') || active !== (row?.active ?? true)} title={row ? `Ubah ${noun}` : `${noun[0]!.toUpperCase() + noun.slice(1)} baru`}>
    {error && error.field !== 'name' && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="named-name" label="Nama" error={error?.field === 'name' ? error.message : undefined}>
      <Input id="named-name" autoFocus value={name} maxLength={60} aria-invalid={error?.field === 'name'} onChange={(event) => setName(event.target.value)} />
    </Field>
    {withActive && row && <div className="flex items-center gap-2">
      <Switch id="named-active" checked={active} onCheckedChange={setActive} />
      <Label htmlFor="named-active" className="font-normal">Aktif (muncul di pilihan barang baru)</Label>
    </div>}
  </FormSheet>
}

export const Categories = () => <NamedList title="Kategori barang" description="Pengelompokan barang dan jasa di daftar dan laporan." noun="kategori" endpoint="/api/item-categories" withActive />
export const Units = () => <NamedList title="Satuan" description="Satuan hitung barang: pcs, kg, jam, dan seterusnya." noun="satuan" endpoint="/api/units" withActive={false} />

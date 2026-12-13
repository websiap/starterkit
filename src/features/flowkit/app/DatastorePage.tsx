/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Database, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { DatastoreEntry } from '@/features/flowkit/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'

export default function DatastorePage() {
  const { data, isLoading } = useQuery<{ entries: DatastoreEntry[] }>({ queryKey: ['/api/flowkit/datastore'] })
  const [editing, setEditing] = useState<{ key: string; rawJson: string; isNew: boolean } | null>(null)
  const [removing, setRemoving] = useState<DatastoreEntry | null>(null)
  const [busy, setBusy] = useState(false)

  const entries = data?.entries ?? []

  async function save() {
    if (!editing || !editing.key.trim()) return
    let value: unknown
    try {
      value = JSON.parse(editing.rawJson)
    } catch {
      toast.error('Nilai harus berupa JSON yang valid (contoh: "teks", 123, true, atau {"a":1}).')
      return
    }
    setBusy(true)
    try {
      await request('/api/flowkit/datastore', 'PUT', { key: editing.key.trim(), value })
      setEditing(null)
      toast.success('Entri datastore tersimpan.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan entri.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(entry: DatastoreEntry) {
    await request(`/api/flowkit/datastore/${encodeURIComponent(entry.key)}`, 'DELETE')
    toast.success('Entri datastore dihapus.')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Datastore"
        description="Penyimpanan key-value JSON persisten yang dapat dibaca dan diperbarui oleh alur Anda."
        actions={
          <Button onClick={() => setEditing({ key: '', rawJson: '""', isNew: true })}>
            <Plus className="size-4" />Tambah kunci
          </Button>
        }
      />

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg border bg-muted/40" />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={Database}
          title="Datastore masih kosong"
          description="Gunakan aksi Datastore di dalam alur atau tambahkan kunci secara manual di sini."
          action={<Button onClick={() => setEditing({ key: '', rawJson: '""', isNew: true })}><Plus className="size-4" />Tambah kunci</Button>}
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kunci</TableHead>
                <TableHead>Nilai (JSON)</TableHead>
                <TableHead>Diperbarui</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map(entry => (
                <TableRow key={entry.key}>
                  <TableCell className="font-mono text-xs font-semibold">{entry.key}</TableCell>
                  <TableCell className="max-w-md truncate font-mono text-xs text-muted-foreground">
                    {JSON.stringify(entry.value)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{date.format(new Date(entry.updated_at))}</TableCell>
                  <TableCell className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing({ key: entry.key, rawJson: JSON.stringify(entry.value, null, 2), isNew: false })}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemoving(entry)}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.isNew ? 'Tambah entri datastore' : `Edit “${editing?.key}”`}</DialogTitle>
            <DialogDescription>Masukkan nilai dalam format JSON yang valid.</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="ds-key">Kunci</Label>
                <Input
                  id="ds-key"
                  className="font-mono"
                  disabled={!editing.isNew}
                  placeholder="last_order_id"
                  value={editing.key}
                  onChange={e => setEditing({ ...editing, key: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ds-val">Nilai JSON</Label>
                <Textarea
                  id="ds-val"
                  rows={5}
                  className="font-mono text-xs"
                  value={editing.rawJson}
                  onChange={e => setEditing({ ...editing, rawJson: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>Batal</Button>
            <Button onClick={() => void save()} disabled={busy || !editing?.key.trim()}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null) }}
        destructive
        confirmLabel="Hapus"
        title={`Hapus kunci “${removing?.key ?? ''}”?`}
        description="Alur yang membaca kunci ini akan menerima nilai kosong (atau default)."
        onConfirm={() => removing && remove(removing)}
      />
    </div>
  )
}

/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import type { Folder } from './items'
import { deleteFolder, saveFolder } from './session'

/** Creates, renames, and deletes folders. */
export function Folders({ folders, onClose }: { folders: Folder[]; onClose: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Folder | null>(null)
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Kelola folder</DialogTitle>
        <DialogDescription>Folder juga tampil di aplikasi Bitwarden Anda.</DialogDescription>
      </DialogHeader>
      <NameForm label="Nama folder baru" submit={<><Plus /> Tambah</>} onSave={async name => { await saveFolder(null, name); toast.success('Folder ditambahkan.') }} />
      {folders.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Belum ada folder.</p> : <ul className="divide-y">
        {folders.map(folder => <li key={folder.id} className="flex min-h-12 items-center gap-1 py-1">
          {editing === folder.id
            ? <NameForm label={`Nama baru untuk ${folder.name}`} initial={folder.name} submit="Simpan" onCancel={() => setEditing(null)}
              onSave={async name => { await saveFolder(folder.id, name); setEditing(null); toast.success('Nama folder diganti.') }} />
            : <>
              <span className={folder.readable ? 'min-w-0 flex-1 text-sm break-words' : 'min-w-0 flex-1 text-sm text-muted-foreground italic'}>{folder.name}</span>
              {/* A name that cannot be read is not written over. */}
              {folder.readable && <Button type="button" variant="ghost" size="icon" aria-label={`Ganti nama folder ${folder.name}`} onClick={() => setEditing(folder.id)}><Pencil /></Button>}
              <Button type="button" variant="ghost" size="icon" aria-label={`Hapus folder ${folder.name}`} onClick={() => setDeleting(folder)}><Trash2 /></Button>
            </>}
        </li>)}
      </ul>}
      <ConfirmDialog open={!!deleting} onOpenChange={open => { if (!open) setDeleting(null) }} destructive title={`Hapus folder “${deleting?.name ?? ''}”?`}
        description="Item di dalamnya tidak ikut terhapus; item itu menjadi tanpa folder." confirmLabel="Hapus folder"
        onConfirm={async () => { await deleteFolder(deleting!.id); toast.success('Folder dihapus.') }} />
    </DialogContent>
  </Dialog>
}

function NameForm({ label, initial = '', submit, onSave, onCancel }: { label: string; initial?: string; submit: React.ReactNode; onSave: (name: string) => Promise<void>; onCancel?: () => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    try { await onSave(name.trim()); setName('') } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan folder.') }
    setBusy(false)
  }
  return <form onSubmit={save} className="flex w-full flex-wrap gap-2">
    <Input aria-label={label} placeholder={onCancel ? undefined : label} value={name} onChange={event => setName(event.target.value)} maxLength={200} autoComplete="off" autoFocus={!!onCancel} disabled={busy} className="min-w-0 flex-1 basis-40" />
    <Button type="submit" disabled={busy || !name.trim()}>{submit}</Button>
    {onCancel && <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>Batal</Button>}
  </form>
}

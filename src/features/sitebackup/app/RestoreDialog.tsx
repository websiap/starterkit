/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { sameAddress, SCOPE_LABELS, type Backup, type RestoreScope } from '@/features/sitebackup/contract'
import { formatBytes, formatDateTime } from '@/features/sites/app/format'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'

// SPEC section 12, TC-39: Pulihkan asks what to restore and for the site's address, typed. The dashboard makes a
// fresh backup first; the restore starts only when it is done.

const SCOPES: RestoreScope[] = ['both', 'db', 'files']
const SCOPE_HINTS: Record<RestoreScope, string> = {
  both: 'Database dan wp-content kembali seperti saat backup.',
  db: 'Pos, halaman, pengguna, dan pengaturan kembali; file tidak diubah.',
  files: 'Plugin, tema, dan unggahan kembali; database tidak diubah.',
}

export function RestoreDialog({ siteId, url, backup, onClose, onStarted }: { siteId: number; url: string; backup: Backup; onClose: () => void; onStarted: () => void }) {
  const [scope, setScope] = useState<RestoreScope>('both')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const address = url.replace(/^https?:\/\//, '').replace(/\/+$/, '')
  const matches = sameAddress(typed, url)

  async function start() {
    setBusy(true)
    try {
      await request(`/api/sites/${siteId}/restores`, 'POST', { backup: backup.id, scope, confirm: typed })
      toast.success('Backup baru dibuat dulu. Pemulihan mulai setelah backup itu berhasil.')
      onStarted()
      onClose()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Pemulihan tidak bisa dimulai.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Pulihkan backup {formatDateTime(backup.started_at)}?</DialogTitle>
        <DialogDescription>
          Isi situs diganti dengan isi backup ini ({backup.files} file, {formatBytes(backup.bytes)}; database {formatBytes(backup.db_bytes)}).
          Perubahan sejak backup itu hilang, kecuali di backup baru yang dibuat dulu sebelum pemulihan.
        </DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (matches) void start() }}>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Yang dipulihkan</legend>
          {SCOPES.map(value => <label key={value} className="flex items-start gap-2 text-sm">
            <input type="radio" name="restore-scope" value={value} checked={scope === value} onChange={() => setScope(value)} disabled={busy} className="mt-1" />
            <span><span className="font-medium">{SCOPE_LABELS[value]}</span><span className="block text-muted-foreground">{SCOPE_HINTS[value]}</span></span>
          </label>)}
        </fieldset>
        <div className="space-y-1.5">
          <Label htmlFor="restore-confirm" className="block leading-relaxed">Ketik <span className="font-mono break-all">{address}</span> untuk mengonfirmasi</Label>
          <Input id="restore-confirm" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
        </div>
        <p className="text-xs text-muted-foreground">Selama database dan file ditukar, pengunjung melihat pesan pemeliharaan singkat dari WordPress.</p>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" variant="destructive" disabled={!matches || busy}>{busy ? 'Memulai…' : 'Pulihkan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

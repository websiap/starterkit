/** @jsxImportSource react */
// A delete with its confirmation. The server decides whether it may happen and says why not.
import { useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { request } from '@/ui/shared'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'

type Props = { path: string; name: string; title: string; children: ReactNode; label?: string; done: string; onDeleted?: () => void }

export function DeleteButton({ path, name, title, children, label, done, onDeleted }: Props) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)

  async function remove() {
    setBusy(true)
    try {
      await request(path, 'DELETE')
      toast.success(done)
      onDeleted?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Belum bisa dihapus. Coba lagi.', { duration: 10_000 })
    } finally { setBusy(false); setAsking(false) }
  }

  return <>
    <Button type="button" variant={label ? 'outline' : 'ghost'} size={label ? 'default' : 'icon'} className="text-destructive" aria-label={label ? undefined : `Hapus ${name}`} onClick={() => setAsking(true)}><Trash2 />{label}</Button>
    <AlertDialog open={asking} onOpenChange={value => { if (!busy) setAsking(value) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-2">{children}</div></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={event => { event.preventDefault(); void remove() }}>{busy ? 'Menghapus…' : 'Hapus'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
}

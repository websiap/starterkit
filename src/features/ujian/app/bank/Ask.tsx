/** @jsxImportSource react */
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'

export type Asking = { title: string; text: string; off?: () => Promise<unknown>; remove: () => Promise<unknown> }
/** Asks before deleting, and offers to switch off instead (SPEC 6). */
export function AskDelete({ asking, onClose }: { asking: Asking | null; onClose: () => void }) {
  return <ConfirmDialog open={asking !== null} onOpenChange={open => { if (!open) onClose() }} destructive title={asking?.title} description={asking?.text} confirmLabel="Hapus" onConfirm={() => asking?.remove()}>
    {asking?.off && <Button type="button" variant="outline" className="justify-self-start" onClick={() => { const { off } = asking; onClose(); void off!().catch(error => toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')) }}>Nonaktifkan saja</Button>}
  </ConfirmDialog>
}
export const failed = (error: unknown) => { toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.') }

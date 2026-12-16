/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/alert-dialog'
import { Button } from '@/ui/components/button'
import { t } from '@/locale'

/**
 * Asks before an action. `onConfirm` may be async: the dialog stays open and disabled while it runs, closes when it
 * succeeds, and shows its error as a toast (staying open) when it throws.
 */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = t('Lanjutkan'), cancelLabel = t('Batal'), destructive = false, onConfirm, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => unknown
  /** Extra content between the description and the buttons (a checkbox, a summary). */
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)

  async function confirm() {
    setBusy(true)
    try { await onConfirm(); onOpenChange(false) }
    catch (error) { toast.error(error instanceof Error ? error.message : t('Gagal. Coba lagi.')) }
    finally { setBusy(false) }
  }

  return <AlertDialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
      </AlertDialogHeader>
      {children}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
        <Button variant={destructive ? 'destructive' : 'default'} disabled={busy} onClick={() => void confirm()}>{confirmLabel}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

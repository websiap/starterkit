/** @jsxImportSource react */
// Feedback patterns every page uses (SPEC "UX principles"): undo instead of confirm for what can be reversed, a
// dialog that names its effect for what cannot, and tips shown once per person.
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Lightbulb, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { useMe, usePrefs } from './me'

/**
 * A reversible action already happened: say so, with "Urungkan" for 8 seconds. `undo` puts things back; its
 * failure shows as an error toast.
 */
export function undoToast(message: string, undo: () => Promise<unknown>, clear?: () => void) {
  return toast(message, {
    duration: 8000, onDismiss: clear, onAutoClose: clear,
    action: {
      label: 'Urungkan',
      onClick: () => { undo().catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal membatalkan.')) },
    },
  })
}

/**
 * Asks before an action that cannot be undone or that changes who can see something. `effect` is one sentence on
 * what happens; `action` names the button after the action ("Rahasiakan tugas"), never "OK".
 */
export function SensitiveDialog({ open, onOpenChange, title, effect, action, destructive = false, onConfirm, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  effect: ReactNode
  action: string
  destructive?: boolean
  onConfirm: () => unknown
  children?: ReactNode
}) {
  return <ConfirmDialog open={open} onOpenChange={onOpenChange} title={title} description={effect} confirmLabel={action} destructive={destructive} onConfirm={onConfirm}>{children}</ConfirmDialog>
}

/** Whether tip `id` should still show to me, and the function that marks it seen. */
export function useTip(id: string): [boolean, () => void] {
  const { data: me } = useMe()
  const save = usePrefs()
  const visible = !!me && !me.prefs.tipsSeen.includes(id)
  return [visible, () => { void save({ tipSeen: id }).catch(() => {}) }]
}

/** A tip shown once per person; × or the button marks it seen. */
export function Tip({ id, title, children, action = 'Mengerti' }: { id: string; title: ReactNode; children: ReactNode; action?: string }) {
  const [visible, dismiss] = useTip(id)
  if (!visible) return null
  return <aside className="relative rounded-lg border border-primary/25 bg-primary/5 p-4 pr-10" aria-label="Tips">
    <button type="button" className="absolute top-3 right-3 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Tutup tips" onClick={dismiss}><X className="size-4" /></button>
    <div className="flex gap-3">
      <Lightbulb className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="space-y-2">
        <p className="font-medium">{title}</p>
        <div className="text-sm text-muted-foreground">{children}</div>
        <Button size="sm" variant="outline" onClick={dismiss}>{action}</Button>
      </div>
    </div>
  </aside>
}

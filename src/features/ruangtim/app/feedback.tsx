/** @jsxImportSource react */
// Feedback patterns every page uses (SPEC "UX principles"): undo instead of confirm for what can be reversed, a
// dialog that names its effect for what cannot, and tips shown once per person.
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { formatShortcut } from '@/ui/command/commands'
import { Lightbulb, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { useMe, usePrefs } from './me'

/** The newest undo toast still on screen: Ctrl/⌘+Z (`undoLast`) runs it. */
let last: { id: string | number; run: () => void } | null = null

/**
 * A reversible action already happened: say so, with "Urungkan" for 8 seconds. `undo` puts things back; its
 * failure shows as an error toast. The toast sits at the bottom so it never covers the controls at the top
 * right (the card sheet's header), and names the shortcut: Ctrl/⌘+Z undoes it without reaching for the button.
 */
export function undoToast(message: string, undo: () => Promise<unknown>, clear?: () => void) {
  const id: string | number = crypto.randomUUID()
  const done = () => { if (last?.id === id) last = null; clear?.() }
  const run = () => {
    if (last?.id === id) last = null
    undo().catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal membatalkan.'))
  }
  last = { id, run: () => { run(); toast.dismiss(id) } }
  return toast(message, {
    id, position: 'bottom-center', description: `${formatShortcut('mod+z')} untuk mengurungkan.`,
    duration: 8000, onDismiss: done, onAutoClose: done,
    action: { label: 'Urungkan', onClick: run },
  })
}

/** Ctrl/⌘+Z and the palette's "Urungkan": undoes the newest action whose undo toast is still on screen. */
export function undoLast() {
  if (last) last.run()
  else toast('Tidak ada yang bisa diurungkan.', { position: 'bottom-center', duration: 2000 })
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
  const pending = useRef<Promise<unknown> | null>(null)
  const [busy, setBusy] = useState(false)
  function confirm() {
    if (pending.current) return pending.current
    setBusy(true)
    pending.current = Promise.resolve().then(onConfirm).finally(() => { pending.current = null; setBusy(false) })
    return pending.current
  }
  return <ConfirmDialog open={open} onOpenChange={next => { if (!pending.current) onOpenChange(next) }} title={title} description={effect} confirmLabel={busy ? 'Memproses…' : action} destructive={destructive} onConfirm={confirm}>
    {children && <fieldset disabled={busy} aria-busy={busy}>{children}</fieldset>}
  </ConfirmDialog>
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

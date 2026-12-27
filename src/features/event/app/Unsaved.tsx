/** @jsxImportSource react */
// Unsaved input is never dropped without asking (SPEC: "Sheets and editors"). The router supports one blocker at a time,
// while a page may show several forms (the sections of Pengaturan acara, a dialog above a changed page): each form reports
// to the one guard of its page.
import { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { useUnsaved } from '@/ui/shared'

type FormState = { dirty: boolean; busy: boolean }
const Guard = createContext<{ report: (form: string, state: FormState | null) => void; leave: (to: string) => Promise<void> } | null>(null)

function useGuard() {
  const guard = useContext(Guard)
  if (!guard) throw new Error('A form that guards its input needs an UnsavedGuard above it.')
  return guard
}

/** Asks on Back, a link, and closing the tab while any form inside has unsaved input. One per page: `EventWorkspace` has it. */
export function UnsavedGuard({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const [forms, setForms] = useState<Record<string, FormState>>({})
  const bypass = useUnsaved(Object.values(forms).some((form) => form.dirty), Object.values(forms).some((form) => form.busy))
  const report = useCallback((id: string, state: FormState | null) => setForms(({ [id]: _previous, ...rest }) => state ? { ...rest, [id]: state } : rest), [])
  const leave = useCallback(async (to: string) => {
    bypass.current = true
    try { await navigate(to) } finally { bypass.current = false }
  }, [bypass, navigate])
  return <Guard.Provider value={useMemo(() => ({ report, leave }), [report, leave])}>{children}</Guard.Provider>
}

/** Goes to another page without asking: after creating or deleting what the page was about. */
export const useLeave = () => useGuard().leave

/** Whether `value` differs from what it was at first; typing and restoring the old text is no change. */
export function useChanged(value: unknown): boolean {
  const now = JSON.stringify(value)
  const [first] = useState(now)
  return now !== first
}

/**
 * Reports a form to the guard of its page. `ask(action)` is for the ways out that stay on the page: it runs `action` at
 * once, or after "Buang perubahan?" when the form is dirty. Render `question` next to the form.
 */
export function useUnsavedForm(dirty: boolean, busy: boolean) {
  const { report } = useGuard()
  const id = useId()
  const [action, setAction] = useState<(() => void) | null>(null)
  useLayoutEffect(() => {
    report(id, { dirty, busy })
    return () => report(id, null)
  }, [report, id, dirty, busy])
  const ask = (next: () => void) => {
    if (busy) return
    if (dirty) setAction(() => next)
    else next()
  }
  const question = <ConfirmDialog open={action !== null} onOpenChange={(open) => { if (!open) setAction(null) }} title="Buang perubahan?" description="Perubahan yang belum disimpan akan hilang."
    confirmLabel="Buang" cancelLabel="Lanjut mengedit" destructive onConfirm={() => action?.()} />
  return { ask, question }
}

/** A small form in a dialog; what `FormSheet` is for a rich one. `onSubmit` closes it when it succeeds. */
export function FormDialog({ title, description, dirty, busy, onSubmit, submitLabel = 'Simpan', submitDisabled = false, onClose, className, children }: {
  title: ReactNode; description: ReactNode; dirty: boolean; busy: boolean; onSubmit: () => unknown; submitLabel?: string; submitDisabled?: boolean; onClose: () => void; className?: string; children: ReactNode
}) {
  const { ask, question } = useUnsavedForm(dirty, busy)
  const close = () => ask(onClose)
  function submit(event: FormEvent) {
    event.preventDefault()
    // React passes a submit on to the form of the sheet this dialog was opened from.
    event.stopPropagation()
    if (!busy) void onSubmit()
  }
  return <>
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className={className}>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
          {children}
          <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={close}>Batal</Button><Button type="submit" disabled={busy || submitDisabled}>{submitLabel}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {question}
  </>
}

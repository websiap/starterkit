/** @jsxImportSource react */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

/**
 * A form in a right-hand sheet, for records too rich for a dialog. Closing it (Esc, the overlay, ×, Batal) with
 * unsaved changes asks first. `onSubmit` runs on Enter or the save button; the caller closes the sheet on success.
 */
export function FormSheet({ open, onOpenChange, title, description, dirty, busy = false, onSubmit, submitLabel = t('Simpan'), footer, wide = false, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** True once the form differs from what was loaded. */
  dirty: boolean
  busy?: boolean
  onSubmit: () => void
  submitLabel?: string
  /** Extra content at the left of the footer (a delete button, a status). */
  footer?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  const [asking, setAsking] = useState(false)

  function requestClose(next: boolean) {
    if (next) return onOpenChange(true)
    if (busy) return
    if (dirty) setAsking(true)
    else onOpenChange(false)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy) onSubmit()
  }

  return <>
    <Sheet open={open} onOpenChange={requestClose}>
      <SheetContent className={cn('w-full gap-0 p-0', wide ? 'sm:max-w-2xl' : 'sm:max-w-xl')}>
        <form onSubmit={submit} className="flex h-full min-h-0 flex-col">
          <SheetHeader className="border-b pr-14">
            <SheetTitle>{title}</SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">{children}</div>
          <SheetFooter className="flex-row items-center justify-between border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div>{footer}</div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => requestClose(false)}>{t('Batal')}</Button>
              <Button type="submit" disabled={busy}>{submitLabel}</Button>
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
    <ConfirmDialog open={asking} onOpenChange={setAsking} title={t('Buang perubahan?')} description={t('Perubahan yang belum disimpan akan hilang.')}
      confirmLabel={t('Buang')} cancelLabel={t('Lanjut mengedit')} destructive onConfirm={() => onOpenChange(false)} />
  </>
}

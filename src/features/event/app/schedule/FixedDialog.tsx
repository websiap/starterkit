/** @jsxImportSource react */
// A dialog whose title and buttons stay on screen while the rest scrolls, on a low laptop screen and above a phone's
// keyboard. The keyboard covers the page without changing `dvh`, so the size follows the part that is really visible.
import { useEffect, useRef, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'

const subscribe = (changed: () => void) => {
  const targets = [window.visualViewport, window]
  for (const target of targets) { target?.addEventListener('resize', changed); target?.addEventListener('scroll', changed) }
  return () => { for (const target of targets) { target?.removeEventListener('resize', changed); target?.removeEventListener('scroll', changed) } }
}
/** Top and height of the visible part; the whole window while the page is zoomed in. As text, so an unchanged one renders nothing. */
const visibleArea = () => {
  const view = window.visualViewport
  return view && view.scale === 1 ? `${Math.round(view.offsetTop)} ${Math.round(view.height)}` : `0 ${window.innerHeight}`
}

/** `alert`: a click outside does not close it. */
export function FixedDialog({ title, description, footer, busy, alert = false, onSubmit, onClose, children }: {
  title: ReactNode; description: ReactNode; footer: ReactNode; busy: boolean; alert?: boolean; onSubmit: () => unknown; onClose: () => void; children?: ReactNode
}) {
  const [top, height] = useSyncExternalStore(subscribe, visibleArea).split(' ').map(Number) as [number, number]
  const body = useRef<HTMLDivElement>(null)
  // The keyboard opened: keep the field being typed in on screen. (`transition-none`: the new size must be there already.)
  useEffect(() => { if (body.current?.contains(document.activeElement)) document.activeElement?.scrollIntoView({ block: 'center' }) }, [height])
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent role={alert ? 'alertdialog' : 'dialog'} className="flex flex-col p-0 transition-none" style={{ top: top + height / 2, maxHeight: height - 24 }}
      onInteractOutside={(e) => { if (alert) e.preventDefault() }}>
      <form className="flex min-h-0 flex-col" onSubmit={(e: FormEvent) => { e.preventDefault(); void onSubmit() }}>
        <DialogHeader className="shrink-0 px-5 pt-5 pb-3 text-left sm:px-6"><DialogTitle className="pr-6 leading-tight">{title}</DialogTitle></DialogHeader>
        <div ref={body} className="min-h-0 space-y-4 overflow-y-auto px-5 pb-4 sm:px-6">
          <DialogDescription>{description}</DialogDescription>
          {children}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3 sm:px-6">{footer}</div>
      </form>
    </DialogContent>
  </Dialog>
}

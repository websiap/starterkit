/** @jsxImportSource react */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { BrandLogo } from '@/features/brand/Logo'
import { brandOf } from '@/features/brand/brand'
import { Button } from '@/ui/components/button'
import { useSiteTitle, usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'

// Four small pages: the address and a listener are all the router they need, and none loads the bundle again.
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); addEventListener('popstate', listener); return () => { listeners.delete(listener); removeEventListener('popstate', listener) } }
export const useAddress = () => useSyncExternalStore(subscribe, () => location.pathname + location.search)
export function go(path: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', path)
  scrollTo(0, 0)
  for (const listener of listeners) listener()
}

/** The institution above every page before and after the exam. */
export function Page({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  const settings = usePublicSettings(), title = useSiteTitle(), { logo } = brandOf(settings), city = settings['ujian.city']
  return <main className="mx-auto flex min-h-svh w-full max-w-md flex-col gap-5 px-4 py-8 sm:py-12">
    <div className="flex items-center gap-3">
      {logo ? <BrandLogo logo={logo} alt="" className="h-10 w-auto max-w-32 object-contain" /> : <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-bold text-primary-foreground">{title.slice(0, 1).toUpperCase()}</span>}
      <span className="min-w-0 leading-tight"><b className="block break-words">{title}</b>{city && <span className="text-sm text-muted-foreground">{city}</span>}</span>
    </div>
    {children}
    {foot && <footer className="mt-auto pt-4 text-center text-sm text-muted-foreground">{foot}</footer>}
  </main>
}
export const Panel = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cn('rounded-xl border bg-card p-5', className)}>{children}</div>
export const ErrorLine = ({ children }: { children: ReactNode }) => children ? <p role="alert" className="text-sm text-destructive">{children}</p> : null
export const Loading = () => <p role="status" className="py-10 text-center text-sm text-muted-foreground">Memuat…</p>
export const Big = ({ className, ...props }: React.ComponentProps<typeof Button>) => <Button className={cn('h-11 w-full', className)} {...props} />

/** A dialog of the exam page: the browser's own, so it traps the focus and closes with Escape without a library. */
export function Dialog({ title, open, onClose, children, actions }: { title: string; open: boolean; onClose: () => void; children?: ReactNode; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (!dialog) return; if (open && !dialog.open) dialog.showModal(); if (!open && dialog.open) dialog.close() }, [open])
  return <dialog ref={ref} aria-label={title} onClose={onClose} onClick={event => { if (event.target === ref.current) onClose() }}
    className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85svh] w-full max-w-none overflow-auto rounded-t-2xl border bg-background p-0 text-foreground backdrop:bg-black/50 sm:inset-0 sm:m-auto sm:max-w-md sm:rounded-2xl">
    {open && <div className="space-y-4 p-5"><h2 className="text-lg font-semibold">{title}</h2>{children}<div className="flex gap-2 pt-1">{actions}</div></div>}
  </dialog>
}

/** Full screen, where the browser has it for pages (iPhones do not). Only works right after a tap. */
export const hasFullScreen = () => document.fullscreenEnabled === true
export const fullScreen = () => { if (hasFullScreen() && !document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => {}) }
export const leaveFullScreen = () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }

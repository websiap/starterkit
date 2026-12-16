/** @jsxImportSource react */
import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronUp, RotateCw } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

/**
 * The record a page shows in its drawer, kept in the page URL (`?view=<id>`): a reload, Back, or a shared link opens
 * the same record. `open(id)` adds the parameter (one history entry), `close()` removes it, other parameters stay.
 */
export function useViewParam(name = 'view') {
  const [params, setParams] = useSearchParams()
  const id = params.get(name)
  const open = useCallback((next: string | number) => setParams((current) => {
    const copy = new URLSearchParams(current)
    copy.set(name, String(next))
    return copy
  }), [name, setParams])
  const close = useCallback(() => setParams((current) => {
    const copy = new URLSearchParams(current)
    copy.delete(name)
    return copy
  }), [name, setParams])
  return { id, open, close }
}

export type DrawerTab = { id: string; label: ReactNode; content: ReactNode }

/**
 * The detail of one record in a right-hand drawer (full screen on a phone): title and status at the top, actions
 * under them, then the body or tabs. While `loading` it shows a skeleton; an `error` shows a retry button. `onPrevious`
 * and `onNext` (with ↑ ↓ buttons and the J / K keys) step through the list the drawer was opened from.
 */
export function DetailDrawer({ open, onOpenChange, title, subtitle, status, actions, tabs, children, loading = false, error, onRetry, onPrevious, onNext, wide = false }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  subtitle?: ReactNode
  /** A badge next to the title. */
  status?: ReactNode
  /** Buttons under the header (edit, print, ⋯ RowActions). */
  actions?: ReactNode
  /** Tabs under the actions; the first one is shown first. `children` is used when there are none. */
  tabs?: DrawerTab[]
  children?: ReactNode
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  onPrevious?: () => void
  onNext?: () => void
  wide?: boolean
}) {
  const [tab, setTab] = useState<string | undefined>(undefined)
  const current = tabs?.some((item) => item.id === tab) ? tab : tabs?.[0]?.id

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, select, [contenteditable="true"]') || event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'j' && onNext) { event.preventDefault(); onNext() }
    if (event.key === 'k' && onPrevious) { event.preventDefault(); onPrevious() }
  }

  const body = loading ? <div className="space-y-3 p-4">
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-32 w-full" />
    <Skeleton className="h-4 w-3/4" />
  </div> : error ? <div className="flex flex-col items-center gap-3 p-10 text-center text-sm">
    <p className="text-muted-foreground">{error}</p>
    {onRetry && <Button variant="outline" size="sm" onClick={onRetry}><RotateCw />{t('Coba lagi')}</Button>}
  </div> : tabs?.length ? <Tabs value={current} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
    <div className="border-b px-4 pb-2">
      <TabsList className="max-w-full justify-start overflow-x-auto">{tabs.map((item) => <TabsTrigger key={item.id} value={item.id} className="flex-none">{item.label}</TabsTrigger>)}</TabsList>
    </div>
    {tabs.map((item) => <TabsContent key={item.id} value={item.id} className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{item.content}</TabsContent>)}
  </Tabs> : <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent onKeyDown={onKeyDown} className={cn('w-full max-w-none gap-0 p-0', wide ? 'sm:max-w-3xl' : 'sm:max-w-2xl')}>
      <SheetHeader className="gap-2 border-b pr-14">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="min-w-0 truncate text-lg">{loading ? <Skeleton className="h-6 w-40" /> : title}</SheetTitle>
          {!loading && status}
        </div>
        {subtitle && !loading ? <SheetDescription>{subtitle}</SheetDescription> : <SheetDescription className="sr-only">{t('Detail')}</SheetDescription>}
        {(actions || onPrevious || onNext) && <div className="flex flex-wrap items-center gap-2 pt-1">
          {!loading && !error && actions}
          {(onPrevious || onNext) && <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="icon" aria-label={t('Sebelumnya (K)')} disabled={!onPrevious} onClick={onPrevious}><ChevronUp /></Button>
            <Button variant="ghost" size="icon" aria-label={t('Berikutnya (J)')} disabled={!onNext} onClick={onNext}><ChevronDown /></Button>
          </div>}
        </div>}
      </SheetHeader>
      {body}
    </SheetContent>
  </Sheet>
}

/** A label and value pair for the detail section of a drawer, laid out in a responsive grid by `DetailList`. */
export function DetailItem({ label, children, wide = false }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return <div className={cn('min-w-0 space-y-0.5', wide && 'sm:col-span-2')}>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="text-sm break-words">{children ?? '—'}</dd>
  </div>
}

export function DetailList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('grid gap-x-6 gap-y-3 sm:grid-cols-2', className)}>{children}</dl>
}

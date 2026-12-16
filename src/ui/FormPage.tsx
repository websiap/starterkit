/** @jsxImportSource react */
import { useEffect, type FormEvent, type ReactNode } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { PageHeader } from '@/ui/page'
import { useUnsaved } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

export type FormAction = {
  id: string
  label: string
  /** The big button. One action should be primary; the others go in its menu. */
  primary?: boolean
  /** Shown next to the big button instead of in the menu (Simpan draf). */
  secondary?: boolean
  disabled?: boolean
}

/**
 * A full-page form for documents too big for a sheet: header, body, and a bar stuck to the bottom with the actions
 * (`Simpan` with `Simpan & baru` and the like in its menu, a secondary `Simpan draf`, `Batal`). Ctrl/⌘+Enter runs the
 * primary action. Leaving with unsaved changes asks first; `onAction` gets `leave(go)`, which navigates without
 * asking (call it after a successful save).
 */
export function FormPage({ title, description, back, status, dirty, busy = false, actions, onAction, onCancel, footer, children, className }: {
  title: ReactNode
  description?: ReactNode
  back?: { to: string; label: string }
  /** A badge or text next to the actions (Draf, Terakhir disimpan …). */
  status?: ReactNode
  dirty: boolean
  busy?: boolean
  actions: FormAction[]
  onAction: (id: string, leave: (go: () => void) => void) => void
  onCancel?: () => void
  /** Content on the left of the action bar. */
  footer?: ReactNode
  children: ReactNode
  className?: string
}) {
  const bypass = useUnsaved(dirty, busy)
  const primary = actions.find((action) => action.primary) ?? actions[0]
  const secondary = actions.filter((action) => action.secondary && action !== primary)
  const more = actions.filter((action) => action !== primary && !action.secondary)

  function leave(go: () => void) {
    bypass.current = true
    go()
  }

  function run(id: string) {
    if (!busy) onAction(id, leave)
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && primary && !primary.disabled) {
        event.preventDefault()
        run(primary.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function submit(event: FormEvent) {
    event.preventDefault()
  }

  return <form onSubmit={submit} className={cn('flex min-h-[calc(100svh-4.75rem)] flex-col md:min-h-[calc(100svh-5.5rem)]', className)}>
    <div className="flex-1 space-y-6 pb-6">
      <PageHeader title={title} description={description} back={back} />
      {children}
    </div>
    <div className="sticky bottom-0 z-10 -mx-5 -mb-12 flex flex-wrap items-center gap-2 border-t bg-background/95 px-5 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-8 md:px-8">
      <div className="mr-auto flex min-w-0 items-center gap-2 text-sm text-muted-foreground">{footer}{status}</div>
      {onCancel && <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>{t('Batal')}</Button>}
      {secondary.map((action) => <Button key={action.id} type="button" variant="outline" disabled={busy || action.disabled} onClick={() => run(action.id)}>{action.label}</Button>)}
      {primary && <div className="flex">
        <Button type="button" title="Ctrl/⌘ + Enter" disabled={busy || primary.disabled} onClick={() => run(primary.id)} className={cn(more.length && 'rounded-r-none')}>
          {busy && <Loader2 className="animate-spin" />}{primary.label}
        </Button>
        {more.length > 0 && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="icon" disabled={busy} aria-label={t('Pilihan simpan lainnya')} className="rounded-l-none border-l border-primary-foreground/20"><ChevronDown /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {more.map((action) => <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={() => run(action.id)}>{action.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>}
    </div>
  </form>
}

/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Drawer as Vaul } from 'vaul'
import { cn } from '@/ui/utils'

/**
 * A bottom drawer for phones: a grab handle, dragged down to close (or tapped outside), with the starter's colors.
 * Built on `vaul`, which sits on the same dialog library as the starter's sheets, so the Back-button hook
 * (dialog-back.ts) and Escape work with it as with any dialog.
 */
export function Drawer({ open, onOpenChange, title, description, className, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Read by screen readers only. */
  description: string
  className?: string
  children: ReactNode
}) {
  return (
    <Vaul.Root open={open} onOpenChange={onOpenChange}>
      <Vaul.Portal>
        <Vaul.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Vaul.Content className={cn('fixed inset-x-0 bottom-0 z-50 mt-24 flex max-h-[85dvh] flex-col rounded-t-xl border-t bg-background pb-[env(safe-area-inset-bottom)] outline-none', className)}>
          <Vaul.Handle className="mt-3 mb-1 !h-1.5 !w-12 shrink-0 !bg-muted-foreground/30" />
          <Vaul.Title className="px-4 pt-2 pb-1 text-base font-semibold">{title}</Vaul.Title>
          <Vaul.Description className="sr-only">{description}</Vaul.Description>
          <div className="min-h-0 flex-1 overflow-y-auto pb-2">{children}</div>
        </Vaul.Content>
      </Vaul.Portal>
    </Vaul.Root>
  )
}

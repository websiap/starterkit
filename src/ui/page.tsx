/** @jsxImportSource react */
import type { ComponentType, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { cn } from '@/ui/utils'

/** The head of an SPA page: title, one sentence on what the page is for, and its actions on the right. */
export function PageHeader({ title, description, actions, back, className }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** A link above the title, back to the parent page. */
  back?: { to: string; label: string }
  className?: string
}) {
  return <div className={cn('space-y-2', className)}>
    {back && <Link to={back.to} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />{back.label}</Link>}
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </div>
}

/** What a page or section shows before it has anything: what the feature is for, and its first action. */
export function EmptyState({ icon: Icon, title, description, action, className }: {
  icon?: ComponentType<{ className?: string }>
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return <div className={cn('flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center', className)}>
    {Icon && <div className="flex size-11 items-center justify-center rounded-full bg-muted"><Icon className="size-5 text-muted-foreground" /></div>}
    <div className="max-w-sm space-y-1">
      <p className="font-medium">{title}</p>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
    </div>
    {action}
  </div>
}

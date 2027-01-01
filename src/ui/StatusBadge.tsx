/** @jsxImportSource react */
import type { LucideIcon } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { cn } from '@/ui/utils'

/** Semantic colour tones mapped to accessible `Badge` variants (>= 4.5:1 text contrast in both themes). */
export type StatusTone = 'success' | 'warning' | 'destructive' | 'neutral' | 'info'

export type StatusMeta = {
  /** Text describing the status. Colour is never used alone. */
  label: string
  tone: StatusTone
  icon?: LucideIcon
}

/** Record mapping every member of a status union `T` to its label and tone; missing keys are type errors. */
export type StatusMap<T extends string> = Record<T, StatusMeta>

export const STATUS_TONE_VARIANT = {
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
  neutral: 'secondary',
  info: 'info',
} as const satisfies Record<StatusTone, 'success' | 'warning' | 'destructive' | 'secondary' | 'info'>

type StatusBadgeProps<T extends string> = {
  status: T
  map: StatusMap<T>
  /** Shows the optional icon from the status map entry (decorative, text label is always shown). */
  showIcon?: boolean
  className?: string
}

/**
 * Renders a typed status badge from a `StatusMap<T>`.
 * Missing a status in `map` or passing an unknown `status` is a compile-time type error.
 */
export function StatusBadge<T extends string>({ status, map, showIcon = false, className }: StatusBadgeProps<T>) {
  const entry = (map as Record<string, StatusMeta | undefined>)[status]
  if (!entry) {
    return (
      <Badge
        data-slot="status-badge"
        data-tone="neutral"
        variant="secondary"
        className={cn(className)}
      >
        {status}
      </Badge>
    )
  }
  const Icon = showIcon ? entry.icon : undefined
  return (
    <Badge
      data-slot="status-badge"
      data-tone={entry.tone}
      variant={STATUS_TONE_VARIANT[entry.tone]}
      className={cn(className)}
    >
      {Icon && <Icon aria-hidden="true" />}
      {entry.label}
    </Badge>
  )
}

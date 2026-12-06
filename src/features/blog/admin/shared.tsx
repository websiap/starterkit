/** @jsxImportSource react */
// Pieces shared by the blog's admin pages.
import type { ReactNode } from 'react'
import { Badge } from '@/ui/components/badge'
import { Label } from '@/ui/components/label'
import { usePublicSettings } from '@/ui/site'
import { RequestError } from '@/ui/shared'
import { DEFAULT_TIME_ZONE, STATE_LABELS, type FieldErrors, type PostState } from '@/features/blog/contract'

/** The blog's time zone (setting `blog.timeZone`). */
export const useTimeZone = (): string => usePublicSettings()['blog.timeZone'] ?? DEFAULT_TIME_ZONE

export const SELECT = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50'

export function Field({ id, label, error, hint, children }: { id: string; label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {error ? <p id={`${id}-error`} className="text-xs text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

export function StateBadge({ state }: { state: PostState }) {
  return <Badge variant={state === 'published' ? 'success' : state === 'scheduled' ? 'warning' : 'secondary'}>{STATE_LABELS[state]}</Badge>
}

/** Field errors of a failed request (`{ error, fields }`), or none. */
export const fieldsOf = (error: unknown): FieldErrors =>
  error instanceof RequestError && error.data && typeof error.data === 'object' && 'fields' in error.data ? (error.data as { fields: FieldErrors }).fields : {}

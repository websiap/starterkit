/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Label } from '@/ui/components/label'
import { cn } from '@/ui/utils'

/** A label above a control, with an optional hint below. */
export function Field({ label, htmlFor, hint, className, children }: { label: ReactNode; htmlFor: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

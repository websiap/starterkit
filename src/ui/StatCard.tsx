/** @jsxImportSource react */
import type { ComponentType, ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'
import { LOCALE, t } from '@/locale'

const percent = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/** The change from `previous` to `current` as a fraction (0.12 = 12%); null when there is nothing to compare with. */
export function change(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined) return null
  if (previous === 0) return current === 0 ? 0 : null
  return (current - previous) / previous
}

/** One KPI tile: a label, a value, and optionally its change against the previous period. */
export function StatCard({ label, value, delta, hint, icon: Icon, loading = false, className }: {
  label: string
  value: ReactNode
  /** From `change()`: 0 shows "Tidak berubah"; null or undefined shows nothing. */
  delta?: number | null
  hint?: ReactNode
  icon?: ComponentType<{ className?: string }>
  loading?: boolean
  className?: string
}) {
  return <div className={cn('space-y-2 rounded-lg border bg-card p-4', className)}>
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{label}</span>
      {Icon && <Icon className="size-4" />}
    </div>
    {loading ? <Skeleton className="h-8 w-24" /> : <div className="text-2xl font-semibold tabular-nums">{value}</div>}
    {!loading && (delta !== null && delta !== undefined || hint) && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {delta !== null && delta !== undefined && <Delta value={delta} />}
      {hint && <span>{hint}</span>}
    </div>}
  </div>
}

function Delta({ value }: { value: number }) {
  if (Math.abs(value) < 0.0005) return <span>{t('Tidak berubah')}</span>
  const up = value > 0
  const Arrow = up ? ArrowUpRight : ArrowDownRight
  return <span className={cn('inline-flex items-center gap-0.5 font-medium', up ? 'text-success' : 'text-destructive')}>
    <Arrow className="size-3.5" />{percent.format(value)}
  </span>
}

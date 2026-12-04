/** @jsxImportSource react */
import { Badge } from '@/ui/components/badge'
import { cn } from '@/ui/utils'
import { LINE_STATE_LABEL, rupiah, type LineState } from '../contract'

const STATE_CLASS: Record<LineState, string> = {
  belum: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300',
  sebagian: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300',
  lunas: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300',
  lebih: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300',
}

/** A line's state (SPEC 5.4) as a coloured badge; an overpaid line says by how much. */
export function LineBadge({ state, remaining }: { state: LineState; remaining?: number }) {
  return <Badge variant="outline" className={cn('whitespace-nowrap', STATE_CLASS[state])}>
    {state === 'lebih' && remaining !== undefined ? `Lebih bayar ${rupiah(-remaining)}` : LINE_STATE_LABEL[state]}
  </Badge>
}

/** A rupiah amount, right-aligned and tabular. */
export const Money = ({ value, className }: { value: number; className?: string }) => <span className={cn('whitespace-nowrap tabular-nums', className)}>{rupiah(value)}</span>

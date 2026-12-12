/** @jsxImportSource react */
// The few rules every Ruang Tim page follows, so screens line up:
// - two widths: reading pages `max-w-3xl`, left-aligned like the starter's Pengelolaan pages; boards, lists, tables,
//   and every room tab the full width;
// - one toolbar for a room tab: views and filters on the left, "Arsip" last among them, the main action on the right;
// - one loading block, the height of what it stands for.
import type { ReactNode } from 'react'
import { Archive } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { cn } from '@/ui/utils'

/** A room tab's toolbar: `children` (views, filters, `ArchiveToggle`) on the left, `action` on the right. */
export function Toolbar({ children, action, className }: { children?: ReactNode; action?: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-2', className)}>
    {children}
    {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
  </div>
}

/** "Arsip": shows what was archived instead of the live items. */
export function ArchiveToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return <Button variant={on ? 'secondary' : 'ghost'} size="sm" aria-pressed={on} onClick={() => onChange(!on)}>
    <Archive /><span className="hidden sm:inline">Arsip</span>
  </Button>
}

/** What stands in for a list or block while it loads. */
export function Loading({ className = 'h-32' }: { className?: string }) {
  return <Skeleton role="status" aria-label="Memuat" className={cn('w-full rounded-lg', className)} />
}

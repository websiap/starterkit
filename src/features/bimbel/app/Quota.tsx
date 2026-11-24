/** @jsxImportSource react */
import { cn } from '@/ui/utils'

/** Students against the quota: a bar that turns amber when nearly full and red when full. */
export function Quota({ used, quota, className }: { used: number; quota: number; className?: string }) {
  const full = used >= quota
  return (
    <div className={cn('flex min-w-28 items-center gap-2', className)} title={`${used} dari ${quota} siswa aktif`}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={quota} aria-valuenow={used} aria-label="Kuota siswa">
        <div className={cn('h-full rounded-full', full ? 'bg-destructive' : used >= quota - 1 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${Math.min(100, (used / quota) * 100)}%` }} />
      </div>
      <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{used}/{quota}</span>
    </div>
  )
}

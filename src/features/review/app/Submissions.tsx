/** @jsxImportSource react */
import { MessageSquareWarning } from 'lucide-react'
import type { Submission } from '@/features/review/contract'
import { weekdayClock } from '@/features/attendance/app/format'
import type { Timezone } from '@/features/common/time'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'

const STATUS: Record<Submission['status'], { label: string; variant: 'secondary' | 'success' | 'destructive' | 'outline' }> = {
  pending: { label: 'Menunggu', variant: 'secondary' },
  approved: { label: 'Disetujui', variant: 'success' },
  rejected: { label: 'Ditolak', variant: 'destructive' },
  resolved: { label: 'Ditangani', variant: 'success' },
  dismissed: { label: 'Ditutup', variant: 'outline' },
}

/** What the employee sent to the admin this week and the answer, and the way to report something else. */
export function Submissions({ items, timezone, onReport }: { items: Submission[]; timezone: Timezone; onReport: () => void }) {
  return <section className="rounded-2xl bg-card px-4 py-3 shadow-sm" aria-labelledby="submissions-title">
    <div className="flex items-center justify-between gap-3">
      <h2 id="submissions-title" className="font-semibold">Ada masalah absen?</h2>
      <Button variant="outline" size="sm" onClick={onReport}><MessageSquareWarning />Lapor ke admin</Button>
    </div>
    {items.length > 0 && <ul className="mt-3 divide-y border-t" aria-label="Kiriman Anda minggu ini">
      {items.map((item) => <li key={item.id} className="space-y-1 py-3 text-sm last:pb-1">
        <div className="flex items-start justify-between gap-3"><span className="font-medium">{item.label}</span><Badge variant={STATUS[item.status].variant}>{STATUS[item.status].label}</Badge></div>
        <p className="text-muted-foreground tabular-nums">{weekdayClock(timezone).format(new Date(item.at))}</p>
        {item.note && <p className="break-words">Admin: {item.note}</p>}
      </li>)}
    </ul>}
  </section>
}

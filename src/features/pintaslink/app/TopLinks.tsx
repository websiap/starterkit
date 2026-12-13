/** @jsxImportSource react */
import { Link as RouterLink } from 'react-router-dom'
import type { Stats } from '@/features/pintaslink/contract'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { number } from './StatsView'

/** The most visited links of the period, each leading to its own statistics. */
export function TopLinks({ top }: { top: Stats['top'] }) {
  return <Card>
    <CardHeader><CardTitle>Link teratas</CardTitle></CardHeader>
    <CardContent>
      {top.length === 0 && <p className="text-sm text-muted-foreground">Belum ada data.</p>}
      <ol className="divide-y">{top.map((link) => <li key={link.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
        <RouterLink to={`/app/links/${link.id}`} className="min-w-0 hover:text-primary"><span className="block truncate font-medium">{link.title}</span><span className="block truncate text-muted-foreground">/{link.code}</span></RouterLink>
        <span className="shrink-0 tabular-nums">{number.format(link.visits)} kunjungan</span>
      </li>)}</ol>
    </CardContent>
  </Card>
}

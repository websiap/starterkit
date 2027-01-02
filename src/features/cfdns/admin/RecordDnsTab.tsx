/** @jsxImportSource react */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { OverviewTabProps } from '@/features/cf/admin/tabs'
import { CopyButton, shortAccountName, TableSkeleton } from '@/features/cf/admin/shared'
import type { RecordHit } from '@/features/cfdns/contract'
import { Badge } from '@/ui/components/badge'
import { Card } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

function useRecordHits({ q, account }: OverviewTabProps) {
  const term = q.trim()
  const query = useQuery<RecordHit[]>({
    queryKey: [`/api/admin/cfdns/search?q=${encodeURIComponent(term)}`],
    enabled: term.length >= 2,
  })
  const rows = useMemo(() => (query.data ?? []).filter((h) => !account || h.account_id === account), [query.data, account])
  return { ...query, term, rows }
}

export function useRecordDnsCount(props: OverviewTabProps) {
  const { data, term, rows } = useRecordHits(props)
  if (term.length < 2 || !data) return undefined
  return rows.length
}

/** The overview's "Record DNS" tab: shown when searching (>= 2 chars), covering record names and contents (IPs, targets). */
export default function RecordDnsTab(props: OverviewTabProps) {
  const { data, error, term, rows } = useRecordHits(props)
  return <Card className="gap-0 py-0">
    <div className="sm:hidden">
      {term.length >= 2 && !data && !error && <div className="divide-y">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-36" /></div>)}
      </div>}
      {rows.length > 0 && <ul role="list" className="divide-y">
        {rows.map((h) => <li key={h.record_id} className="space-y-1.5 p-4">
          <div className="flex items-start gap-2">
            <Badge variant="secondary" className="shrink-0">{h.type}</Badge>
            <Link className="min-w-0 flex-1 break-all text-sm font-medium hover:underline" to={`/admin/dns?zone=${h.zone_id}&q=${encodeURIComponent(h.name)}`}>{h.name}</Link>
          </div>
          <div className="flex items-start gap-1">
            <span className="min-w-0 flex-1 break-all font-mono text-xs text-foreground" title={h.content}>{h.content}</span>
            <CopyButton text={h.content} label={`Salin isi ${h.name}`} successMessage="Isi record disalin" />
          </div>
          <div className="break-all text-xs text-muted-foreground" title={h.account_name}>{shortAccountName(h.account_name)}</div>
        </li>)}
      </ul>}
      {data && !rows.length && <div className="px-4 py-8 text-center text-sm text-muted-foreground">Tidak ada record DNS yang cocok.</div>}
      {error && <div className="px-4 py-8 text-center text-sm text-destructive">{error.message}</div>}
    </div>
    <div className="hidden sm:block"><Table>
      <TableHeader><TableRow><TableHead>Tipe</TableHead><TableHead>Nama</TableHead><TableHead>Isi</TableHead><TableHead>Akun</TableHead></TableRow></TableHeader>
      <TableBody>
        {term.length >= 2 && !data && !error && <TableSkeleton columns={4} rows={4} />}
        {rows.map((h) => <TableRow key={h.record_id}>
          <TableCell><Badge variant="secondary">{h.type}</Badge></TableCell>
          <TableCell><Link className="font-medium hover:underline" to={`/admin/dns?zone=${h.zone_id}&q=${encodeURIComponent(h.name)}`}>{h.name}</Link></TableCell>
          <TableCell className="max-w-96">
            <div className="flex items-center gap-1">
              <span className="truncate font-mono text-xs" title={h.content}>{h.content}</span>
              <CopyButton text={h.content} label={`Salin isi ${h.name}`} successMessage="Isi record disalin" />
            </div>
          </TableCell>
          <TableCell className="text-muted-foreground" title={h.account_name}>{shortAccountName(h.account_name)}</TableCell>
        </TableRow>)}
        {data && !rows.length && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Tidak ada record DNS yang cocok.</TableCell></TableRow>}
        {error && <TableRow><TableCell colSpan={4} className="py-8 text-center text-destructive">{error.message}</TableCell></TableRow>}
      </TableBody>
    </Table></div>
  </Card>
}

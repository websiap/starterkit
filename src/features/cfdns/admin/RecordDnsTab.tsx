/** @jsxImportSource react */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { OverviewTabProps } from '@/features/cf/admin/tabs'
import { CopyButton, shortAccountName, TableSkeleton, useDebounced } from '@/features/cf/admin/shared'
import type { RecordHit } from '@/features/cfdns/contract'
import { Badge } from '@/ui/components/badge'
import { Card } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

function useRecordHits({ q, account }: OverviewTabProps) {
  const term = useDebounced(q.trim(), 250)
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
    <Table>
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
    </Table>
  </Card>
}

/** @jsxImportSource react */
import { useInfiniteQuery } from '@tanstack/react-query'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'
import type { AuditPage } from '../../contract'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'medium' })

/** The audit trail at `url`, newest first, with a button for older entries. */
export default function AuditList({ url, showOutlet }: { url: string; showOutlet: boolean }) {
  const audit = useInfiniteQuery<AuditPage, Error, { pages: AuditPage[] }, string[], number | null>({
    queryKey: [url], initialPageParam: null,
    queryFn: ({ pageParam }) => request<AuditPage>(`${url}${url.includes('?') ? '&' : '?'}limit=50${pageParam === null ? '' : `&before=${pageParam}`}`),
    getNextPageParam: (last) => last.nextBefore,
  })
  const rows = audit.data?.pages.flatMap((p) => p.rows) ?? []
  return <div className="space-y-3">
    {audit.isPending && <Skeleton className="h-40 w-full" />}
    {audit.isError && <Alert variant="destructive" role="alert"><AlertDescription>{audit.error.message}</AlertDescription></Alert>}
    {audit.data && <Table>
      <TableHeader><TableRow><TableHead>Waktu</TableHead>{showOutlet && <TableHead>Outlet</TableHead>}<TableHead>Oleh</TableHead><TableHead>Aksi</TableHead><TableHead>Rincian</TableHead><TableHead>Alasan</TableHead></TableRow></TableHeader>
      <TableBody>
        {!rows.length && <TableRow><TableCell colSpan={showOutlet ? 6 : 5} className="text-center text-muted-foreground">Belum ada riwayat.</TableCell></TableRow>}
        {rows.map((r) => <TableRow key={r.id}>
          <TableCell className="whitespace-nowrap">{when.format(new Date(r.at))}</TableCell>{showOutlet && <TableCell>{r.outletCode ?? '—'}</TableCell>}
          <TableCell>{r.actorName}</TableCell><TableCell className="font-mono text-xs">{r.action}</TableCell><TableCell>{r.detail ?? (r.entityId ? `${r.entity} ${r.entityId}` : r.entity)}</TableCell><TableCell>{r.reason ?? ''}</TableCell>
        </TableRow>)}
      </TableBody>
    </Table>}
    {audit.hasNextPage && <Button variant="outline" disabled={audit.isFetchingNextPage} onClick={() => void audit.fetchNextPage()}>{audit.isFetchingNextPage ? 'Memuat…' : 'Muat yang lebih lama'}</Button>}
  </div>
}

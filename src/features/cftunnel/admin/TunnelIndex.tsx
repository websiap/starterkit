/** @jsxImportSource react */
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Cable, ChevronRight, Cloud, HardDrive } from 'lucide-react'
import type { Tunnel } from '@/features/cftunnel/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Card } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'

export function StatusBadge({ status, conns }: { status: string; conns: number }) {
  if (status === 'healthy') return <Badge variant="success"><span className="size-1.5 rounded-full bg-success" />sehat · {conns} koneksi</Badge>
  if (status === 'degraded') return <Badge variant="warning"><span className="size-1.5 rounded-full bg-warning" />menurun · {conns} koneksi</Badge>
  if (status === 'down') return <Badge variant="destructive"><span className="size-1.5 rounded-full bg-destructive" />terputus</Badge>
  return <Badge variant="outline">tidak aktif</Badge>
}

/** /admin/tunnel: every tunnel of every account, from the snapshot. */
export default function TunnelIndex() {
  const { data, error } = useQuery<Tunnel[]>({ queryKey: ['/api/admin/cftunnel/tunnels'] })
  const navigate = useNavigate()
  return <div className="space-y-6">
    <PageHeader title="Tunnel" description="Cloudflare Tunnel di semua akun. Buka satu tunnel untuk mengedit route-nya; semua hostname ada di tab Hostname tunnel pada Ringkasan." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {data && !data.length ? <EmptyState icon={Cable} title="Belum ada tunnel" description="Tunnel muncul setelah sinkronisasi, untuk akun yang tokennya punya izin Cloudflare Tunnel." />
    : <Card className="gap-0 py-0"><Table>
      <TableHeader><TableRow><TableHead>Tunnel</TableHead><TableHead>Akun</TableHead><TableHead>Status</TableHead><TableHead>Konfigurasi</TableHead><TableHead className="text-right">Route</TableHead><TableHead /></TableRow></TableHeader>
      <TableBody>
        {data?.map((t) => <TableRow key={t.tunnel_id} className="cursor-pointer" onClick={() => navigate(`/admin/tunnel/${t.account_id}/${t.tunnel_id}`)}>
          <TableCell><div className="font-medium">{t.name}</div><div className="font-mono text-xs text-muted-foreground">{t.tunnel_id.slice(0, 8)}…</div></TableCell>
          <TableCell className="text-muted-foreground">{t.account_name}</TableCell>
          <TableCell><StatusBadge status={t.status} conns={t.conns} /></TableCell>
          <TableCell>{t.managed === 'local'
            ? <Badge variant="outline" title="Config ada di cloudflared, tidak bisa diedit lewat API"><HardDrive />lokal · hanya baca</Badge>
            : <Badge variant="secondary"><Cloud />remote{t.version != null && ` · v${t.version}`}</Badge>}</TableCell>
          <TableCell className="text-right tabular-nums">{t.routes}</TableCell>
          <TableCell className="text-right"><ChevronRight className="inline size-4 text-muted-foreground" /></TableCell>
        </TableRow>)}
      </TableBody>
    </Table></Card>}
  </div>
}

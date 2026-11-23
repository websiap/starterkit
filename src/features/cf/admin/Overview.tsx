/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Building2, Globe, KeyRound, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import type { Overview as Data } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { relative } from './shared'

const PROBLEM: Record<string, string> = {
  invalid: 'Cloudflare menolak tokennya; data dari sinkron terakhir',
  error: 'sinkron terakhir gagal',
  partial: 'sebagian dilewati',
}

/** The admin home (docs/cf-manager/SPEC.md "Navigation"): every account at once, read from the snapshot. */
export default function Overview() {
  const { data, error } = useQuery<Data>({ queryKey: ['/api/admin/cf/overview'], refetchInterval: (q) => (q.state.data?.queued ? 3000 : false) })
  const [q, setQ] = useState('')
  const [account, setAccount] = useState('')
  const sync = useMutation({
    mutationFn: () => request<{ queued: number }>('/api/admin/cf/sync', 'POST', {}),
    onSuccess: ({ queued }) => toast.success(queued ? `${queued} akun masuk antrean sinkron.` : 'Tidak ada akun yang bisa disinkronkan.'),
    onError: (e) => toast.error(e.message),
  })
  const accounts = useMemo(() => [...new Map((data?.zones ?? []).map((z) => [z.account_id, z.account_name]))].sort((a, b) => a[1].localeCompare(b[1])), [data])
  const zones = (data?.zones ?? []).filter((z) => (!account || z.account_id === account) && (!q || `${z.name} ${z.account_name}`.toLowerCase().includes(q.toLowerCase())))

  const status = data ? `${data.queued ? `Menyinkronkan, ${data.queued} akun menunggu. ` : ''}Terakhir ${relative(data.last_sync)}${data.next_sync && !data.queued ? `; berikutnya ${relative(data.next_sync)}` : ''}.` : ''
  return <div className="space-y-6">
    <PageHeader title="Ringkasan" description={<>Semua akun dalam satu tempat, dibaca dari snapshot. {status}</>}
      actions={<Button variant="outline" disabled={sync.isPending || !data?.accounts} onClick={() => sync.mutate()}><RefreshCw className={data?.queued ? 'animate-spin' : ''} />Sinkronkan semua</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Akun" value={data?.accounts ?? '–'} icon={Building2} loading={!data && !error} />
      <StatCard label="Token" value={data?.tokens ?? '–'} icon={KeyRound} loading={!data && !error} />
      <StatCard label="Domain" value={data?.zones.length ?? '–'} icon={Globe} loading={!data && !error} />
    </div>

    {!!data?.problems.length && <Alert className="border-warning/40 bg-warning/10">
      <TriangleAlert className="text-warning" />
      <AlertDescription className="space-y-1">
        {data.problems.map((p) => <div key={p.account_id}><b>{p.name}</b>: {PROBLEM[p.status] ?? p.status}{p.error && p.status !== 'invalid' ? ` (${p.error})` : ''}. <Link className="underline underline-offset-2" to={`/admin/akun#token-${p.token_id}`}>Lihat token</Link></div>)}
      </AlertDescription>
    </Alert>}

    {data && !data.accounts ? <EmptyState icon={KeyRound} title="Belum ada akun Cloudflare" description="Tambahkan API Token; akun dan domainnya ditemukan otomatis."
      action={<Button asChild><Link to="/admin/akun">Tambah token</Link></Button>} />
    : <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 font-medium"><Globe className="size-4" />Domain <span className="text-sm text-muted-foreground tabular-nums">{zones.length}</span></h2>
        <div className="relative min-w-60 flex-1"><Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" /><Input className="pl-8" placeholder="Cari domain atau akun…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Akun">
          <option value="">Semua akun</option>
          {accounts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <Card className="py-0">
        <Table>
          <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Akun</TableHead><TableHead>Plan</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {zones.map((z) => <TableRow key={z.zone_id}>
              <TableCell className="font-medium"><Link className="hover:underline" to={`/admin/dns/${z.account_id}/${z.zone_id}`}>{z.name}</Link></TableCell>
              <TableCell className="text-muted-foreground">{z.account_name}</TableCell>
              <TableCell>{z.plan || '–'}</TableCell>
              <TableCell>{z.status === 'active' ? <Badge variant="success">aktif</Badge> : <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}</TableCell>
            </TableRow>)}
            {data && !zones.length && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Tidak ada domain yang cocok.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </div>}
  </div>
}

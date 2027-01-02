/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Activity, Loader2, RotateCw, Unplug } from 'lucide-react'
import { toast } from 'sonner'
import { shortAccountName, TableSkeleton } from '@/features/cf/admin/shared'
import type { OverviewTabProps } from '@/features/cf/admin/tabs'
import type { CheckResult, HostnameRow } from '@/features/cftunnel/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { request } from '@/ui/shared'

const BATCH = 8 // the check route's limit per request

function filterHostnames(data: HostnameRow[] | undefined, { q, account }: OverviewTabProps) {
  const term = q.trim().toLowerCase()
  return (data ?? []).filter((h) => (!account || h.account_id === account)
    && (!term || `${h.hostname}${h.path} ${h.service} ${h.tunnel_name} ${h.account_name}`.toLowerCase().includes(term)))
}

export function useHostnameCount(props: OverviewTabProps) {
  const { data } = useQuery<HostnameRow[]>({ queryKey: ['/api/admin/cftunnel/hostnames'] })
  return useMemo(() => (data ? filterHostnames(data, props).length : undefined), [data, props.q, props.account])
}

/** The overview's "Hostname tunnel" tab: every ingress hostname, with a status check run from the Worker. */
export default function HostnamesTab({ q, account }: OverviewTabProps) {
  const { data, error } = useQuery<HostnameRow[]>({ queryKey: ['/api/admin/cftunnel/hostnames'] })
  const [status, setStatus] = useState<Record<string, CheckResult | 'checking'>>({})
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const rows = useMemo(() => filterHostnames(data, { q, account }), [data, q, account])

  async function check(hosts: string[], trackBatch = false) {
    const unique = [...new Set(hosts)]
    if (!unique.length) return
    setStatus((s) => ({ ...s, ...Object.fromEntries(unique.map((h) => [h, 'checking' as const])) }))
    if (trackBatch) setProgress({ done: 0, total: unique.length })
    try {
      for (let i = 0; i < unique.length; i += BATCH) {
        const batch = unique.slice(i, i + BATCH)
        try {
          const results = await request<CheckResult[]>('/api/admin/cftunnel/check', 'POST', { hostnames: batch })
          setStatus((s) => ({ ...s, ...Object.fromEntries(results.map((r) => [r.hostname, r])) }))
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Cek gagal.')
          setStatus((s) => Object.fromEntries(Object.entries(s).filter(([h]) => !batch.includes(h))))
        }
        if (trackBatch) setProgress({ done: Math.min(unique.length, i + batch.length), total: unique.length })
      }
    } finally {
      if (trackBatch) setProgress(null)
    }
  }

  const dot = (h: HostnameRow) => {
    const s = status[h.hostname]
    if (!s) return <Button variant="ghost" size="sm" onClick={() => void check([h.hostname])}>Cek</Button>
    if (s === 'checking') return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />mengecek</span>
    return <span className="inline-flex items-center gap-2 text-xs" title={s.error ?? (s.status === 530 ? 'Error 1033: tunnel tidak terhubung' : undefined)}>
      <span className={`size-2 rounded-full ${s.online ? 'bg-success' : 'bg-destructive'}`} />
      <span className="tabular-nums">{s.status ?? 'gagal'}{s.ms != null && ` · ${s.ms} ms`}{s.colo && ` · ${s.colo}`}</span>
      <Button variant="ghost" size="icon" className="size-6" aria-label={`Cek ulang ${h.hostname}`} onClick={() => void check([h.hostname])}><RotateCw className="size-3" /></Button>
    </span>
  }

  return <Card className="gap-0 py-0">
    <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm text-muted-foreground">
      <span className="tabular-nums">{data ? `${rows.length} hostname` : 'Memuat hostname…'}</span>
      <Button variant="ghost" size="sm" disabled={!rows.length || progress !== null} onClick={() => void check(rows.map((h) => h.hostname), true)}>
        {progress ? <><Loader2 className="animate-spin" />Mengecek {progress.done}/{progress.total}…</> : <><Activity />Cek semua</>}
      </Button>
    </div>
    <div className="sm:hidden">
      {!data && !error && <div className="divide-y">
        {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-36" /></div>)}
      </div>}
      {rows.length > 0 && <ul role="list" className="divide-y">
        {rows.map((h) => <li key={`${h.tunnel_id}|${h.hostname}|${h.path}`} className="space-y-1.5 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {h.tunnel_status === 'down' && <Unplug className="size-4 shrink-0 text-destructive" aria-label="Tunnel terputus" />}
                <a className="min-w-0 break-all text-sm font-medium hover:underline" href={`https://${h.hostname.replace(/^\*\./, '')}`} target="_blank" rel="noreferrer">{h.hostname}</a>
                {h.path && <span className="break-all text-sm text-muted-foreground">{h.path}</span>}
              </div>
              {!h.in_zone && <Badge variant="warning" title="Domainnya bukan zone akun ini: DNS diurus di luar aplikasi">di luar akun</Badge>}
            </div>
            <div className="-mt-1 -mr-1.5 shrink-0">{dot(h)}</div>
          </div>
          <div className="break-all font-mono text-xs text-muted-foreground">{h.service}</div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <Link className="min-w-0 break-all hover:underline" to={`/admin/tunnel/${h.account_id}/${h.tunnel_id}`}>{h.tunnel_name}</Link>
            {h.managed === 'local' && <Badge variant="outline">lokal</Badge>}
            <span>·</span>
            <span className="min-w-0 break-all" title={h.account_name}>{shortAccountName(h.account_name)}</span>
          </div>
        </li>)}
      </ul>}
      {data && !rows.length && <div className="px-4 py-8 text-center text-sm text-muted-foreground">Tidak ada hostname yang cocok.</div>}
      {error && <div className="px-4 py-8 text-center text-sm text-destructive">{error.message}</div>}
    </div>
    <div className="hidden sm:block"><Table>
      <TableHeader><TableRow><TableHead className="w-8" /><TableHead>Hostname</TableHead><TableHead>Service</TableHead><TableHead>Tunnel</TableHead><TableHead>Akun</TableHead><TableHead className="text-right">Status</TableHead></TableRow></TableHeader>
      <TableBody>
        {!data && !error && <TableSkeleton columns={6} rows={5} />}
        {rows.map((h) => <TableRow key={`${h.tunnel_id}|${h.hostname}|${h.path}`}>
          <TableCell>{h.tunnel_status === 'down' && <Unplug className="size-4 text-destructive" aria-label="Tunnel terputus" />}</TableCell>
          <TableCell>
            <a className="font-medium hover:underline" href={`https://${h.hostname.replace(/^\*\./, '')}`} target="_blank" rel="noreferrer">{h.hostname}</a>
            {h.path && <span className="text-muted-foreground">{h.path}</span>}
            {!h.in_zone && <Badge variant="warning" className="ml-1.5" title="Domainnya bukan zone akun ini: DNS diurus di luar aplikasi">di luar akun</Badge>}
          </TableCell>
          <TableCell className="font-mono text-xs text-muted-foreground">{h.service}</TableCell>
          <TableCell><Link className="hover:underline" to={`/admin/tunnel/${h.account_id}/${h.tunnel_id}`}>{h.tunnel_name}</Link>{h.managed === 'local' && <Badge variant="outline" className="ml-1.5">lokal</Badge>}</TableCell>
          <TableCell className="text-muted-foreground" title={h.account_name}>{shortAccountName(h.account_name)}</TableCell>
          <TableCell className="text-right">{dot(h)}</TableCell>
        </TableRow>)}
        {data && !rows.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Tidak ada hostname yang cocok.</TableCell></TableRow>}
        {error && <TableRow><TableCell colSpan={6} className="py-8 text-center text-destructive">{error.message}</TableCell></TableRow>}
      </TableBody>
    </Table></div>
  </Card>
}

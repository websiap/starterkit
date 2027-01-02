/** @jsxImportSource react */
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, Cable, ChevronRight, Cloud, HardDrive } from 'lucide-react'
import { AccountFilter, FilterToolbar, GroupToggle, SearchInput, shortAccountName, TableSkeleton, useGroupedPreference, useParamPatch } from '@/features/cf/admin/shared'
import type { Tunnel } from '@/features/cftunnel/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'

export function StatusBadge({ status, conns }: { status: string; conns: number }) {
  if (status === 'healthy') return <Badge variant="success"><span className="size-1.5 rounded-full bg-success" />sehat · {conns} koneksi</Badge>
  if (status === 'degraded') return <Badge variant="warning"><span className="size-1.5 rounded-full bg-warning" />menurun · {conns} koneksi</Badge>
  if (status === 'down') return <Badge variant="destructive"><span className="size-1.5 rounded-full bg-destructive" />terputus</Badge>
  return <Badge variant="outline">tidak aktif</Badge>
}

/** /admin/tunnel: every tunnel of every account, from the snapshot, with flat table or grouped-by-account view. */
export default function TunnelIndex() {
  const { data, error } = useQuery<Tunnel[]>({ queryKey: ['/api/admin/cftunnel/tunnels'] })
  const navigate = useNavigate()
  const [params, setParam] = useParamPatch()
  const q = params.get('q') ?? ''
  const account = params.get('account') ?? ''
  const statusFilter = params.get('status') ?? ''
  const [grouped, setGrouped] = useGroupedPreference('cf:tunnel:grouped', false)

  const accountOptions = useMemo(() => {
    const map = new Map<string, { account_id: string; name: string; count: number }>()
    for (const t of data ?? []) {
      const existing = map.get(t.account_id)
      if (existing) existing.count++
      else map.set(t.account_id, { account_id: t.account_id, name: t.account_name, count: 1 })
    }
    return [...map.values()]
  }, [data])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (data ?? []).filter((t) =>
      (!account || t.account_id === account)
      && (!statusFilter || (statusFilter === 'inactive' ? !['healthy', 'degraded', 'down'].includes(t.status) : t.status === statusFilter))
      && (!term || `${t.name} ${t.tunnel_id} ${t.account_name}`.toLowerCase().includes(term)),
    )
  }, [data, account, statusFilter, q])

  const groups = useMemo(() => {
    const byAccount = new Map<string, { name: string; tunnels: Tunnel[] }>()
    for (const t of filtered) {
      const g = byAccount.get(t.account_id) ?? { name: t.account_name, tunnels: [] }
      g.tunnels.push(t)
      byAccount.set(t.account_id, g)
    }
    return [...byAccount].sort((a, b) => shortAccountName(a[1].name).localeCompare(shortAccountName(b[1].name)))
  }, [filtered])

  const hasFilter = !!(q || account || statusFilter)
  const reset = () => setParam({ q: '', account: '', status: '' })

  const renderTable = (list: Tunnel[], showAccount: boolean) => <>
    <div className="sm:hidden">
      {!data && !error && <div className="divide-y">
        {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-44" /><Skeleton className="h-3 w-32" /></div>)}
      </div>}
      {list.length > 0 && <ul role="list" className="divide-y">
        {list.map((t) => {
          const href = `/admin/tunnel/${t.account_id}/${t.tunnel_id}`
          return <li key={t.tunnel_id} className="cursor-pointer space-y-2 p-4 active:bg-muted/50" onClick={(e) => {
            if ((e.target as HTMLElement).closest('a, button')) return
            navigate(href)
          }}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <Link to={href} className="block break-all text-sm font-medium hover:underline">{t.name}</Link>
                <div className="font-mono text-xs text-muted-foreground" title={t.tunnel_id}>{t.tunnel_id.slice(0, 8)}…</div>
              </div>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <StatusBadge status={t.status} conns={t.conns} />
              {t.managed === 'local'
                ? <Badge variant="outline" title="Config ada di cloudflared, tidak bisa diedit lewat API"><HardDrive />lokal · hanya baca</Badge>
                : <Badge variant="secondary"><Cloud />remote{t.version != null && ` · v${t.version}`}</Badge>}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="tabular-nums">{t.routes} route</span>
              {showAccount && <><span>·</span><span className="min-w-0 break-all" title={t.account_name}>{shortAccountName(t.account_name)}</span></>}
            </div>
          </li>
        })}
      </ul>}
      {data && !list.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-muted-foreground">
        <p>{hasFilter ? 'Tidak ada tunnel yang cocok dengan filter saat ini.' : 'Belum ada tunnel.'}</p>
        {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
      </div>}
    </div>
    <div className="hidden sm:block"><Table>
      <TableHeader><TableRow>
        <TableHead>Tunnel</TableHead>
        {showAccount && <TableHead>Akun</TableHead>}
        <TableHead>Status</TableHead>
        <TableHead>Konfigurasi</TableHead>
        <TableHead className="text-right">Route</TableHead>
        <TableHead className="w-8" />
      </TableRow></TableHeader>
      <TableBody>
        {!data && !error && <TableSkeleton columns={showAccount ? 6 : 5} rows={5} />}
        {list.map((t) => {
          const href = `/admin/tunnel/${t.account_id}/${t.tunnel_id}`
          return <TableRow key={t.tunnel_id} className="group cursor-pointer" onClick={(e) => {
            if ((e.target as HTMLElement).closest('a, button')) return
            navigate(href)
          }}>
            <TableCell>
              <Link to={href} className="font-medium hover:underline">{t.name}</Link>
              <div className="font-mono text-xs text-muted-foreground" title={t.tunnel_id}>{t.tunnel_id.slice(0, 8)}…</div>
            </TableCell>
            {showAccount && <TableCell className="text-muted-foreground" title={t.account_name}>{shortAccountName(t.account_name)}</TableCell>}
            <TableCell><StatusBadge status={t.status} conns={t.conns} /></TableCell>
            <TableCell>{t.managed === 'local'
              ? <Badge variant="outline" title="Config ada di cloudflared, tidak bisa diedit lewat API"><HardDrive />lokal · hanya baca</Badge>
              : <Badge variant="secondary"><Cloud />remote{t.version != null && ` · v${t.version}`}</Badge>}</TableCell>
            <TableCell className="text-right tabular-nums">{t.routes}</TableCell>
            <TableCell className="text-right"><ChevronRight className="inline size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></TableCell>
          </TableRow>
        })}
        {data && !list.length && <TableRow><TableCell colSpan={showAccount ? 6 : 5} className="py-10 text-center text-muted-foreground">
          <div className="space-y-2">
            <p>{hasFilter ? 'Tidak ada tunnel yang cocok dengan filter saat ini.' : 'Belum ada tunnel.'}</p>
            {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
          </div>
        </TableCell></TableRow>}
      </TableBody>
    </Table></div>
  </>

  return <div className="space-y-5">
    <PageHeader title="Tunnel" description="Cloudflare Tunnel di semua akun. Buka satu tunnel untuk mengedit route-nya; semua hostname ada di tab Hostname tunnel pada Ringkasan." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    {data && !data.length ? <EmptyState icon={Cable} title="Belum ada tunnel" description="Tunnel muncul setelah sinkronisasi, untuk akun yang tokennya punya izin Cloudflare Tunnel." />
    : <>
      <FilterToolbar
        active={hasFilter}
        onReset={reset}
        count={data ? (hasFilter ? `${filtered.length} dari ${data.length} tunnel` : `${data.length} tunnel`) : undefined}
      >
        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Cari nama tunnel, ID, atau akun…" />
        <AccountFilter accounts={accountOptions} value={account} onChange={(v) => setParam({ account: v })} />
        <Select value={statusFilter || 'all'} onValueChange={(v) => setParam({ status: v === 'all' ? '' : v })}>
          <SelectTrigger className="w-full sm:w-40" aria-label="Filter status tunnel"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="healthy">Sehat</SelectItem>
            <SelectItem value="degraded">Menurun</SelectItem>
            <SelectItem value="down">Terputus</SelectItem>
            <SelectItem value="inactive">Tidak aktif</SelectItem>
          </SelectContent>
        </Select>
        <GroupToggle grouped={grouped} onChange={setGrouped} />
      </FilterToolbar>

      {grouped && filtered.length > 0 ? <div className="space-y-4">
        {groups.map(([accountId, g]) => <Card key={accountId} className="gap-0 py-0">
          <div className="flex items-center gap-2 border-b px-5 py-3">
            <Building2 className="size-4 text-muted-foreground" />
            <b title={g.name}>{shortAccountName(g.name)}</b>
            <span className="text-xs text-muted-foreground tabular-nums">{g.tunnels.length} tunnel</span>
          </div>
          {renderTable(g.tunnels, false)}
        </Card>)}
      </div>
      : <Card className="gap-0 py-0">{renderTable(filtered, true)}</Card>}
    </>}
  </div>
}

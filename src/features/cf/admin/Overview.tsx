/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, Building2, ChevronDown, ChevronUp, Globe, KeyRound, RefreshCw, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import type { Overview as Data } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { AccountFilter, FilterToolbar, rankDomainMatch, relative, SearchInput, shortAccountName, TableSkeleton, useParamPatch } from './shared'
import { overviewTabs, type OverviewTab, type OverviewTabProps } from './tabs'

const PROBLEM: Record<string, string> = {
  invalid: 'Cloudflare menolak tokennya; data dari sinkron terakhir',
  error: 'sinkron terakhir gagal',
  partial: 'sebagian dilewati',
}

type TabEntry = Omit<OverviewTab, 'Component'> & Partial<Pick<OverviewTab, 'Component'>>

/** Renders one tab's matched count using its optional hook, and reports it back for cross-tab search suggestions. */
function TabCount({ tab, props, onReport }: { tab: TabEntry; props: OverviewTabProps; onReport: (id: string, count: number | undefined) => void }) {
  const count = tab.useCount?.(props)
  useEffect(() => { onReport(tab.id, count) }, [tab.id, count, onReport])
  if (count === undefined) return null
  return <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
}

/** The admin home (docs/cf-manager/SPEC.md "Navigation"): every account at once, read from the snapshot. */
export default function Overview() {
  const { data, error } = useQuery<Data>({ queryKey: ['/api/admin/cf/overview'], refetchInterval: (q) => (q.state.data?.queued ? 3000 : false) })
  const [params, setParam] = useParamPatch()
  const q = params.get('q') ?? ''
  const account = params.get('account') ?? ''
  const [showAllProblems, setShowAllProblems] = useState(false)
  const [counts, setCounts] = useState<Record<string, number | undefined>>({})

  const sync = useMutation({
    mutationFn: () => request<{ queued: number }>('/api/admin/cf/sync', 'POST', {}),
    onSuccess: ({ queued }) => toast.success(queued ? `${queued} akun masuk antrean sinkron.` : 'Tidak ada akun yang bisa disinkronkan.'),
    onError: (e) => toast.error(e.message),
  })

  // All accounts (including ones with 0 zones), with fallback to zones for safety.
  const accountOptions = useMemo(() => {
    if (data?.accountList?.length) return data.accountList
    return [...new Map((data?.zones ?? []).map((z) => [z.account_id, { account_id: z.account_id, name: z.account_name, label: '' }])).values()]
  }, [data])

  const labelByAccount = useMemo(() => new Map(accountOptions.map((a) => [a.account_id, a.label])), [accountOptions])

  const zones = useMemo(() => {
    const term = q.trim()
    return (data?.zones ?? [])
      .filter((z) => !account || z.account_id === account)
      .map((z) => ({ z, rank: rankDomainMatch(z.name, term) }))
      .filter(({ rank }) => !term || rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.z.name.localeCompare(b.z.name))
      .map(({ z }) => z)
  }, [data, account, q])

  const tabProps: OverviewTabProps = useMemo(() => ({ q, account }), [q, account])
  const allTabs: TabEntry[] = useMemo(() => [
    ...overviewTabs(),
    { id: 'domain', label: 'Domain', icon: Globe, order: 20 },
  ].sort((a, b) => a.order - b.order), [])
  const visibleTabs = useMemo(() => allTabs.filter((t) => !t.visible || t.visible(tabProps)), [allTabs, tabProps])
  const tab = visibleTabs.some((t) => t.id === params.get('tab')) ? params.get('tab')! : visibleTabs[0]!.id
  const current = visibleTabs.find((t) => t.id === tab)

  const reportCount = useMemo(() => (id: string, count: number | undefined) => {
    setCounts((prev) => (prev[id] === count ? prev : { ...prev, [id]: count }))
  }, [])

  const effectiveCount = (id: string) => (id === 'domain' ? (data ? zones.length : undefined) : counts[id])
  const currentCount = effectiveCount(tab)
  const otherMatches = q.trim()
    ? visibleTabs.filter((t) => t.id !== tab && (effectiveCount(t.id) ?? 0) > 0).map((t) => ({ id: t.id, label: t.label, count: effectiveCount(t.id)! }))
    : []

  const problems = data?.problems ?? []
  const shownProblems = showAllProblems ? problems : problems.slice(0, 2)
  const status = data ? `${data.queued ? `Menyinkronkan, ${data.queued} akun menunggu. ` : ''}Terakhir ${relative(data.last_sync)}${data.next_sync && !data.queued ? `; berikutnya ${relative(data.next_sync)}` : ''}.` : ''

  return <div className="space-y-5">
    <PageHeader title="Ringkasan" description={<>Semua akun dalam satu tempat, dibaca dari snapshot. {status}</>}
      actions={<Button variant="outline" disabled={sync.isPending || !data?.accounts} onClick={() => sync.mutate()}><RefreshCw className={data?.queued ? 'animate-spin' : ''} />Sinkronkan semua</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
      <StatCard label="Akun" value={data?.accounts ?? '–'} icon={Building2} loading={!data && !error} className="p-3 sm:p-4" />
      <StatCard label="Token" value={data?.tokens ?? '–'} icon={KeyRound} loading={!data && !error} className="p-3 sm:p-4" />
      <StatCard label="Domain" value={data?.zones.length ?? '–'} icon={Globe} loading={!data && !error} className="p-3 sm:p-4" />
    </div>

    {!!problems.length && <Alert className="border-warning/40 bg-warning/10">
      <TriangleAlert className="text-warning" />
      <AlertDescription className="space-y-1">
        {shownProblems.map((p) => <div key={p.account_id}>
          <b title={p.name}>{shortAccountName(p.name, labelByAccount.get(p.account_id))}</b>: {PROBLEM[p.status] ?? p.status}{p.error && p.status !== 'invalid' ? ` (${p.error})` : ''}. <Link className="underline underline-offset-2" to={`/admin/akun#token-${p.token_id}`}>Lihat token</Link>
        </div>)}
        {problems.length > 2 && <button type="button" onClick={() => setShowAllProblems((v) => !v)} className="inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-foreground underline underline-offset-2">
          {showAllProblems ? <><ChevronUp className="size-3.5" />Ringkas</> : <><ChevronDown className="size-3.5" />Lihat semua ({problems.length} akun bermasalah)</>}
        </button>}
      </AlertDescription>
    </Alert>}

    {data && !data.accounts ? <EmptyState icon={KeyRound} title="Belum ada akun Cloudflare" description="Tambahkan API Token; akun dan domainnya ditemukan otomatis."
      action={<Button asChild><Link to="/admin/akun">Tambah token</Link></Button>} />
    : <div className="space-y-3">
      <FilterToolbar
        active={!!q || !!account}
        onReset={() => setParam({ q: '', account: '' })}
      >
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-[3px]" role="tablist">
          {visibleTabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParam({ tab: t.id })}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-foreground/70 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm [&_svg]:size-4">
            <t.icon />{t.label}
            {t.id === 'domain'
              ? (data && <span className="text-xs tabular-nums text-muted-foreground">{zones.length}</span>)
              : <TabCount tab={t} props={tabProps} onReport={reportCount} />}
          </button>)}
        </div>
        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder="Cari domain, hostname, IP, service, atau worker…" />
        <AccountFilter accounts={accountOptions} value={account} onChange={(v) => setParam({ account: v })} />
      </FilterToolbar>

      {!!q.trim() && currentCount === 0 && otherMatches.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Tidak ada di <b>{current?.label}</b>. Ditemukan di:</span>
        {otherMatches.map((m) => <Button key={m.id} variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => setParam({ tab: m.id })}>
          {m.label} <span className="tabular-nums text-muted-foreground">({m.count})</span><ArrowRight className="size-3" />
        </Button>)}
      </div>}

      {current?.Component ? <current.Component q={q} account={account} /> : <Card className="gap-0 py-0">
        <div className="sm:hidden">
          {!data && !error && <div className="divide-y">
            {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-32" /></div>)}
          </div>}
          {zones.length > 0 && <ul role="list" className="divide-y">
            {zones.map((z) => <li key={z.zone_id} className="space-y-1.5 p-4">
              <div className="flex items-start justify-between gap-2">
                <Link className="min-w-0 flex-1 break-all text-sm font-medium hover:underline" to={`/admin/dns?zone=${z.zone_id}`}>{z.name}</Link>
                <div className="shrink-0">
                  {z.status === 'active' ? <Badge variant="success">aktif</Badge> : <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span className="min-w-0 break-all" title={z.account_name}>{shortAccountName(z.account_name, labelByAccount.get(z.account_id))}</span>
                {z.plan && <><span>·</span><span>{z.plan}</span></>}
              </div>
            </li>)}
          </ul>}
          {data && !zones.length && <div className="px-4 py-8 text-center text-sm text-muted-foreground">Tidak ada domain yang cocok.</div>}
        </div>
        <div className="hidden sm:block">
          <Table>
            <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Akun</TableHead><TableHead>Plan</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {!data && !error && <TableSkeleton columns={4} rows={5} />}
              {zones.map((z) => <TableRow key={z.zone_id}>
                <TableCell className="font-medium"><Link className="hover:underline" to={`/admin/dns?zone=${z.zone_id}`}>{z.name}</Link></TableCell>
                <TableCell className="text-muted-foreground" title={z.account_name}>{shortAccountName(z.account_name, labelByAccount.get(z.account_id))}</TableCell>
                <TableCell>{z.plan || '–'}</TableCell>
                <TableCell>{z.status === 'active' ? <Badge variant="success">aktif</Badge> : <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}</TableCell>
              </TableRow>)}
              {data && !zones.length && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Tidak ada domain yang cocok.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </Card>}
    </div>}
  </div>
}

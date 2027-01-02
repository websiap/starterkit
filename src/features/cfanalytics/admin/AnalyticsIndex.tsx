/** @jsxImportSource react */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Activity, BarChart3, Building2, ChevronRight, Cpu, HardDrive, Lock, TriangleAlert } from 'lucide-react'
import { AccountFilter, FilterToolbar, GroupToggle, relative, SearchInput, shortAccountName, TableSkeleton, useGroupedPreference, useParamPatch } from '@/features/cf/admin/shared'
import { workerMaxShare, type AnalyticsAccountRow, type AnalyticsPage, type UsageWorker } from '@/features/cfanalytics/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { AccountUsageSheet, formatBytes, formatDec, formatInt, QuotaBadge, QuotaBar } from './UsageView'

type WorkerRow = UsageWorker & { account_id: string; account_name: string; fetched_at: string | null }
type QuotaFilter = '' | 'attention' | 'ok' | 'no_perm'

/** /admin/analytics: cross-account Free-plan quota overview + per-Worker usage breakdown, read from snapshot with live refresh. */
export default function AnalyticsIndex() {
  const { data, error } = useQuery<AnalyticsPage>({ queryKey: ['/api/admin/cfanalytics'] })
  const [params, setParam] = useParamPatch()
  const view = params.get('view') === 'workers' ? 'workers' : 'accounts'
  const q = params.get('q') ?? ''
  const onlyAccount = params.get('filterAccount') ?? ''
  const quotaFilter = (params.get('status') ?? '') as QuotaFilter
  const openAccountId = params.get('account') ?? ''
  const [grouped, setGrouped] = useGroupedPreference('cf:analytics:workers:grouped', false)

  const accounts = data?.accounts ?? []
  const openAccount = useMemo(
    () => (openAccountId ? accounts.find((a) => a.account_id === openAccountId) ?? null : null),
    [accounts, openAccountId],
  )

  const totals = useMemo(() => {
    let workerReq = 0
    let nearLimit = 0
    let storageBytes = 0
    for (const a of accounts) {
      if (!a.report) continue
      workerReq += a.report.daily.workerRequests
      if (a.max_share >= 0.8) nearLimit++
      storageBytes += a.report.stored.doBytes + a.report.stored.r2Bytes
    }
    return { workerReq, nearLimit, storageBytes }
  }, [accounts])

  const allWorkers = useMemo<WorkerRow[]>(() => {
    const list: WorkerRow[] = []
    for (const a of accounts) {
      if (!a.report) continue
      for (const w of a.report.workers) {
        list.push({ ...w, account_id: a.account_id, account_name: a.name, fetched_at: a.fetched_at })
      }
    }
    return list.sort((a, b) => b.requests - a.requests || b.doRequests - a.doRequests || a.name.localeCompare(b.name))
  }, [accounts])

  const term = q.trim().toLowerCase()

  const filteredAccounts = useMemo(() => accounts.filter((a) => {
    if (quotaFilter === 'attention' && (!a.canRead || a.max_share < 0.8)) return false
    if (quotaFilter === 'ok' && (!a.canRead || a.max_share >= 0.8)) return false
    if (quotaFilter === 'no_perm' && a.canRead) return false
    if (!term) return true
    const extra = a.report ? [...a.report.workers.map((w) => w.name), ...a.report.buckets.map((b) => b.name), ...a.report.indexes.map((i) => i.name)].join(' ') : ''
    return `${a.name} ${a.account_id} ${extra}`.toLowerCase().includes(term)
  }), [accounts, quotaFilter, term])

  const filteredWorkers = useMemo(() => allWorkers.filter((w) =>
    (!onlyAccount || w.account_id === onlyAccount)
    && (!term || `${w.name} ${w.account_name}`.toLowerCase().includes(term)),
  ), [allWorkers, onlyAccount, term])

  const workerGroups = useMemo(() => {
    const map = new Map<string, { name: string; workers: WorkerRow[] }>()
    for (const w of filteredWorkers) {
      const g = map.get(w.account_id) ?? { name: w.account_name, workers: [] }
      g.workers.push(w)
      map.set(w.account_id, g)
    }
    return [...map].sort((a, b) => shortAccountName(a[1].name).localeCompare(shortAccountName(b[1].name)))
  }, [filteredWorkers])

  const accountOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const w of allWorkers) counts.set(w.account_id, (counts.get(w.account_id) ?? 0) + 1)
    return accounts.filter((a) => a.canRead).map((a) => ({ account_id: a.account_id, name: a.name, count: counts.get(a.account_id) ?? 0 }))
  }, [accounts, allWorkers])

  const hasFilter = view === 'accounts' ? !!(q || quotaFilter) : !!(q || onlyAccount)
  const reset = () => setParam({ q: '', status: '', filterAccount: '' })

  const renderWorkerTable = (list: WorkerRow[], showAccount: boolean) => <>
    <div className="sm:hidden">
      {!data && !error && <div className="divide-y">
        {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-44" /><Skeleton className="h-3 w-32" /></div>)}
      </div>}
      {list.length > 0 && <ul role="list" className="divide-y">
        {list.map((w) => <li key={`${w.account_id}/${w.name}`} className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <Link className="inline-flex min-w-0 items-start gap-1.5 text-sm font-medium hover:underline" to={`/admin/workers?worker=${encodeURIComponent(`${w.account_id}/${w.name}`)}`}>
                <Cpu className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 break-all">{w.name}</span>
              </Link>
              {showAccount && <div>
                <button type="button" className="break-all text-left text-xs text-muted-foreground hover:text-foreground hover:underline" title={w.account_name} onClick={() => setParam({ account: w.account_id })}>
                  {shortAccountName(w.account_name)}
                </button>
              </div>}
            </div>
            <div className="shrink-0"><QuotaBadge share={workerMaxShare(w)} /></div>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Request</dt><dd className="tabular-nums">{formatInt(w.requests)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Error</dt><dd className={`tabular-nums ${w.errors ? 'text-destructive' : 'text-muted-foreground'}`}>{formatInt(w.errors)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">CPU P99</dt><dd className="tabular-nums text-muted-foreground">{w.cpuP99Ms === null ? '–' : `${formatDec(w.cpuP99Ms)} ms`}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">DO Req</dt><dd className="tabular-nums text-muted-foreground">{w.doRequests ? formatInt(w.doRequests) : '–'}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Data DO</dt><dd className="tabular-nums text-muted-foreground">{w.doBytes ? formatBytes(w.doBytes) : '–'}</dd></div>
          </dl>
        </li>)}
      </ul>}
      {data && !list.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-muted-foreground">
        <p>{hasFilter ? 'Tidak ada Worker yang cocok dengan filter saat ini.' : 'Belum ada pemakaian Worker yang tercatat hari ini.'}</p>
        {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
      </div>}
    </div>
    <div className="hidden sm:block"><Table>
      <TableHeader><TableRow>
        <TableHead>Worker</TableHead>
        {showAccount && <TableHead>Akun</TableHead>}
        <TableHead className="text-right">Request (hari ini)</TableHead>
        <TableHead className="text-right">Error</TableHead>
        <TableHead className="text-right">CPU P99</TableHead>
        <TableHead className="text-right">DO Req</TableHead>
        <TableHead className="text-right">Data DO</TableHead>
        <TableHead className="text-right">Kuota</TableHead>
      </TableRow></TableHeader>
      <TableBody>
        {!data && !error && <TableSkeleton columns={showAccount ? 8 : 7} rows={5} />}
        {list.map((w) => <TableRow key={`${w.account_id}/${w.name}`}>
          <TableCell className="font-medium">
            <Link className="inline-flex items-center gap-1.5 hover:underline" to={`/admin/workers?worker=${encodeURIComponent(`${w.account_id}/${w.name}`)}`}>
              <Cpu className="size-4 shrink-0 text-muted-foreground" />{w.name}
            </Link>
          </TableCell>
          {showAccount && <TableCell>
            <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" title={w.account_name} onClick={() => setParam({ account: w.account_id })}>
              {shortAccountName(w.account_name)}
            </button>
          </TableCell>}
          <TableCell className="text-right tabular-nums">{formatInt(w.requests)}</TableCell>
          <TableCell className={`text-right tabular-nums ${w.errors ? 'text-destructive' : 'text-muted-foreground'}`}>{formatInt(w.errors)}</TableCell>
          <TableCell className="text-right tabular-nums text-muted-foreground">{w.cpuP99Ms === null ? '–' : `${formatDec(w.cpuP99Ms)} ms`}</TableCell>
          <TableCell className="text-right tabular-nums text-muted-foreground">{w.doRequests ? formatInt(w.doRequests) : '–'}</TableCell>
          <TableCell className="text-right tabular-nums text-muted-foreground">{w.doBytes ? formatBytes(w.doBytes) : '–'}</TableCell>
          <TableCell className="text-right"><QuotaBadge share={workerMaxShare(w)} /></TableCell>
        </TableRow>)}
        {data && !list.length && <TableRow><TableCell colSpan={showAccount ? 8 : 7} className="py-10 text-center text-muted-foreground">
          <div className="space-y-2">
            <p>{hasFilter ? 'Tidak ada Worker yang cocok dengan filter saat ini.' : 'Belum ada pemakaian Worker yang tercatat hari ini.'}</p>
            {hasFilter && <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>}
          </div>
        </TableCell></TableRow>}
      </TableBody>
    </Table></div>
  </>

  return <div className="space-y-5">
    <PageHeader title="Analytics" description="Pemakaian & kuota gratis Workers, Durable Objects, R2, AI, dan Vectorize lintas semua akun. Dibaca dari snapshot berkala; buka satu akun untuk rincian lengkap atau muat ulang langsung." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

    <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
      <StatCard label="Request Workers" value={data ? formatInt(totals.workerReq) : '–'} hint="hari ini (UTC)" icon={Activity} loading={!data && !error} className="p-3 sm:p-4" />
      <StatCard label="Kuota ≥80%" value={data ? totals.nearLimit : '–'} hint="akun perlu dipantau" icon={TriangleAlert} loading={!data && !error} className="p-3 sm:p-4" />
      <StatCard label="Penyimpanan" value={data ? formatBytes(totals.storageBytes) : '–'} hint="DO + R2" icon={HardDrive} loading={!data && !error} className="p-3 sm:p-4" />
    </div>

    {data && !accounts.length ? <EmptyState icon={BarChart3} title="Belum ada akun Cloudflare" description="Tambahkan API Token dengan izin Account Analytics: Read untuk melihat pemakaian akun." action={<Button asChild><Link to="/admin/akun">Tambah token</Link></Button>} />
    : <div className="space-y-3">
      <FilterToolbar
        active={hasFilter}
        onReset={reset}
        count={data ? (view === 'accounts'
          ? (hasFilter ? `${filteredAccounts.length} dari ${accounts.length} akun` : `${accounts.length} akun`)
          : (hasFilter ? `${filteredWorkers.length} dari ${allWorkers.length} Worker` : `${allWorkers.length} Worker`)) : undefined}
      >
        <div className="inline-flex rounded-lg bg-muted p-[3px]" role="tablist">
          <button type="button" role="tab" aria-selected={view === 'accounts'} onClick={() => setParam({ view: '' })}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-foreground/70 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm">
            <Building2 className="size-4" />Akun{data && <span className="text-xs tabular-nums text-muted-foreground">{accounts.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={view === 'workers'} onClick={() => setParam({ view: 'workers' })}
            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-foreground/70 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm">
            <Cpu className="size-4" />Per Worker{data && <span className="text-xs tabular-nums text-muted-foreground">{allWorkers.length}</span>}
          </button>
        </div>

        <SearchInput value={q} onChange={(v) => setParam({ q: v })} placeholder={view === 'accounts' ? 'Cari akun, Worker, bucket R2, atau indeks…' : 'Cari Worker atau akun…'} />

        {view === 'accounts' ? <Select value={quotaFilter || 'all'} onValueChange={(v) => setParam({ status: v === 'all' ? '' : v })}>
          <SelectTrigger className="w-full sm:w-48" aria-label="Filter status kuota"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="attention">Perlu perhatian (≥80%)</SelectItem>
            <SelectItem value="ok">Aman (&lt;80%)</SelectItem>
            <SelectItem value="no_perm">Kurang izin Analytics</SelectItem>
          </SelectContent>
        </Select>
        : <>
          <AccountFilter accounts={accountOptions} value={onlyAccount} onChange={(v) => setParam({ filterAccount: v })} />
          <GroupToggle grouped={grouped} onChange={setGrouped} />
        </>}
      </FilterToolbar>

      {view === 'accounts' ? <Card className="gap-0 py-0">
        <div className="sm:hidden">
          {!data && !error && <div className="divide-y">
            {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-44" /><Skeleton className="h-2 w-full" /></div>)}
          </div>}
          {filteredAccounts.length > 0 && <ul role="list" className="divide-y">
            {filteredAccounts.map((a) => <AccountCard key={a.account_id} account={a} onOpen={() => setParam({ account: a.account_id })} />)}
          </ul>}
          {data && !filteredAccounts.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-muted-foreground">
            <p>Tidak ada akun yang cocok dengan filter saat ini.</p>
            <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>
          </div>}
        </div>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow>
            <TableHead>Akun</TableHead>
            <TableHead>Kuota tertinggi</TableHead>
            <TableHead className="text-right">Workers (hari ini)</TableHead>
            <TableHead className="text-right">DO (hari ini)</TableHead>
            <TableHead className="text-right">R2</TableHead>
            <TableHead className="text-right">Diperbarui</TableHead>
            <TableHead className="w-8" />
          </TableRow></TableHeader>
          <TableBody>
            {!data && !error && <TableSkeleton columns={7} rows={5} />}
            {filteredAccounts.map((a) => <AccountRow key={a.account_id} account={a} onOpen={() => setParam({ account: a.account_id })} />)}
            {data && !filteredAccounts.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
              <div className="space-y-2">
                <p>Tidak ada akun yang cocok dengan filter saat ini.</p>
                <Button variant="outline" size="sm" onClick={reset}>Atur ulang filter</Button>
              </div>
            </TableCell></TableRow>}
          </TableBody>
        </Table></div>
      </Card>
      : grouped && filteredWorkers.length > 0 ? <div className="space-y-4">
        {workerGroups.map(([accountId, g]) => <Card key={accountId} className="gap-0 py-0">
          <div className="flex items-center gap-2 border-b px-5 py-3">
            <Building2 className="size-4 text-muted-foreground" />
            <button type="button" className="font-semibold hover:underline" title={g.name} onClick={() => setParam({ account: accountId })}>{shortAccountName(g.name)}</button>
            <span className="text-xs text-muted-foreground tabular-nums">{g.workers.length} Worker</span>
          </div>
          {renderWorkerTable(g.workers, false)}
        </Card>)}
      </div>
      : <Card className="gap-0 py-0">{renderWorkerTable(filteredWorkers, true)}</Card>}
    </div>}

    <AccountUsageSheet account={openAccount} onClose={() => setParam({ account: '' })} />
  </div>
}

function AccountCard({ account: a, onOpen }: { account: AnalyticsAccountRow; onOpen: () => void }) {
  const r = a.report
  return <li className="cursor-pointer space-y-2.5 p-4 active:bg-muted/50" onClick={(e) => {
    if ((e.target as HTMLElement).closest('a, button')) return
    onOpen()
  }}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <button type="button" className="break-all text-left text-sm font-medium hover:underline" title={a.name} onClick={onOpen}>{shortAccountName(a.name)}</button>
        {r && <div className="text-xs text-muted-foreground tabular-nums">{r.workers.length} Worker aktif{r.buckets.length ? ` · ${r.buckets.length} bucket R2` : ''}</div>}
      </div>
      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </div>
    {!a.canRead ? <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <Lock className="size-3.5 shrink-0" />Kurang izin · <Link className="underline underline-offset-2" to={`/admin/akun#token-${a.token_id}`}>Ganti token</Link>
    </span>
    : !r ? <Badge variant="outline">belum disinkronkan</Badge>
    : <div className="flex items-center gap-2.5">
      <div className="min-w-0 flex-1"><QuotaBar share={a.max_share} label={`Kuota tertinggi ${shortAccountName(a.name)}`} /></div>
      <QuotaBadge share={a.max_share} />
    </div>}
    {r && <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Workers</dt><dd className="text-right tabular-nums">{formatInt(r.daily.workerRequests)}{r.daily.workerErrors > 0 && <span className="block text-destructive">{formatInt(r.daily.workerErrors)} error</span>}</dd></div>
      <div className="flex justify-between gap-2"><dt className="text-muted-foreground">DO</dt><dd className="text-right tabular-nums text-muted-foreground">{formatInt(r.daily.doRequests)}{r.stored.doBytes > 0 && <span className="block">{formatBytes(r.stored.doBytes)}</span>}</dd></div>
      {(r.stored.r2Bytes > 0 || r.monthly.r2ClassA > 0 || r.monthly.r2ClassB > 0) && <div className="col-span-2 flex justify-between gap-2"><dt className="text-muted-foreground">R2</dt><dd className="text-right tabular-nums text-muted-foreground">{formatBytes(r.stored.r2Bytes)} · {formatInt(r.monthly.r2ClassA + r.monthly.r2ClassB)} ops</dd></div>}
    </dl>}
    {a.fetched_at && <div className="text-xs text-muted-foreground">Diperbarui {relative(a.fetched_at)}</div>}
  </li>
}

function AccountRow({ account: a, onOpen }: { account: AnalyticsAccountRow; onOpen: () => void }) {
  const r = a.report
  return <TableRow className="group cursor-pointer" onClick={(e) => {
    if ((e.target as HTMLElement).closest('a, button')) return
    onOpen()
  }}>
    <TableCell className="font-medium">
      <button type="button" className="text-left hover:underline" title={a.name} onClick={onOpen}>{shortAccountName(a.name)}</button>
      {r && <div className="text-xs text-muted-foreground tabular-nums">{r.workers.length} Worker aktif{r.buckets.length ? ` · ${r.buckets.length} bucket R2` : ''}</div>}
    </TableCell>
    <TableCell className="min-w-44">
      {!a.canRead ? <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Lock className="size-3.5" />Kurang izin · <Link className="underline underline-offset-2" to={`/admin/akun#token-${a.token_id}`}>Ganti token</Link>
      </span>
      : !r ? <Badge variant="outline">belum disinkronkan</Badge>
      : <div className="flex items-center gap-2.5">
        <div className="w-24"><QuotaBar share={a.max_share} label={`Kuota tertinggi ${shortAccountName(a.name)}`} /></div>
        <QuotaBadge share={a.max_share} />
      </div>}
    </TableCell>
    <TableCell className="text-right tabular-nums">
      {r ? <>
        <div>{formatInt(r.daily.workerRequests)}</div>
        {r.daily.workerErrors > 0 && <div className="text-xs text-destructive">{formatInt(r.daily.workerErrors)} error</div>}
      </> : <span className="text-muted-foreground">–</span>}
    </TableCell>
    <TableCell className="text-right tabular-nums text-muted-foreground">
      {r ? <>
        <div>{formatInt(r.daily.doRequests)}</div>
        {r.stored.doBytes > 0 && <div className="text-xs">{formatBytes(r.stored.doBytes)}</div>}
      </> : '–'}
    </TableCell>
    <TableCell className="text-right tabular-nums text-muted-foreground">
      {r ? (r.stored.r2Bytes > 0 || r.monthly.r2ClassA > 0 || r.monthly.r2ClassB > 0
        ? <><div>{formatBytes(r.stored.r2Bytes)}</div><div className="text-xs">{formatInt(r.monthly.r2ClassA + r.monthly.r2ClassB)} ops</div></>
        : '–') : '–'}
    </TableCell>
    <TableCell className="text-right text-xs text-muted-foreground">{a.fetched_at ? relative(a.fetched_at) : '–'}</TableCell>
    <TableCell className="text-right"><ChevronRight className="inline size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></TableCell>
  </TableRow>
}

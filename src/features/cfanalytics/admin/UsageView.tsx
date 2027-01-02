/** @jsxImportSource react */
import { useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, CheckCircle2, CircleAlert, Cpu, Lock, RefreshCw, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { relative, shortAccountName } from '@/features/cf/admin/shared'
import type { WorkerSectionProps } from '@/features/cf/admin/tabs'
import { FREE_ALLOWANCE, shareOf, type AnalyticsAccountRow, type AnalyticsPage, type RefreshAnalyticsResult, type UsageKey, type UsageReport, type UsageWorker } from '@/features/cfanalytics/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { queryClient, request } from '@/ui/shared'

export const formatInt = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(n)
export const formatDec = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n)

export function formatBytes(value: number): string {
  if (value < 1e3) return `${formatInt(value)} B`
  const [unit, size] = value < 1e6 ? ['KB', 1e3] : value < 1e9 ? ['MB', 1e6] : ['GB', 1e9]
  return `${formatDec(value / size)} ${unit}`
}

export function formatUsageAmount(key: UsageKey, value: number): string {
  if (key === 'doBytes' || key === 'r2Bytes') return formatBytes(value)
  if (key === 'workerCpuP99Ms') return `${formatDec(value)} ms`
  return value < 100 && !Number.isInteger(value) ? formatDec(value) : formatInt(value)
}

export function QuotaBadge({ share }: { share: number }) {
  const pct = Math.round(share * 100)
  if (share >= 1) return <Badge variant="destructive" className="tabular-nums">{pct}%</Badge>
  if (share >= 0.8) return <Badge variant="warning" className="tabular-nums">{pct}%</Badge>
  return <Badge variant="success" className="tabular-nums">{pct}%</Badge>
}

export function QuotaBar({ share, label }: { share: number; label: string }) {
  const pct = Math.round(Math.min(share, 1) * 100)
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
    <div className={`h-full rounded-full ${share >= 1 ? 'bg-destructive' : share >= 0.8 ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
  </div>
}

function Meter({ label, usageKey, value, note }: { label: string; usageKey: UsageKey; value: number | null; note?: string }) {
  const limit = FREE_ALLOWANCE[usageKey]
  const share = shareOf(usageKey, value)
  const pct = share !== null ? Math.round(share * 100) : null
  return <li className="space-y-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
      <span>{label}</span>
      <span className="tabular-nums">
        {value === null ? '–' : formatUsageAmount(usageKey, value)}
        {limit ? <span className="text-muted-foreground"> / {formatUsageAmount(usageKey, limit)}</span> : null}
        {pct !== null && <span className={`ml-1.5 text-xs ${share! >= 1 ? 'font-medium text-destructive' : share! >= 0.8 ? 'font-medium text-warning' : 'text-muted-foreground'}`}>({pct}%)</span>}
      </span>
    </div>
    {share !== null && <QuotaBar share={share} label={label} />}
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </li>
}

function UsageSummary({ entries }: { entries: [UsageKey, number | null][] }) {
  const shares = entries.map(([k, v]) => shareOf(k, v)).filter((v): v is number => v !== null)
  const highest = shares.length ? Math.max(...shares) : 0
  const pct = Math.round(highest * 100)
  if (highest >= 1) {
    return <Alert variant="destructive"><CircleAlert /><AlertDescription><span>Ada pemakaian yang sudah mencapai kuota gratis (<b>{pct}%</b>). Di paket Workers Free, layanan berhenti sementara sampai kuota pulih.</span></AlertDescription></Alert>
  }
  if (highest >= 0.8) {
    return <Alert className="border-warning/40 bg-warning/10"><TriangleAlert className="text-warning" /><AlertDescription><span>Pemakaian tertinggi sudah mencapai <b>{pct}%</b> dari kuota gratis. Pantau atau pertimbangkan upgrade bila perlu.</span></AlertDescription></Alert>
  }
  return <Alert><CheckCircle2 className="text-success" /><AlertDescription><span>Semua pemakaian masih aman di bawah kuota gratis (tertinggi <b>{pct}%</b>).</span></AlertDescription></Alert>
}

function MeterGroup({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 rounded-lg border p-4">
    <h3 className="text-sm font-medium">{title}</h3>
    <ul className="space-y-3">{children}</ul>
  </section>
}

function useRefreshAccount(accountId: string) {
  return useMutation({
    mutationFn: () => request<RefreshAnalyticsResult>(`/api/admin/cfanalytics/${accountId}/refresh`, 'POST', {}),
    onSuccess: () => {
      toast.success('Statistik diperbarui langsung dari Cloudflare.')
      void queryClient.invalidateQueries({ queryKey: ['/api/admin/cfanalytics'] })
    },
    onError: (e) => toast.error(e.message),
  })
}

/** Slide-over detail sheet for one Cloudflare account's full usage & Free-plan quota breakdown. */
export function AccountUsageSheet({ account, onClose }: { account: AnalyticsAccountRow | null; onClose: () => void }) {
  const last = useRef<AnalyticsAccountRow | null>(null)
  if (account) last.current = account
  const shown = account ?? last.current
  return <Sheet open={account !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-3xl">
      {shown && <AccountUsageBody key={shown.account_id} account={shown} />}
    </SheetContent>
  </Sheet>
}

function AccountUsageBody({ account }: { account: AnalyticsAccountRow }) {
  const refresh = useRefreshAccount(account.account_id)
  const report = account.report

  return <>
    <SheetHeader className="border-b">
      <div className="flex flex-wrap items-start justify-between gap-2 pr-8">
        <div>
          <SheetTitle title={account.name}>{shortAccountName(account.name)}</SheetTitle>
          <SheetDescription>
            {account.fetched_at ? `Diperbarui ${relative(account.fetched_at)}` : 'Belum pernah diambil'}
            {report ? ` · hari ${report.day} UTC, bulan sejak ${report.monthStart}` : ''}
          </SheetDescription>
        </div>
        {account.canRead && <Button type="button" variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          <RefreshCw className={refresh.isPending ? 'animate-spin' : ''} />{refresh.isPending ? 'Memuat…' : 'Muat ulang langsung'}
        </Button>}
      </div>
    </SheetHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pb-6">
      {!account.canRead ? <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4 text-sm text-muted-foreground">
        <Lock className="size-4 shrink-0" />
        <span className="flex-1">Token akun ini belum punya izin <b>Account Analytics: Read</b>.</span>
        <Button variant="outline" size="sm" asChild><Link to={`/admin/akun#token-${account.token_id}`}>Ganti token</Link></Button>
      </div>
      : !report ? <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4 text-sm text-muted-foreground">
        <span className="flex-1">Belum ada snapshot statistik untuk akun ini.</span>
        <Button variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          <RefreshCw className={refresh.isPending ? 'animate-spin' : ''} />Ambil sekarang
        </Button>
      </div>
      : <ReportBody accountId={account.account_id} report={report} />}
    </div>
  </>
}

function ReportBody({ accountId, report }: { accountId: string; report: UsageReport }) {
  return <>
    <UsageSummary entries={[
      ['workerRequests', report.daily.workerRequests],
      ['doRequests', report.daily.doRequests], ['doGbSeconds', report.daily.doGbSeconds],
      ['doRowsRead', report.daily.doRowsRead], ['doRowsWritten', report.daily.doRowsWritten], ['doBytes', report.stored.doBytes],
      ['r2Bytes', report.stored.r2Bytes], ['r2ClassA', report.monthly.r2ClassA], ['r2ClassB', report.monthly.r2ClassB],
      ['aiNeurons', report.daily.aiNeurons], ['vectorizeQueried', report.monthly.vectorizeQueried], ['vectorizeDimensions', report.stored.vectorizeDimensions],
    ]} />

    {!!report.gaps.length && <Alert><AlertDescription>Sebagian metrik tidak dikembalikan Cloudflare (biasanya produk belum pernah dipakai): {report.gaps.join(', ')}.</AlertDescription></Alert>}

    <div className="grid gap-4 md:grid-cols-2">
      <MeterGroup title="Workers (hari ini)">
        <Meter label="Request" usageKey="workerRequests" value={report.daily.workerRequests} note={report.daily.workerErrors ? `${formatInt(report.daily.workerErrors)} error` : undefined} />
        <Meter label="Waktu CPU (P99, 1% terlambat)" usageKey="workerCpuP99Ms" value={report.daily.workerCpuP99Ms} note="Metrik performa per request, bukan kuota akumulasi." />
      </MeterGroup>
      <MeterGroup title="Durable Objects (hari ini)">
        <Meter label="Request" usageKey="doRequests" value={report.daily.doRequests} />
        <Meter label="Durasi (GB-detik)" usageKey="doGbSeconds" value={report.daily.doGbSeconds} />
        <Meter label="Baris dibaca" usageKey="doRowsRead" value={report.daily.doRowsRead} />
        <Meter label="Baris ditulis" usageKey="doRowsWritten" value={report.daily.doRowsWritten} />
        <Meter label="Data tersimpan" usageKey="doBytes" value={report.stored.doBytes} />
      </MeterGroup>
      <MeterGroup title="R2">
        <Meter label="Data tersimpan" usageKey="r2Bytes" value={report.stored.r2Bytes} />
        <Meter label="Operasi kelas A (bulan ini)" usageKey="r2ClassA" value={report.monthly.r2ClassA} />
        <Meter label="Operasi kelas B (bulan ini)" usageKey="r2ClassB" value={report.monthly.r2ClassB} />
      </MeterGroup>
      <MeterGroup title="Workers AI & Vectorize">
        <Meter label="Workers AI, neuron (hari ini)" usageKey="aiNeurons" value={report.daily.aiNeurons} />
        <Meter label="Vectorize, dimensi dikueri (bulan ini)" usageKey="vectorizeQueried" value={report.monthly.vectorizeQueried} />
        <Meter label="Vectorize, dimensi tersimpan" usageKey="vectorizeDimensions" value={report.stored.vectorizeDimensions} />
      </MeterGroup>
    </div>

    {!!report.workers.length && <section className="space-y-2">
      <h3 className="text-sm font-medium">Per Worker (hari ini)</h3>
      <div className="rounded-lg border">
        <ul role="list" className="divide-y sm:hidden">
          {report.workers.map((w) => <li key={w.name} className="space-y-2 p-3">
            <Link className="inline-flex min-w-0 items-start gap-1.5 text-sm font-medium hover:underline" to={`/admin/workers?worker=${encodeURIComponent(`${accountId}/${w.name}`)}`}>
              <Cpu className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-all">{w.name}</span>
            </Link>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Request</dt><dd className="tabular-nums">{formatInt(w.requests)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Error</dt><dd className={`tabular-nums ${w.errors ? 'text-destructive' : 'text-muted-foreground'}`}>{formatInt(w.errors)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">CPU P99</dt><dd className="tabular-nums text-muted-foreground">{w.cpuP99Ms === null ? '–' : `${formatDec(w.cpuP99Ms)} ms`}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">DO Req</dt><dd className="tabular-nums text-muted-foreground">{w.doRequests ? formatInt(w.doRequests) : '–'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Data DO</dt><dd className="tabular-nums text-muted-foreground">{w.doBytes ? formatBytes(w.doBytes) : '–'}</dd></div>
            </dl>
          </li>)}
        </ul>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow><TableHead>Worker</TableHead><TableHead className="text-right">Request</TableHead><TableHead className="text-right">Error</TableHead><TableHead className="text-right">CPU P99</TableHead><TableHead className="text-right">DO Req</TableHead><TableHead className="text-right">Data DO</TableHead></TableRow></TableHeader>
          <TableBody>
            {report.workers.map((w) => <TableRow key={w.name}>
              <TableCell className="font-medium">
                <Link className="inline-flex items-center gap-1.5 hover:underline" to={`/admin/workers?worker=${encodeURIComponent(`${accountId}/${w.name}`)}`}>
                  <Cpu className="size-3.5 text-muted-foreground" />{w.name}
                </Link>
              </TableCell>
              <TableCell className="text-right tabular-nums">{formatInt(w.requests)}</TableCell>
              <TableCell className={`text-right tabular-nums ${w.errors ? 'text-destructive' : 'text-muted-foreground'}`}>{formatInt(w.errors)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{w.cpuP99Ms === null ? '–' : `${formatDec(w.cpuP99Ms)} ms`}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{w.doRequests ? formatInt(w.doRequests) : '–'}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{w.doBytes ? formatBytes(w.doBytes) : '–'}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table></div>
      </div>
    </section>}

    {!!report.buckets.length && <section className="space-y-2">
      <h3 className="text-sm font-medium">Bucket R2</h3>
      <div className="rounded-lg border">
        <ul role="list" className="divide-y sm:hidden">
          {report.buckets.map((b) => <li key={b.name} className="space-y-1.5 p-3">
            <div className="break-all text-sm font-medium">{b.name}</div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Data</dt><dd className="tabular-nums">{formatBytes(b.bytes)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Kelas A</dt><dd className="tabular-nums text-muted-foreground">{formatInt(b.classA)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Kelas B</dt><dd className="tabular-nums text-muted-foreground">{formatInt(b.classB)}</dd></div>
            </dl>
          </li>)}
        </ul>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow><TableHead>Bucket</TableHead><TableHead className="text-right">Data</TableHead><TableHead className="text-right">Kelas A (bulan ini)</TableHead><TableHead className="text-right">Kelas B (bulan ini)</TableHead></TableRow></TableHeader>
          <TableBody>
            {report.buckets.map((b) => <TableRow key={b.name}>
              <TableCell className="font-medium">{b.name}</TableCell>
              <TableCell className="text-right tabular-nums">{formatBytes(b.bytes)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatInt(b.classA)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatInt(b.classB)}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table></div>
      </div>
    </section>}

    {!!report.indexes.length && <section className="space-y-2">
      <h3 className="text-sm font-medium">Indeks Vectorize</h3>
      <div className="rounded-lg border">
        <ul role="list" className="divide-y sm:hidden">
          {report.indexes.map((idx) => <li key={idx.name} className="space-y-1.5 p-3">
            <div className="break-all text-sm font-medium">{idx.name}</div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Dimensi</dt><dd className="tabular-nums">{formatInt(idx.dimensions)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Dikueri</dt><dd className="tabular-nums text-muted-foreground">{formatInt(idx.queried)}</dd></div>
            </dl>
          </li>)}
        </ul>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow><TableHead>Indeks</TableHead><TableHead className="text-right">Dimensi tersimpan</TableHead><TableHead className="text-right">Dikueri (bulan ini)</TableHead></TableRow></TableHeader>
          <TableBody>
            {report.indexes.map((idx) => <TableRow key={idx.name}>
              <TableCell className="font-medium">{idx.name}</TableCell>
              <TableCell className="text-right tabular-nums">{formatInt(idx.dimensions)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatInt(idx.queried)}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table></div>
      </div>
    </section>}

    <p className="text-xs text-muted-foreground">Referensi batas memakai kuota paket Workers Free (harian direset pukul 00:00 UTC). Jika akun memakai paket berbayar, angka persentase hanya sebagai patokan.</p>
  </>
}

/** Compact per-Worker usage block rendered inside `WorkerSheet` via `registerWorkerSection`. */
export function WorkerUsageSection({ accountId, workerName }: WorkerSectionProps) {
  const { data, isLoading } = useQuery<AnalyticsPage>({ queryKey: ['/api/admin/cfanalytics'] })
  const refresh = useRefreshAccount(accountId)
  const account = data?.accounts.find((a) => a.account_id === accountId)

  if (isLoading) return <section className="space-y-2"><h3 className="text-sm font-medium">Pemakaian hari ini</h3><Skeleton className="h-20 w-full" /></section>
  if (!account) return null

  if (!account.canRead) {
    return <section className="space-y-1.5">
      <h3 className="text-sm font-medium">Pemakaian hari ini</h3>
      <p className="text-sm text-muted-foreground">Token akun ini belum punya izin Account Analytics: Read. <Link className="underline underline-offset-2" to={`/admin/akun#token-${account.token_id}`}>Ganti token</Link>.</p>
    </section>
  }

  const report = account.report
  const w: UsageWorker = report?.workers.find((entry) => entry.name === workerName) ?? { name: workerName, requests: 0, errors: 0, cpuP99Ms: null, doRequests: 0, doBytes: 0 }

  return <section className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">Pemakaian hari ini</h3>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {account.fetched_at && <span>{relative(account.fetched_at)}</span>}
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          <RefreshCw className={`size-3 ${refresh.isPending ? 'animate-spin' : ''}`} />Segarkan
        </Button>
      </div>
    </div>
    {!report ? <p className="text-sm text-muted-foreground">Belum ada snapshot statistik untuk akun ini. Klik Segarkan untuk mengambil langsung.</p>
    : <div className="space-y-3 rounded-md border p-3">
      <ul className="space-y-2.5">
        <Meter label="Request" usageKey="workerRequests" value={w.requests} note={w.errors ? `${formatInt(w.errors)} error` : undefined} />
        <Meter label="Waktu CPU (P99, 1% terlambat)" usageKey="workerCpuP99Ms" value={w.cpuP99Ms} />
        {(w.doRequests > 0 || w.doBytes > 0) && <>
          <Meter label="Request Durable Objects" usageKey="doRequests" value={w.doRequests} />
          <Meter label="Data Durable Objects" usageKey="doBytes" value={w.doBytes} />
        </>}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
        <span>Kuota gratis dibagi bersama seluruh Worker di akun ini.</span>
        <Link className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:underline" to={`/admin/analytics?account=${accountId}`}>
          Detail akun<ArrowUpRight className="size-3" />
        </Link>
      </div>
    </div>}
  </section>
}

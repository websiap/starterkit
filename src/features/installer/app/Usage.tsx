/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, KeyRound, Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { FREE_ALLOWANCE, type UsageKey, type UsageReport } from '../contract'
import { activeToken } from '../deploy/connections'
import { ConnectNew, accountStatus } from './Accounts'
import { useConnections } from './Connect'

// Resource usage of one Cloudflare account (POST /api/installer/usage, usage.ts), against the Workers Free allowances
// as a reference: the accounts page shows the whole account, an app's sheet its own Worker.

class UsageError extends Error {
  constructor(message: string, readonly code?: string) { super(message) }
}

export function useUsage(accountId: string) {
  const list = useConnections()
  const token = accountStatus(list, accountId).active ? activeToken(accountId) : null
  const query = useQuery<UsageReport, UsageError>({
    queryKey: ['installer-usage', accountId, token],
    enabled: !!token,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const response = await fetch('/api/installer/usage', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ accountId }) })
      const body = await response.json().catch(() => ({})) as UsageReport & { error?: string; code?: string }
      if (!response.ok) throw new UsageError(body.error ?? 'Statistik tidak bisa dimuat.', body.code)
      return body
    },
  })
  return { ...query, connected: !!token }
}

const integer = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
export function bytes(value: number) {
  if (value < 1e3) return `${integer.format(value)} B`
  const [unit, size] = value < 1e6 ? ['KB', 1e3] : value < 1e9 ? ['MB', 1e6] : ['GB', 1e9]
  return `${decimal.format(value / size)} ${unit}`
}
const amount = (key: UsageKey, value: number) => key === 'doBytes' || key === 'r2Bytes' ? bytes(value)
  : key === 'workerCpuP99Ms' ? `${decimal.format(value)} ms` : value < 100 && !Number.isInteger(value) ? decimal.format(value) : integer.format(value)

const shareOf = (key: UsageKey, value: number | null) => {
  const limit = FREE_ALLOWANCE[key]
  return value !== null && limit ? value / limit : null
}

/** One figure, with a bar and percentage against its free allowance. */
function Meter({ label, usageKey, value, note }: { label: string; usageKey: UsageKey; value: number | null; note?: string }) {
  const limit = FREE_ALLOWANCE[usageKey]
  const share = shareOf(usageKey, value)
  const pct = share !== null ? Math.round(share * 100) : null
  return <li className="space-y-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
      <span>{label}</span>
      <span className="tabular-nums">
        {value === null ? '–' : amount(usageKey, value)}
        {limit ? <span className="text-muted-foreground"> / {amount(usageKey, limit)}</span> : null}
        {pct !== null && <span className={`ml-1.5 text-xs ${share! >= 1 ? 'font-medium text-destructive' : share! >= 0.8 ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>({pct}%)</span>}
      </span>
    </div>
    {share !== null && <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(share, 1) * 100)}>
      <div className={`h-full rounded-full ${share >= 1 ? 'bg-destructive' : share >= 0.8 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
    </div>}
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </li>
}

/** Plain-Indonesian overview above the meters so non-technical users see their quota health at a glance. */
function UsageSummary({ entries }: { entries: [UsageKey, number | null][] }) {
  const shares = entries.map(([key, value]) => shareOf(key, value)).filter((value): value is number => value !== null)
  const highest = shares.length ? Math.max(...shares) : 0
  const pct = Math.round(highest * 100)
  if (highest >= 1) return <Alert variant="destructive">
    <CircleAlert />
    <AlertDescription>Ada pemakaian yang sudah mencapai kuota gratis ({pct}%). Di paket Workers Free, layanan berhenti sementara sampai kuota pulih.</AlertDescription>
  </Alert>
  if (highest >= 0.8) return <Alert>
    <TriangleAlert className="text-amber-600 dark:text-amber-400" />
    <AlertDescription>Pemakaian mendekati batas kuota gratis Cloudflare (tertinggi {pct}%).</AlertDescription>
  </Alert>
  return <Alert>
    <CheckCircle2 className="text-primary" />
    <AlertDescription>{highest === 0 ? 'Belum ada pemakaian yang tercatat pada periode ini.' : `Pemakaian masih aman (tertinggi ${pct}% dari kuota gratis Cloudflare).`}</AlertDescription>
  </Alert>
}

function UsageSkeleton() {
  return <div className="space-y-5">
    <Skeleton className="h-12 w-full rounded-lg" />
    <div className="grid gap-6 md:grid-cols-2">
      {Array.from({ length: 2 }, (_, group) => <div key={group} className="space-y-3">
        <Skeleton className="h-4 w-36" />
        {Array.from({ length: 3 }, (_, row) => <div key={row} className="space-y-1.5">
          <div className="flex justify-between gap-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-4 w-24" /></div>
          <Skeleton className="h-1.5 w-full rounded-full" />
        </div>)}
      </div>)}
    </div>
  </div>
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3">
    <h3 className="text-sm font-medium">{title}</h3>
    <ul className="space-y-3">{children}</ul>
  </section>
}

/** Waiting, the connect panel, or the error; `children` once the report is in. */
function UsageState({ returnTo, usage, children }: { returnTo: string; usage: ReturnType<typeof useUsage>; children: (report: UsageReport) => ReactNode }) {
  if (!usage.connected) return <div className="space-y-3 rounded-lg border p-4">
    <p className="flex items-start gap-2 text-sm"><KeyRound className="mt-0.5 size-4 shrink-0" />Hubungkan token akun ini untuk melihat pemakaiannya.</p>
    <ConnectNew returnTo={returnTo} />
  </div>
  if (usage.error) return <div className="space-y-3">
    <Alert variant="destructive" role="alert"><CircleAlert /><AlertDescription>{usage.error.message}</AlertDescription></Alert>
    {usage.error.code === 'ANALYTICS_PERMISSION' ? <div className="space-y-3 rounded-lg border p-4">
      <p className="text-sm">Buat API token baru dari link di bawah (sudah berisi izin <strong>Account Analytics: Read</strong>); token itu menggantikan token sekarang.</p>
      <ConnectNew returnTo={returnTo} />
    </div> : <Button size="sm" variant="outline" onClick={() => void usage.refetch()}><RefreshCw />Coba lagi</Button>}
  </div>
  if (!usage.data) return <UsageSkeleton />
  return <>{children(usage.data)}</>
}

/** Reload and last-updated timestamp above the figures. */
function Reload({ usage }: { usage: ReturnType<typeof useUsage> }) {
  const updated = usage.dataUpdatedAt ? new Date(usage.dataUpdatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ''
  return <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="text-xs text-muted-foreground">{updated ? `Dimuat pukul ${updated}` : ''}</span>
    <Button size="sm" variant="outline" disabled={usage.isFetching} onClick={() => void usage.refetch()}>{usage.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}Muat ulang</Button>
  </div>
}

function Footer({ report }: { report: UsageReport }) {
  return <div className="space-y-2 text-xs text-muted-foreground">
    {report.gaps.length > 0 && <p>Tidak tersedia dari Cloudflare: {report.gaps.join(', ')}.</p>}
    <p>Angka harian dihitung sejak 00.00 UTC ({report.day}), bulanan sejak {report.monthStart}; data Cloudflare tertunda beberapa menit. Batas yang ditampilkan adalah kuota paket Workers Free sebagai acuan, bukan tagihan; akun berbayar punya kuota lain. Durasi Durable Objects adalah perkiraan dari waktu aktif.</p>
  </div>
}

const th = 'py-1 pr-3 text-right font-normal last:pr-0'
const td = 'py-1.5 pr-3 text-right last:pr-0'

/** A per-item breakdown: stacked cards on phones, aligned table on wider screens. */
function Table({ title, head, rows }: { title: string; head: string[]; rows: { key: string; name: string; cells: string[] }[] }) {
  if (!rows.length) return null
  return <section className="space-y-2">
    <h3 className="text-sm font-medium">{title}</h3>
    <ul className="space-y-2 md:hidden">{rows.map(row => <li key={row.key} className="space-y-2 rounded-lg border bg-card p-3">
      <p className="font-mono text-xs font-medium break-all">{row.name || '–'}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {head.slice(1).map((label, index) => <div key={label} className="min-w-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums">{row.cells[index]}</dd>
        </div>)}
      </dl>
    </li>)}</ul>
    <div className="hidden overflow-x-auto md:block"><table className="w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-3 font-normal">{head[0]}</th>{head.slice(1).map(label => <th key={label} className={th}>{label}</th>)}</tr></thead>
      <tbody className="tabular-nums">{rows.map(row => <tr key={row.key} className="border-t">
        <td className="py-1.5 pr-3 font-mono text-xs">{row.name || '–'}</td>
        {row.cells.map((cell, index) => <td key={index} className={td}>{cell}</td>)}
      </tr>)}</tbody>
    </table></div>
  </section>
}

/** The whole account: per product, then per Worker, bucket, and index. */
export function AccountUsage({ accountId }: { accountId: string }) {
  const usage = useUsage(accountId)
  return <UsageState returnTo={`/app/akun?id=${accountId}`} usage={usage}>{report => <div className="space-y-6">
    <Reload usage={usage} />
    <UsageSummary entries={[
      ['workerRequests', report.daily.workerRequests],
      ['doRequests', report.daily.doRequests], ['doGbSeconds', report.daily.doGbSeconds],
      ['doRowsRead', report.daily.doRowsRead], ['doRowsWritten', report.daily.doRowsWritten], ['doBytes', report.stored.doBytes],
      ['r2Bytes', report.stored.r2Bytes], ['r2ClassA', report.monthly.r2ClassA], ['r2ClassB', report.monthly.r2ClassB],
      ['aiNeurons', report.daily.aiNeurons], ['vectorizeQueried', report.monthly.vectorizeQueried], ['vectorizeDimensions', report.stored.vectorizeDimensions],
    ]} />
    <div className="grid gap-6 md:grid-cols-2">
      <Group title="Workers (hari ini)">
        <Meter label="Request" usageKey="workerRequests" value={report.daily.workerRequests} note={report.daily.workerErrors ? `${integer.format(report.daily.workerErrors)} error` : undefined} />
        <Meter label="Waktu CPU (P99, 1% terlambat)" usageKey="workerCpuP99Ms" value={report.daily.workerCpuP99Ms} note="Metrik performa per request, bukan kuota akumulasi." />
      </Group>
      <Group title="Durable Objects (hari ini)">
        <Meter label="Request" usageKey="doRequests" value={report.daily.doRequests} />
        <Meter label="Durasi (GB-detik)" usageKey="doGbSeconds" value={report.daily.doGbSeconds} />
        <Meter label="Baris dibaca" usageKey="doRowsRead" value={report.daily.doRowsRead} />
        <Meter label="Baris ditulis" usageKey="doRowsWritten" value={report.daily.doRowsWritten} />
        <Meter label="Data tersimpan" usageKey="doBytes" value={report.stored.doBytes} />
      </Group>
      <Group title="R2">
        <Meter label="Data tersimpan" usageKey="r2Bytes" value={report.stored.r2Bytes} />
        <Meter label="Operasi kelas A (bulan ini)" usageKey="r2ClassA" value={report.monthly.r2ClassA} />
        <Meter label="Operasi kelas B (bulan ini)" usageKey="r2ClassB" value={report.monthly.r2ClassB} />
      </Group>
      <Group title="AI">
        <Meter label="Workers AI, neuron (hari ini)" usageKey="aiNeurons" value={report.daily.aiNeurons} />
        <Meter label="Vectorize, dimensi dikueri (bulan ini)" usageKey="vectorizeQueried" value={report.monthly.vectorizeQueried} />
        <Meter label="Vectorize, dimensi tersimpan" usageKey="vectorizeDimensions" value={report.stored.vectorizeDimensions} />
      </Group>
    </div>
    <Table title="Per Worker (hari ini)" head={['Worker', 'Request', 'Error', 'CPU P99', 'Data DO']} rows={report.workers.map(worker => ({
      key: worker.name, name: worker.name,
      cells: [integer.format(worker.requests), integer.format(worker.errors), worker.cpuP99Ms === null ? '–' : `${decimal.format(worker.cpuP99Ms)} ms`, worker.doBytes ? bytes(worker.doBytes) : '–'],
    }))} />
    <Table title="Bucket R2" head={['Bucket', 'Data', 'Kelas A (bulan ini)', 'Kelas B (bulan ini)']} rows={report.buckets.map(bucket => ({
      key: bucket.name, name: bucket.name, cells: [bytes(bucket.bytes), integer.format(bucket.classA), integer.format(bucket.classB)],
    }))} />
    <Table title="Indeks Vectorize" head={['Indeks', 'Dimensi tersimpan', 'Dikueri (bulan ini)']} rows={report.indexes.map(index => ({
      key: index.name, name: index.name, cells: [integer.format(index.dimensions), integer.format(index.queried)],
    }))} />
    <Footer report={report} />
  </div>}</UsageState>
}

/** One app's Worker, from its account's report. */
export function WorkerUsage({ accountId, workerName, returnTo }: { accountId: string; workerName: string; returnTo: string }) {
  const usage = useUsage(accountId)
  return <UsageState returnTo={returnTo} usage={usage}>{report => {
    const worker = report.workers.find(entry => entry.name === workerName) ?? { requests: 0, errors: 0, cpuP99Ms: null, doRequests: 0, doBytes: 0 }
    return <div className="space-y-6">
      <Reload usage={usage} />
      <UsageSummary entries={[
        ['workerRequests', worker.requests],
        ['doRequests', worker.doRequests], ['doBytes', worker.doBytes],
      ]} />
      <Group title="Worker ini (hari ini)">
        <Meter label="Request" usageKey="workerRequests" value={worker.requests} note={worker.errors ? `${integer.format(worker.errors)} error` : undefined} />
        <Meter label="Waktu CPU (P99, 1% terlambat)" usageKey="workerCpuP99Ms" value={worker.cpuP99Ms} note="Metrik performa per request, bukan kuota akumulasi." />
        <Meter label="Request Durable Objects" usageKey="doRequests" value={worker.doRequests} />
        <Meter label="Data Durable Objects" usageKey="doBytes" value={worker.doBytes} />
      </Group>
      <p className="text-sm text-muted-foreground">Kuota gratis berlaku untuk seluruh akun, dibagi dengan Worker lain di akun yang sama. Lihat pemakaian seluruh akun, termasuk R2 dan AI, di <Link className="underline" to={`/app/akun?id=${accountId}`}>Akun Cloudflare</Link>.</p>
      <Footer report={report} />
    </div>
  }}</UsageState>
}

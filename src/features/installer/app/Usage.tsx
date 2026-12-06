/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, KeyRound, Loader2, RefreshCw } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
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

/** One figure, with a bar against its free allowance. */
function Meter({ label, usageKey, value, note }: { label: string; usageKey: UsageKey; value: number | null; note?: string }) {
  const limit = FREE_ALLOWANCE[usageKey]
  const share = value !== null && limit ? value / limit : null
  return <li className="space-y-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
      <span>{label}</span>
      <span className="tabular-nums">{value === null ? '–' : amount(usageKey, value)}{limit ? <span className="text-muted-foreground"> / {amount(usageKey, limit)}</span> : null}</span>
    </div>
    {share !== null && <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(share, 1) * 100)}>
      <div className={`h-full rounded-full ${share >= 1 ? 'bg-destructive' : share >= 0.8 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
    </div>}
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </li>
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
  if (!usage.data) return <Loader2 aria-label="Memuat pemakaian" className="animate-spin" />
  return <>{children(usage.data)}</>
}

function Footer({ report, usage }: { report: UsageReport; usage: ReturnType<typeof useUsage> }) {
  return <div className="space-y-2 text-xs text-muted-foreground">
    {report.gaps.length > 0 && <p>Tidak tersedia dari Cloudflare: {report.gaps.join(', ')}.</p>}
    <p>Angka harian dihitung sejak 00.00 UTC ({report.day}), bulanan sejak {report.monthStart}; data Cloudflare tertunda beberapa menit. Batas yang ditampilkan adalah kuota paket Workers Free sebagai acuan, bukan tagihan; akun berbayar punya kuota lain. Durasi Durable Objects adalah perkiraan dari waktu aktif.</p>
    <Button size="sm" variant="ghost" className="h-auto px-0" disabled={usage.isFetching} onClick={() => void usage.refetch()}>{usage.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}Muat ulang</Button>
  </div>
}

/** The whole account: per product, then per Worker, bucket, and index. */
export function AccountUsage({ accountId }: { accountId: string }) {
  const usage = useUsage(accountId)
  return <UsageState returnTo={`/app/akun?id=${accountId}`} usage={usage}>{report => <div className="space-y-6">
    <div className="grid gap-6 md:grid-cols-2">
      <Group title="Workers (hari ini)">
        <Meter label="Request" usageKey="workerRequests" value={report.daily.workerRequests} note={report.daily.workerErrors ? `${integer.format(report.daily.workerErrors)} error` : undefined} />
        <Meter label="CPU per request (P99, Worker tersibuk)" usageKey="workerCpuP99Ms" value={report.daily.workerCpuP99Ms} />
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
    {report.workers.length > 0 && <section className="space-y-2">
      <h3 className="text-sm font-medium">Per Worker (hari ini)</h3>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 pr-3 font-normal">Worker</th><th className="py-1 pr-3 text-right font-normal">Request</th><th className="py-1 pr-3 text-right font-normal">Error</th><th className="py-1 pr-3 text-right font-normal">CPU P99</th><th className="py-1 text-right font-normal">Data DO</th></tr></thead>
        <tbody className="tabular-nums">{report.workers.map(worker => <tr key={worker.name} className="border-t">
          <td className="py-1.5 pr-3 font-mono text-xs">{worker.name || '–'}</td>
          <td className="py-1.5 pr-3 text-right">{integer.format(worker.requests)}</td>
          <td className="py-1.5 pr-3 text-right">{integer.format(worker.errors)}</td>
          <td className="py-1.5 pr-3 text-right">{worker.cpuP99Ms === null ? '–' : `${decimal.format(worker.cpuP99Ms)} ms`}</td>
          <td className="py-1.5 text-right">{worker.doBytes ? bytes(worker.doBytes) : '–'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {(report.buckets.length > 0 || report.indexes.length > 0) && <section className="space-y-2 text-sm">
      <h3 className="font-medium">Bucket R2 dan indeks Vectorize</h3>
      <ul className="space-y-1">
        {report.buckets.map(bucket => <li key={`b:${bucket.name}`} className="flex flex-wrap justify-between gap-x-3"><span className="font-mono text-xs">{bucket.name}</span><span className="tabular-nums text-muted-foreground">{bytes(bucket.bytes)} · A {integer.format(bucket.classA)} · B {integer.format(bucket.classB)}</span></li>)}
        {report.indexes.map(index => <li key={`v:${index.name}`} className="flex flex-wrap justify-between gap-x-3"><span className="font-mono text-xs">{index.name}</span><span className="tabular-nums text-muted-foreground">{integer.format(index.dimensions)} dimensi · {integer.format(index.queried)} dikueri</span></li>)}
      </ul>
    </section>}
    <Footer report={report} usage={usage} />
  </div>}</UsageState>
}

/** One app's Worker, from its account's report. */
export function WorkerUsage({ accountId, workerName, returnTo }: { accountId: string; workerName: string; returnTo: string }) {
  const usage = useUsage(accountId)
  return <UsageState returnTo={returnTo} usage={usage}>{report => {
    const worker = report.workers.find(entry => entry.name === workerName) ?? { requests: 0, errors: 0, cpuP99Ms: null, doRequests: 0, doBytes: 0 }
    return <div className="space-y-6">
      <Group title="Worker ini (hari ini)">
        <Meter label="Request" usageKey="workerRequests" value={worker.requests} note={worker.errors ? `${integer.format(worker.errors)} error` : undefined} />
        <Meter label="CPU per request (P99)" usageKey="workerCpuP99Ms" value={worker.cpuP99Ms} />
        <Meter label="Request Durable Objects" usageKey="doRequests" value={worker.doRequests} />
        <Meter label="Data Durable Objects" usageKey="doBytes" value={worker.doBytes} />
      </Group>
      <p className="text-sm text-muted-foreground">Kuota gratis berlaku untuk seluruh akun, dibagi dengan Worker lain di akun yang sama. Lihat pemakaian seluruh akun, termasuk R2 dan AI, di <Link className="underline" to={`/app/akun?id=${accountId}`}>Akun Cloudflare</Link>.</p>
      <Footer report={report} usage={usage} />
    </div>
  }}</UsageState>
}

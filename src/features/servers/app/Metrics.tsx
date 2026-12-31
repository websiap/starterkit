/** @jsxImportSource react */
import { AGENT_VERSION, agentOutdated, type Metrics, type Server } from '@/features/servers/contract'
import { Badge } from '@/ui/components/badge'
import { cn } from '@/ui/utils'
import { formatBytes, formatDiskLabel, formatNumber, formatUptime, formatUsage, percent } from './format'

/** The disk worth a glance on the list: the root filesystem, else the fullest (a read-only image is always full). */
const mainDisk = (metrics: Metrics) => metrics.disks.find(disk => disk.mount === '/') ?? metrics.disks.reduce<Metrics['disks'][number] | null>((top, disk) =>
  !top || percent(disk.used, disk.total) > percent(top.used, top.total) ? disk : top, null)

/** One line for a server card: CPU, memory, and the main disk (used/total and percentage). */
export function MetricsLine({ metrics }: { metrics: Metrics }) {
  const disk = mainDisk(metrics)
  return <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
    <span className="whitespace-nowrap">CPU {formatNumber(metrics.cpu)}%</span>
    <span className="whitespace-nowrap">RAM {formatUsage(metrics.mem_used, metrics.mem_total)}</span>
    {disk && <span className="inline-flex min-w-0 max-w-full items-baseline gap-1" title={`Disk ${disk.mount}`}>
      <span className="min-w-0 truncate">{formatDiskLabel(disk.mount)}</span>
      <span className="shrink-0 whitespace-nowrap">{formatUsage(disk.used, disk.total)}</span>
    </span>}
  </div>
}

function Meter({ label, value, detail }: { label: string; value: number; detail: string }) {
  return <div className="space-y-1.5">
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="truncate font-medium">{label}</span>
      <span className="shrink-0 text-muted-foreground">{detail}</span>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
      <div className={cn('h-full rounded-full', value >= 90 ? 'bg-destructive' : value >= 75 ? 'bg-amber-500' : 'bg-primary')} style={{ width: `${Math.min(100, value)}%` }} />
    </div>
  </div>
}

/** CPU, memory, every disk, load, and uptime, as the agent last reported them. */
export function MetricsPanel({ metrics }: { metrics: Metrics }) {
  return <div className="space-y-4">
    <Meter label="CPU" value={metrics.cpu} detail={`${formatNumber(metrics.cpu)}%`} />
    <Meter label="Memori" value={percent(metrics.mem_used, metrics.mem_total)}
      detail={`${formatBytes(metrics.mem_used)} dari ${formatBytes(metrics.mem_total)}`} />
    {metrics.disks.map((disk) => <Meter key={disk.mount} label={`Disk ${disk.mount}`} value={percent(disk.used, disk.total)}
      detail={`${formatBytes(disk.used)} dari ${formatBytes(disk.total)}`} />)}
    <dl className="grid grid-cols-2 gap-3 text-sm">
      <div><dt className="text-muted-foreground">Beban (1, 5, 15 menit)</dt><dd>{metrics.load.map(formatNumber).join(' · ') || '-'}</dd></div>
      <div><dt className="text-muted-foreground">Menyala selama</dt><dd>{formatUptime(metrics.uptime)}</dd></div>
    </dl>
  </div>
}

/** Marks an agent older than the one this app ships; updates are manual (install again with a new token). */
export function OutdatedBadge({ server }: { server: Server }) {
  if (!agentOutdated(server.agent_version)) return null
  return <Badge variant="warning" title={`Versi terbaru ${AGENT_VERSION}`}>Agent perlu diperbarui</Badge>
}

/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import {
  HISTORY_RANGES,
  type HistoryRange,
  type ServerDetailResponse,
} from '@/features/agents/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import {
  formatBytes,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatRate,
  formatUptime,
  statusMeta,
} from './format'
import { ContainersSection } from './ContainersSection'
import { LineChart } from './LineChart'

const RANGE_OPTIONS: HistoryRange[] = ['24h', '7d', '30d']

function FactRow({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="truncate text-sm font-medium">{value}</dd>
  </div>
}

export default function ServerDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [range, setRange] = useState<HistoryRange>('24h')

  const { data, error } = useQuery<ServerDetailResponse>({
    queryKey: [`/api/admin/servers/${id}?range=${range}`],
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    enabled: Boolean(id),
  })

  if (error) {
    return <div className="space-y-4">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/admin/servers"><ArrowLeft />Kembali ke server</Link>
      </Button>
      <Alert variant="destructive" role="alert">
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    </div>
  }

  if (!data) {
    return <div className="space-y-4">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/admin/servers"><ArrowLeft />Kembali ke server</Link>
      </Button>
      <p role="status" className="text-sm text-muted-foreground">Memuat detail server…</p>
    </div>
  }

  const { server, history, stepSeconds } = data
  const meta = statusMeta(server.status)
  const live = server.live
  const showDay = range !== '24h'

  const swapText = live?.swapGb !== null && live?.swapGb !== undefined && live.swapGb > 0
    ? `${formatNumber(live.swapUsedGb ?? 0)} / ${formatNumber(live.swapGb)} GB`
    : '-'
  const coresText = server.cores !== null
    ? `${server.cores} core / ${server.threads ?? server.cores} thread`
    : '-'

  return <div className="space-y-6">
    <div className="space-y-2">
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to="/admin/servers"><ArrowLeft />Kembali ke server</Link>
      </Button>
      <PageHeader
        title={server.name}
        description={server.hostname ? [server.hostname, server.os_name].filter(Boolean).join(' · ') : 'Agent belum terhubung'}
        actions={<Badge variant={meta.variant}>{meta.label}</Badge>}
      />
    </div>

    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Informasi sistem</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4">
            <FactRow label="Hostname" value={server.hostname ?? '-'} />
            <FactRow label="OS" value={server.os_name ?? '-'} />
            <FactRow label="Arsitektur" value={server.arch ?? '-'} />
            <FactRow label="CPU" value={coresText} />
            <FactRow label="Memori" value={formatBytes(server.memory_total)} />
            <FactRow label="Versi agent" value={live?.agentVersion ?? server.agent_version ?? '-'} />
            <FactRow label="Aktif selama" value={live?.uptime !== null && live?.uptime !== undefined ? formatUptime(live.uptime) : '-'} />
            <FactRow label="Terakhir terlihat" value={formatDateTime(live?.lastReportAt ?? server.last_seen_at)} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Nilai saat ini</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4">
            <FactRow label="CPU" value={formatPercent(live?.cpu ?? null)} />
            <FactRow label="Memori" value={formatPercent(live?.mem ?? null)} />
            <FactRow label="Swap" value={swapText} />
            <FactRow label="Disk" value={formatPercent(live?.dsk ?? null)} />
            <FactRow
              label="Jaringan"
              value={live?.bwTx !== null && live?.bwTx !== undefined
                ? `↑ ${formatRate(live.bwTx)} / ↓ ${formatRate(live.bwRx)}`
                : '-'}
            />
            <FactRow
              label="Beban (1, 5, 15 mnt)"
              value={live && live.loadAvg.length > 0 ? live.loadAvg.map(formatNumber).join(' · ') : '-'}
            />
          </dl>
        </CardContent>
      </Card>
    </div>

    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Riwayat</h2>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rentang waktu">
          {RANGE_OPTIONS.map(opt => (
            <Button
              key={opt}
              size="sm"
              variant={range === opt ? 'default' : 'outline'}
              onClick={() => setRange(opt)}
            >
              {HISTORY_RANGES[opt].label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <LineChart
          title="CPU"
          stepSeconds={stepSeconds}
          maxY={100}
          showDay={showDay}
          formatValue={v => `${formatNumber(v)}%`}
          series={[{ key: 'cpu', label: 'CPU', color: '#2563eb', values: history.map(p => ({ bucket: p.bucket, value: p.cpu })) }]}
        />
        <LineChart
          title="Memori"
          stepSeconds={stepSeconds}
          maxY={100}
          showDay={showDay}
          formatValue={v => `${formatNumber(v)}%`}
          series={[{ key: 'mem', label: 'Memori', color: '#16a34a', values: history.map(p => ({ bucket: p.bucket, value: p.mem })) }]}
        />
        <LineChart
          title="Disk"
          stepSeconds={stepSeconds}
          maxY={100}
          showDay={showDay}
          formatValue={v => `${formatNumber(v)}%`}
          series={[{ key: 'dsk', label: 'Disk', color: '#d97706', values: history.map(p => ({ bucket: p.bucket, value: p.dsk })) }]}
        />
        <LineChart
          title="Jaringan"
          stepSeconds={stepSeconds}
          showDay={showDay}
          formatValue={v => formatRate(v)}
          series={[
            { key: 'tx', label: 'Kirim', color: '#2563eb', values: history.map(p => ({ bucket: p.bucket, value: p.tx })) },
            { key: 'rx', label: 'Terima', color: '#0891b2', values: history.map(p => ({ bucket: p.bucket, value: p.rx })) },
          ]}
        />
      </div>
    </section>

    <ContainersSection serverId={String(server.id)} />
  </div>
}

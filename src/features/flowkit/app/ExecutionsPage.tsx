/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, History, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { Execution, ExecutionDetail, ExecutionStep, Flow } from '@/features/flowkit/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { DetailDrawer, useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { queryClient } from '@/ui/shared'

const STATUS_META: Record<Execution['status'], { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' | 'default' }> = {
  succeeded: { label: 'Berhasil', variant: 'success' },
  filtered: { label: 'Disaring', variant: 'warning' },
  waiting: { label: 'Menunggu (Delay)', variant: 'default' },
  running: { label: 'Berjalan', variant: 'default' },
  queued: { label: 'Antre', variant: 'secondary' },
  failed: { label: 'Gagal', variant: 'destructive' },
}

const STEP_STATUS_LABEL: Record<ExecutionStep['status'], { label: string; variant: 'success' | 'warning' | 'destructive' | 'default' }> = {
  succeeded: { label: 'Berhasil', variant: 'success' },
  filtered: { label: 'Disaring', variant: 'warning' },
  waiting: { label: 'Menunggu', variant: 'default' },
  running: { label: 'Berjalan', variant: 'default' },
  failed: { label: 'Gagal', variant: 'destructive' },
}

const timeFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'medium' })

function formatDuration(started: number, finished: number | null): string {
  if (!finished) return '—'
  const ms = Math.max(0, finished - started)
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(2)} dtk`
}

export default function ExecutionsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const flowFilter = searchParams.get('flowId') || 'all'
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [liveConnected, setLiveConnected] = useState(false)
  const view = useViewParam('view')

  // Live execution updates via Durable Object hibernatable WebSocket
  useEffect(() => {
    let closed = false
    let ws: WebSocket | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null

    function connectWs() {
      if (closed) return
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      ws = new WebSocket(`${proto}//${window.location.host}/api/flowkit/ws`)
      ws.onopen = () => {
        setLiveConnected(true)
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.send('ping')
        }, 25_000)
      }
      ws.onmessage = (event) => {
        if (event.data === 'pong') return
        void queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/api/flowkit/executions') })
      }
      ws.onclose = () => {
        setLiveConnected(false)
        if (pingTimer) clearInterval(pingTimer)
        if (!closed) timer = setTimeout(connectWs, 3_000)
      }
      ws.onerror = () => ws?.close()
    }

    connectWs()
    return () => {
      closed = true
      if (timer) clearTimeout(timer)
      if (pingTimer) clearInterval(pingTimer)
      ws?.close()
    }
  }, [])

  function setFlowFilter(next: string) {
    setSearchParams(current => {
      const copy = new URLSearchParams(current)
      if (next === 'all') copy.delete('flowId')
      else copy.set('flowId', next)
      return copy
    })
  }

  const listUrl = flowFilter === 'all'
    ? '/api/flowkit/executions?limit=50'
    : `/api/flowkit/executions?flowId=${encodeURIComponent(flowFilter)}&limit=50`

  const { data: flowsData } = useQuery<{ flows: Flow[] }>({ queryKey: ['/api/flowkit/flows'] })
  const { data, isLoading, isFetching } = useQuery<{ executions: Execution[] }>({ queryKey: [listUrl] })
  const { data: detailData, isLoading: loadingDetail, error: detailError, refetch: refetchDetail } = useQuery<{ execution: ExecutionDetail }>({
    queryKey: [`/api/flowkit/executions/${view.id}`],
    enabled: Boolean(view.id),
  })

  const executions = (data?.executions ?? []).filter(e => statusFilter === 'all' || e.status === statusFilter)
  const detail = detailData?.execution

  return (
    <div className="space-y-6">
      <PageHeader
        title="Riwayat Eksekusi"
        description="Pantau setiap eksekusi alur beserta input, output JSON, dan galat pada tiap langkah."
        actions={
          <div className="flex items-center gap-2">
            {liveConnected && <Badge variant="success">● Live</Badge>}
            <Button variant="outline" size="sm" onClick={() => void queryClient.invalidateQueries({ queryKey: [listUrl] })} disabled={isFetching}>
              <RefreshCw className={`size-4 ${isFetching ? 'animate-spin' : ''}`} />Muat ulang
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Select value={flowFilter} onValueChange={setFlowFilter}>
          <SelectTrigger className="w-56"><SelectValue placeholder="Semua alur" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua alur</SelectItem>
            {(flowsData?.flows ?? []).map(f => <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Semua status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            {Object.entries(STATUS_META).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-lg border bg-muted/40" />
      ) : executions.length === 0 ? (
        <EmptyState
          icon={History}
          title="Belum ada riwayat eksekusi"
          description="Aktifkan sebuah alur lalu kirim webhook atau tunggu jadwalnya berjalan untuk melihat log di sini."
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Alur</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Sumber</TableHead>
                <TableHead>Durasi</TableHead>
                <TableHead>Mulai</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {executions.map(exec => {
                const meta = STATUS_META[exec.status]
                return (
                  <TableRow key={exec.id} className="cursor-pointer" onClick={() => view.open(exec.id)}>
                    <TableCell className="font-mono text-xs">#{exec.id}</TableCell>
                    <TableCell className="font-medium">{exec.flow_name ?? `Alur #${exec.flow_id}`}</TableCell>
                    <TableCell><Badge variant={meta.variant}>{meta.label}</Badge></TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{exec.trigger_source}</TableCell>
                    <TableCell className="text-sm">{formatDuration(exec.started_at, exec.finished_at)}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{timeFmt.format(new Date(exec.started_at))}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <DetailDrawer
        open={Boolean(view.id)}
        onOpenChange={(open) => { if (!open) view.close() }}
        wide
        loading={loadingDetail}
        error={detailError instanceof Error ? detailError.message : null}
        onRetry={() => void refetchDetail()}
        title={detail ? `${detail.flow_name ?? `Alur #${detail.flow_id}`} (#${detail.id})` : 'Detail eksekusi'}
        subtitle={detail ? `${detail.trigger_source} • ${timeFmt.format(new Date(detail.started_at))}` : undefined}
        status={detail ? <Badge variant={STATUS_META[detail.status].variant}>{STATUS_META[detail.status].label}</Badge> : undefined}
        actions={
          detail && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`/app/flows/${detail.flow_id}`}><ExternalLink className="size-3.5" />Buka editor alur</Link>
            </Button>
          )
        }
      >
        {detail && (
          <div className="space-y-4">
            {detail.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {detail.error}
              </div>
            )}
            <div className="space-y-3">
              {detail.steps.map(step => {
                const stMeta = STEP_STATUS_LABEL[step.status]
                return (
                  <div key={step.id} className="space-y-2 rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-xs font-semibold">
                        Langkah {step.position} • {step.app_key}.{step.action_key}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{formatDuration(step.started_at, step.finished_at)}</span>
                        <Badge variant={stMeta.variant}>{stMeta.label}</Badge>
                      </div>
                    </div>
                    {step.error && <p className="text-xs text-destructive">{step.error}</p>}
                    {step.input !== null && (
                      <div>
                        <p className="mb-1 text-xs font-medium text-muted-foreground">Input</p>
                        <pre className="max-h-40 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(step.input, null, 2)}</pre>
                      </div>
                    )}
                    {step.output !== null && (
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <p className="text-xs font-medium text-muted-foreground">Output</p>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-xs"
                            onClick={() => {
                              void navigator.clipboard?.writeText(JSON.stringify(step.output, null, 2))
                              toast.success('Output JSON disalin.')
                            }}
                          >
                            <Copy className="size-3" />Salin
                          </Button>
                        </div>
                        <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(step.output, null, 2)}</pre>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  )
}

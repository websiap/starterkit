/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, PlayCircle } from 'lucide-react'
import { LOCALE } from '@/locale'
import type { RunStatus, RunSummary } from '@/features/alurkerja/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'

function formatDate(ms: number | null): string {
  if (ms === null) return '–'
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms))
}

export default function RunsList() {
  const [status, setStatus] = useState<'all' | RunStatus>('active')
  const [mine, setMine] = useState(false)

  const query = new URLSearchParams()
  if (status !== 'all') query.set('status', status)
  if (mine) query.set('mine', '1')
  const url = `/api/alurkerja/runs${query.toString() ? `?${query.toString()}` : ''}`

  const { data: runs, isLoading, error } = useQuery<RunSummary[]>({ queryKey: [url] })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Eksekusi"
        description="Pantau seluruh eksekusi checklist yang sedang berjalan maupun yang telah selesai."
      />

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error instanceof Error ? error.message : 'Gagal memuat eksekusi.'}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={status} onValueChange={(v) => setStatus(v as 'all' | RunStatus)}>
          <TabsList>
            <TabsTrigger value="active">Aktif</TabsTrigger>
            <TabsTrigger value="completed">Selesai</TabsTrigger>
            <TabsTrigger value="all">Semua</TabsTrigger>
          </TabsList>
        </Tabs>

        <Button variant={mine ? 'secondary' : 'outline'} size="sm" onClick={() => setMine((v) => !v)}>
          {mine ? 'Ditugaskan ke saya ✓' : 'Ditugaskan ke saya'}
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (runs ?? []).length === 0 ? (
        <EmptyState
          icon={PlayCircle}
          title="Belum ada eksekusi"
          description="Jalankan alur kerja yang sudah diterbitkan dari menu Pustaka."
          action={
            <Button asChild size="sm">
              <Link to="/app/library">Buka Pustaka</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {(runs ?? []).map((run) => {
            const pct = run.totalTasks ? Math.round((run.completedTasks / run.totalTasks) * 100) : 0
            return (
              <Link
                key={run.id}
                to={`/app/runs/${run.id}`}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{run.title}</span>
                    <Badge variant={run.status === 'completed' ? 'default' : 'secondary'}>
                      {run.status === 'completed' ? 'Selesai' : 'Berjalan'}
                    </Badge>
                    <Badge variant="outline">v{run.versionNo}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {run.workflowEmoji ? `${run.workflowEmoji} ` : ''}
                    {run.workflowTitle} · Dimulai oleh {run.startedByName}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col gap-1.5 sm:w-48 sm:items-end">
                  <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
                    <span>{run.completedTasks}/{run.totalTasks} tugas</span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3" />
                      {formatDate(run.dueAt)}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

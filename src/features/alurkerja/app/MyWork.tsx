/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CheckSquare, FolderKanban, Hand, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import { ORG_ROLE_LABELS, type MyWorkPayload, type MyWorkTaskRunItem } from '@/features/alurkerja/contract'
import type { DueBucket } from '@/features/alurkerja/dates'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, useUnsaved, type Workspace } from '@/ui/shared'
import { SnoozeButton } from './SnoozeButton'

/** Snoozed tasks sit in a group of their own, whatever their due date. */
type Group = DueBucket | 'snoozed'
const groupOf = (item: MyWorkTaskRunItem): Group => (item.snoozedUntil !== null ? 'snoozed' : item.bucket)

const BUCKET_ORDER: Group[] = ['overdue', 'today', 'this_week', 'upcoming', 'no_due', 'snoozed']
const BUCKET_LABEL: Record<Group, string> = {
  overdue: 'Terlambat',
  today: 'Hari ini',
  this_week: 'Minggu ini',
  upcoming: 'Mendatang',
  no_due: 'Tanpa tenggat',
  snoozed: 'Ditunda',
}

function formatDue(ms: number | null, tz: string): string {
  if (ms === null) return 'Tanpa tenggat'
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms))
}

export default function MyWork() {
  const { user } = useOutletContext<Workspace>()
  const qc = useQueryClient()
  const [workflowFilter, setWorkflowFilter] = useState<string>('all')
  const [newTitle, setNewTitle] = useState('')
  const [newDue, setNewDue] = useState('')
  const [adding, setAdding] = useState(false)

  useUnsaved(newTitle.trim().length > 0 || newDue.length > 0, adding)

  const { data, isLoading, error } = useQuery<MyWorkPayload>({
    queryKey: ['/api/alurkerja/my-work'],
  })

  const workflows = useMemo(() => {
    const map = new Map<number, string>()
    for (const item of data?.taskRuns ?? []) {
      map.set(item.workflowId, `${item.workflowEmoji ? `${item.workflowEmoji} ` : ''}${item.workflowTitle}`)
    }
    return [...map.entries()]
  }, [data])

  const filteredTasks = useMemo(() => {
    const list = data?.taskRuns ?? []
    if (workflowFilter === 'all') return list
    const id = Number(workflowFilter)
    return list.filter((item) => item.workflowId === id)
  }, [data, workflowFilter])

  const groupedTasks = useMemo(() => {
    const map = new Map<Group, MyWorkTaskRunItem[]>()
    for (const bucket of BUCKET_ORDER) map.set(bucket, [])
    for (const item of filteredTasks) {
      map.get(groupOf(item))!.push(item)
    }
    return BUCKET_ORDER.map((bucket) => ({ bucket, items: map.get(bucket)! })).filter((g) => g.items.length > 0)
  }, [filteredTasks])

  const overdueCount = (data?.taskRuns ?? []).filter((t) => groupOf(t) === 'overdue').length
  const todayCount = (data?.taskRuns ?? []).filter((t) => groupOf(t) === 'today').length
  const pendingPersonalCount = (data?.standaloneTasks ?? []).filter((t) => t.status === 'pending').length
  const isGuest = data?.orgRole === 'guest'
  const tz = data?.timezone || 'Asia/Jakarta'

  async function addPersonalTask(e: React.FormEvent) {
    e.preventDefault()
    if (!newTitle.trim()) return
    setAdding(true)
    try {
      await request('/api/alurkerja/tasks', 'POST', {
        title: newTitle.trim(),
        dueDate: newDue || null,
      })
      setNewTitle('')
      setNewDue('')
      toast.success('Tugas pribadi ditambahkan.')
      await qc.invalidateQueries({ queryKey: ['/api/alurkerja/my-work'] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambahkan tugas.')
    } finally {
      setAdding(false)
    }
  }

  async function togglePersonalTask(id: number, current: 'pending' | 'completed') {
    try {
      await request(`/api/alurkerja/tasks/${id}`, 'PATCH', {
        status: current === 'completed' ? 'pending' : 'completed',
      })
      await qc.invalidateQueries({ queryKey: ['/api/alurkerja/my-work'] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui tugas.')
    }
  }

  async function deletePersonalTask(id: number) {
    try {
      await request(`/api/alurkerja/tasks/${id}`, 'DELETE')
      toast.success('Tugas pribadi dihapus.')
      await qc.invalidateQueries({ queryKey: ['/api/alurkerja/my-work'] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus tugas.')
    }
  }

  async function snooze(url: string, method: 'POST' | 'PATCH', body: object) {
    await request(url, method, body)
    await qc.invalidateQueries({ queryKey: ['/api/alurkerja/my-work'] })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tugas Saya"
        description={`Halo, ${user.display_name || user.username}. Semua tugas eksekusi yang ditugaskan kepada Anda dan tugas pribadi tampil di sini.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data && <Badge variant="secondary">Peran: {ORG_ROLE_LABELS[data.orgRole]}</Badge>}
            {!isGuest && (
              <Button asChild variant="outline" size="sm">
                <Link to="/app/library">
                  <FolderKanban className="size-4" />
                  Buka Pustaka
                </Link>
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error instanceof Error ? error.message : 'Gagal memuat tugas.'}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Terlambat</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums text-destructive">
            {isLoading ? <Skeleton className="h-8 w-12" /> : overdueCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Jatuh tempo hari ini</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {isLoading ? <Skeleton className="h-8 w-12" /> : todayCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Tugas pribadi aktif</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {isLoading ? <Skeleton className="h-8 w-12" /> : pendingPersonalCount}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Tugas Eksekusi ({filteredTasks.length})</h2>
            {workflows.length > 0 && (
              <select
                aria-label="Filter alur kerja"
                className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-sm"
                value={workflowFilter}
                onChange={(e) => setWorkflowFilter(e.target.value)}
              >
                <option value="all">Semua alur kerja</option>
                {workflows.map(([id, title]) => (
                  <option key={id} value={String(id)}>{title}</option>
                ))}
              </select>
            )}
          </div>

          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          ) : groupedTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="Belum ada tugas eksekusi aktif"
              description={
                isGuest
                  ? 'Tugas dari alur kerja yang dibagikan kepada Anda akan muncul di sini.'
                  : 'Mulai eksekusi dari Pustaka untuk melihat tugas yang ditugaskan kepada Anda.'
              }
              action={
                !isGuest ? (
                  <Button asChild size="sm">
                    <Link to="/app/library">Jelajahi Pustaka</Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-5">
              {groupedTasks.map(({ bucket, items }) => (
                <div key={bucket} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h3 className={`text-xs font-semibold uppercase tracking-wide ${bucket === 'overdue' ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {BUCKET_LABEL[bucket]}
                    </h3>
                    <Badge variant={bucket === 'overdue' ? 'destructive' : 'outline'}>{items.length}</Badge>
                  </div>
                  <div className="space-y-2">
                    {items.map((item) => (
                      <div key={item.id} className="relative flex items-center gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50">
                        <Link
                          to={`/app/runs/${item.runId}?task=${encodeURIComponent(item.taskKey)}`}
                          className="flex min-w-0 flex-1 flex-col gap-2 after:absolute after:inset-0 after:rounded-xl sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{item.title}</span>
                              {item.kind === 'approval' && (
                                <Badge variant="default" className="text-[11px]">
                                  Persetujuan
                                </Badge>
                              )}
                              {item.isStop && (
                                <Badge variant="secondary" className="gap-1 text-[11px]">
                                  <Hand className="size-3" />
                                  Penghenti
                                </Badge>
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {item.workflowEmoji ? `${item.workflowEmoji} ` : ''}
                              {item.workflowTitle} · {item.runTitle}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <CalendarClock className="size-3.5" />
                            <span className={bucket === 'overdue' ? 'font-medium text-destructive' : ''}>
                              {item.snoozedUntil !== null ? `Ditunda sampai ${formatDue(item.snoozedUntil, tz)}` : formatDue(item.dueAt, tz)}
                            </span>
                          </div>
                        </Link>
                        {/* Above the link that covers the card. */}
                        <div className="relative z-10 shrink-0">
                          <SnoozeButton
                            compact
                            snoozedUntil={item.snoozedUntil}
                            timezone={tz}
                            label={item.title}
                            save={(date) => snooze(`/api/alurkerja/runs/${item.runId}/tasks/${encodeURIComponent(item.taskKey)}/snooze`, 'POST', { date })}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {!isGuest && (
          <section className="space-y-4 min-w-0">
            <h2 className="text-base font-semibold">Tugas Pribadi</h2>
            <Card>
              <CardContent className="space-y-4 pt-5">
                <form onSubmit={(e) => void addPersonalTask(e)} className="space-y-2">
                  <Input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Tambah tugas pribadi baru..."
                    maxLength={200}
                  />
                  <div className="flex gap-2">
                    <Input
                      type="date"
                      aria-label="Tenggat tugas pribadi"
                      value={newDue}
                      onChange={(e) => setNewDue(e.target.value)}
                      className="flex-1"
                    />
                    <Button type="submit" size="sm" disabled={adding || !newTitle.trim()}>
                      <Plus className="size-4" />
                      Tambah
                    </Button>
                  </div>
                </form>

                <div className="space-y-2">
                  {(data?.standaloneTasks ?? []).length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      Belum ada tugas pribadi.
                    </p>
                  ) : (
                    (data?.standaloneTasks ?? []).map((task) => (
                      <div
                        key={task.id}
                        className="flex items-start gap-2.5 rounded-lg border bg-background p-3"
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={task.status === 'completed'}
                          onCheckedChange={() => void togglePersonalTask(task.id, task.status)}
                          aria-label={`Tandai ${task.title}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className={task.status === 'completed' ? 'text-sm line-through text-muted-foreground' : 'text-sm font-medium'}>
                            {task.title}
                          </div>
                          {task.dueAt !== null && (
                            <div className={`text-xs ${task.status === 'pending' && task.bucket === 'overdue' ? 'text-destructive' : 'text-muted-foreground'}`}>
                              {formatDue(task.dueAt, tz)}
                            </div>
                          )}
                          {task.snoozedUntil !== null && (
                            <div className="text-xs text-muted-foreground">Ditunda sampai {formatDue(task.snoozedUntil, tz)}</div>
                          )}
                        </div>
                        {task.status === 'pending' && (
                          <SnoozeButton
                            compact
                            snoozedUntil={task.snoozedUntil}
                            timezone={tz}
                            label={task.title}
                            save={(date) => snooze(`/api/alurkerja/tasks/${task.id}`, 'PATCH', { snoozeDate: date })}
                          />
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 shrink-0"
                          aria-label={`Hapus ${task.title}`}
                          onClick={() => void deletePersonalTask(task.id)}
                        >
                          <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </section>
        )}
      </div>
    </div>
  )
}

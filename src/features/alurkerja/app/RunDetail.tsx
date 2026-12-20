/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Circle,
  Hand,
  RotateCcw,
  Save,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import type {
  DirectoryPayload,
  PrincipalRef,
  RunDetail,
  RunValues,
} from '@/features/alurkerja/contract'
import { RichView } from './RichText'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { FormSheet } from '@/ui/FormSheet'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

function formatDue(ms: number | null, tz: string): string {
  if (ms === null) return 'Tanpa tenggat'
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms))
}

export default function RunDetailPage() {
  const { id } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const qc = useQueryClient()

  const runUrl = `/api/alurkerja/runs/${id}`
  const { data: run, isLoading, error } = useQuery<RunDetail>({ queryKey: [runUrl], enabled: Boolean(id) })
  const { data: directory } = useQuery<DirectoryPayload>({
    queryKey: ['/api/alurkerja/directory'],
    retry: false,
  })

  const [draftValues, setDraftValues] = useState<RunValues>({})
  const [valuesDirty, setValuesDirty] = useState(false)
  const [savingValues, setSavingValues] = useState(false)
  const [actingTask, setActingTask] = useState(false)

  // Assignee editor state
  const [assigneeSheetOpen, setAssigneeSheetOpen] = useState(false)
  const [selectedAssignees, setSelectedAssignees] = useState<PrincipalRef[]>([])
  const [savingAssignees, setSavingAssignees] = useState(false)

  useEffect(() => {
    if (!run) return
    setDraftValues(run.values)
    setValuesDirty(false)
  }, [run?.id, run?.updatedAt])

  const visibleTaskRuns = useMemo(() => (run?.taskRuns ?? []).filter((t) => !t.isHidden), [run])
  const requestedKey = searchParams.get('task')
  const activeTaskRun =
    visibleTaskRuns.find((t) => t.taskKey === requestedKey) ?? visibleTaskRuns[0] ?? null
  const activeTaskDef =
    run?.schema.tasks.find((t) => t.key === activeTaskRun?.taskKey) ?? null

  const blockedByStop = useMemo(() => {
    if (!activeTaskRun) return null
    for (const prev of visibleTaskRuns) {
      if (prev.position >= activeTaskRun.position) break
      if (prev.isStop && prev.status !== 'completed' && prev.status !== 'approved') {
        return prev
      }
    }
    return null
  }, [visibleTaskRuns, activeTaskRun])

  const userNameMap = useMemo(() => new Map((directory?.users ?? []).map((u) => [u.id, u.displayName])), [directory])
  const groupNameMap = useMemo(() => new Map((directory?.groups ?? []).map((g) => [g.id, g.name])), [directory])

  function principalLabel(ref: PrincipalRef): string {
    if (ref.type === 'group') return `Grup: ${groupNameMap.get(ref.id) ?? `#${ref.id}`}`
    return userNameMap.get(ref.id) ?? `User #${ref.id}`
  }

  function setFieldValue(key: string, value: string | number | string[] | null) {
    setDraftValues((prev) => ({ ...prev, [key]: value }))
    setValuesDirty(true)
  }

  async function saveValues(silent = false): Promise<boolean> {
    if (!run || !activeTaskDef) return true
    const taskFieldKeys = activeTaskDef.widgets.filter((w) => w.kind === 'field').map((w) => w.key)
    if (!taskFieldKeys.length) return true
    const patch: RunValues = {}
    for (const key of taskFieldKeys) {
      if (key in draftValues) patch[key] = draftValues[key] ?? null
    }
    setSavingValues(true)
    try {
      const updated = await request<RunDetail>(`/api/alurkerja/runs/${run.id}/values`, 'PATCH', { values: patch })
      qc.setQueryData([runUrl], updated)
      setValuesDirty(false)
      if (!silent) toast.success('Nilai form tersimpan.')
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan nilai form.')
      return false
    } finally {
      setSavingValues(false)
    }
  }

  async function toggleSubtask(subtaskId: string) {
    if (!run || !activeTaskRun) return
    const nextDone = activeTaskRun.subtasksDone.includes(subtaskId)
      ? activeTaskRun.subtasksDone.filter((k) => k !== subtaskId)
      : [...activeTaskRun.subtasksDone, subtaskId]
    try {
      const updated = await request<RunDetail>(`/api/alurkerja/runs/${run.id}/values`, 'PATCH', {
        subtasks: { taskKey: activeTaskRun.taskKey, done: nextDone },
      })
      qc.setQueryData([runUrl], updated)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan status sub-tugas.')
    }
  }

  async function handleCompleteTask() {
    if (!run || !activeTaskRun) return
    setActingTask(true)
    try {
      if (valuesDirty) {
        const saved = await saveValues(true)
        if (!saved) return
      }
      const updated = await request<RunDetail>(
        `/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/complete`,
        'POST',
      )
      qc.setQueryData([runUrl], updated)
      toast.success('Tugas selesai.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyelesaikan tugas.')
    } finally {
      setActingTask(false)
    }
  }

  async function handleReopenTask() {
    if (!run || !activeTaskRun) return
    setActingTask(true)
    try {
      const updated = await request<RunDetail>(
        `/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/reopen`,
        'POST',
      )
      qc.setQueryData([runUrl], updated)
      toast.success('Tugas dibuka kembali.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuka kembali tugas.')
    } finally {
      setActingTask(false)
    }
  }

  function openAssigneeSheet() {
    if (!activeTaskRun) return
    setSelectedAssignees([...activeTaskRun.assignees])
    setAssigneeSheetOpen(true)
  }

  function togglePrincipal(ref: PrincipalRef) {
    setSelectedAssignees((prev) => {
      const exists = prev.some((p) => p.type === ref.type && p.id === ref.id)
      return exists ? prev.filter((p) => !(p.type === ref.type && p.id === ref.id)) : [...prev, ref]
    })
  }

  async function saveAssignees() {
    if (!run || !activeTaskRun) return
    setSavingAssignees(true)
    try {
      const updated = await request<RunDetail>(
        `/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/assignees`,
        'PUT',
        { assignees: selectedAssignees },
      )
      qc.setQueryData([runUrl], updated)
      setAssigneeSheetOpen(false)
      toast.success('Penanggung jawab diperbarui.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui penanggung jawab.')
    } finally {
      setSavingAssignees(false)
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (error || !run) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertDescription>{error instanceof Error ? error.message : 'Eksekusi tidak ditemukan.'}</AlertDescription>
      </Alert>
    )
  }

  const pct = run.totalTasks ? Math.round((run.completedTasks / run.totalTasks) * 100) : 0

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/app/runs', label: 'Kembali ke Daftar Eksekusi' }}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{run.title}</span>
            <Badge variant={run.status === 'completed' ? 'default' : 'secondary'}>
              {run.status === 'completed' ? 'Selesai' : 'Berjalan'}
            </Badge>
            <Badge variant="outline">v{run.versionNo}</Badge>
          </span>
        }
        description={`${run.workflowEmoji ? `${run.workflowEmoji} ` : ''}${run.workflowTitle} · Progres ${run.completedTasks}/${run.totalTasks} tugas (${pct}%)`}
        actions={
          <div className="w-full space-y-1 sm:w-44">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-xs text-muted-foreground sm:text-right">
              Tenggat: {formatDue(run.dueAt, run.timezone)}
            </p>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[290px_1fr]">
        {/* Task sidebar */}
        <aside className="min-w-0 space-y-1.5 rounded-xl border bg-card p-3">
          {visibleTaskRuns.map((tr, idx) => {
            const done = tr.status === 'completed' || tr.status === 'approved'
            const isSelected = tr.taskKey === activeTaskRun?.taskKey
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => setSearchParams({ task: tr.taskKey })}
                className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors ${
                  isSelected
                    ? 'border-primary bg-primary/5 font-medium'
                    : 'border-transparent hover:bg-muted/60'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className={`block truncate ${done ? 'line-through text-muted-foreground' : ''}`}>
                    {idx + 1}. {tr.title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    {tr.isStop && (
                      <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[10px]">
                        <Hand className="size-2.5" />
                        Stop
                      </Badge>
                    )}
                    {tr.dueAt !== null && <span>{formatDue(tr.dueAt, run.timezone)}</span>}
                  </span>
                </span>
              </button>
            )
          })}
        </aside>

        {/* Active task runner */}
        <section className="min-w-0 space-y-5 rounded-xl border bg-card p-5">
          {activeTaskRun && activeTaskDef ? (
            <>
              <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold">{activeTaskRun.title}</h2>
                    {activeTaskRun.isStop && (
                      <Badge variant="secondary" className="gap-1">
                        <Hand className="size-3" />
                        Tugas Penghenti
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3.5" />
                      {formatDue(activeTaskRun.dueAt, run.timezone)}
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <Users className="size-3.5" />
                      {activeTaskRun.assignees.length
                        ? activeTaskRun.assignees.map(principalLabel).join(', ')
                        : 'Belum ditugaskan'}
                    </span>
                  </div>
                </div>
                {directory && (
                  <Button variant="outline" size="sm" onClick={openAssigneeSheet}>
                    <Users className="size-3.5" />
                    Penanggung jawab
                  </Button>
                )}
              </div>

              {blockedByStop && activeTaskRun.status === 'pending' && (
                <Alert role="status">
                  <AlertTriangle className="size-4" />
                  <AlertDescription>
                    Tugas ini terkunci oleh tugas penghenti <strong>{blockedByStop.title}</strong> di atasnya. Selesaikan tugas penghenti tersebut terlebih dahulu.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-4">
                {activeTaskDef.widgets.map((widget) => {
                  if (widget.kind === 'content') {
                    if (widget.type === 'text') {
                      return (
                        <div key={widget.key} className="rounded-lg bg-muted/40 p-4">
                          {widget.label && <div className="mb-1 text-xs font-semibold text-muted-foreground">{widget.label}</div>}
                          <RichView doc={widget.doc} />
                        </div>
                      )
                    }
                    if (widget.type === 'image') {
                      return (
                        <figure key={widget.key} className="space-y-1.5">
                          {widget.label && <figcaption className="text-xs font-medium text-muted-foreground">{widget.label}</figcaption>}
                          <img src={widget.url} alt={widget.alt || widget.label || ''} className="max-h-80 rounded-lg border object-contain" />
                        </figure>
                      )
                    }
                    if (widget.type === 'video') {
                      return (
                        <div key={widget.key} className="space-y-1.5">
                          {widget.label && <div className="text-xs font-medium text-muted-foreground">{widget.label}</div>}
                          <video controls src={widget.url} className="max-h-80 w-full rounded-lg border bg-black" />
                        </div>
                      )
                    }
                    if (widget.type === 'embed') {
                      return (
                        <div key={widget.key} className="space-y-1.5">
                          {widget.label && <div className="text-xs font-medium text-muted-foreground">{widget.label}</div>}
                          <div className="aspect-video overflow-hidden rounded-lg border">
                            <iframe
                              src={widget.url}
                              title={widget.label || 'Embed'}
                              className="size-full"
                              sandbox="allow-scripts allow-same-origin allow-presentation"
                              allowFullScreen
                            />
                          </div>
                        </div>
                      )
                    }
                    if (widget.type === 'subtasks') {
                      return (
                        <div key={widget.key} className="space-y-2">
                          <Label>{widget.label || 'Sub-tugas'}</Label>
                          {widget.items.map((item) => {
                            const subId = `${widget.key}:${item.key}`
                            const checked = activeTaskRun.subtasksDone.includes(subId)
                            return (
                              <label
                                key={item.key}
                                className="flex cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-sm hover:bg-muted/40"
                              >
                                <Checkbox checked={checked} onCheckedChange={() => void toggleSubtask(subId)} />
                                <span className={checked ? 'line-through text-muted-foreground' : ''}>{item.label}</span>
                              </label>
                            )
                          })}
                        </div>
                      )
                    }
                  }

                  // Form field
                  const val = draftValues[widget.key]
                  if (widget.type === 'hidden') {
                    return (
                      <div key={widget.key} className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                        Field tersembunyi <strong>{widget.label}</strong>: <code>{String(val ?? widget.defaultValue ?? '–')}</code>
                      </div>
                    )
                  }

                  const fieldId = `field-${widget.key}`
                  return (
                    <div key={widget.key} className="space-y-1.5">
                      <Label htmlFor={fieldId}>
                        {widget.label}
                        {widget.required && <span className="ml-1 text-destructive">*</span>}
                      </Label>

                      {widget.type === 'long_text' && (
                        <Textarea
                          id={fieldId}
                          value={typeof val === 'string' ? val : ''}
                          placeholder={widget.placeholder}
                          onChange={(e) => setFieldValue(widget.key, e.target.value)}
                        />
                      )}

                      {(widget.type === 'short_text' || widget.type === 'email' || widget.type === 'website' || widget.type === 'date') && (
                        <Input
                          id={fieldId}
                          type={widget.type === 'date' ? 'date' : widget.type === 'email' ? 'email' : widget.type === 'website' ? 'url' : 'text'}
                          value={typeof val === 'string' ? val : ''}
                          placeholder={widget.placeholder}
                          onChange={(e) => setFieldValue(widget.key, e.target.value)}
                        />
                      )}

                      {widget.type === 'numbers' && (
                        <Input
                          id={fieldId}
                          type="number"
                          value={val === null || val === undefined ? '' : String(val)}
                          placeholder={widget.placeholder}
                          onChange={(e) => setFieldValue(widget.key, e.target.value === '' ? null : Number(e.target.value))}
                        />
                      )}

                      {widget.type === 'dropdown' && (
                        <select
                          id={fieldId}
                          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={typeof val === 'string' ? val : ''}
                          onChange={(e) => setFieldValue(widget.key, e.target.value || null)}
                        >
                          <option value="">Pilih...</option>
                          {(widget.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      )}

                      {widget.type === 'multi_choice' && (
                        <div className="space-y-1.5 rounded-lg border p-3">
                          {(widget.options ?? []).map((opt) => {
                            const selected = Array.isArray(val) && val.includes(opt)
                            return (
                              <label key={opt} className="flex cursor-pointer items-center gap-2 text-sm">
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={() => {
                                    const current = Array.isArray(val) ? val : []
                                    const next = selected ? current.filter((x) => x !== opt) : [...current, opt]
                                    setFieldValue(widget.key, next)
                                  }}
                                />
                                <span>{opt}</span>
                              </label>
                            )
                          })}
                        </div>
                      )}

                      {widget.type === 'user' && (
                        <select
                          id={fieldId}
                          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={val === null || val === undefined ? '' : String(val)}
                          onChange={(e) => setFieldValue(widget.key, e.target.value ? Number(e.target.value) : null)}
                        >
                          <option value="">Pilih pengguna...</option>
                          {(directory?.users ?? []).map((u) => (
                            <option key={u.id} value={u.id}>{u.displayName} (@{u.username})</option>
                          ))}
                        </select>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!valuesDirty || savingValues}
                  onClick={() => void saveValues(false)}
                >
                  <Save className="size-4" />
                  {savingValues ? 'Menyimpan...' : 'Simpan isian'}
                </Button>

                {activeTaskRun.status === 'completed' || activeTaskRun.status === 'approved' ? (
                  <Button variant="outline" size="sm" disabled={actingTask} onClick={() => void handleReopenTask()}>
                    <RotateCcw className="size-4" />
                    Buka kembali tugas
                  </Button>
                ) : (
                  <Button size="sm" disabled={actingTask || savingValues} onClick={() => void handleCompleteTask()}>
                    <CheckCircle2 className="size-4" />
                    Selesaikan tugas
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Tidak ada tugas pada eksekusi ini.</p>
          )}
        </section>
      </div>

      <FormSheet
        open={assigneeSheetOpen}
        onOpenChange={setAssigneeSheetOpen}
        title={`Penanggung jawab: ${activeTaskRun?.title ?? ''}`}
        description="Pilih pengguna atau grup yang bertanggung jawab menyelesaikan tugas ini."
        dirty={false}
        busy={savingAssignees}
        onSubmit={() => void saveAssignees()}
      >
        <div className="space-y-4">
          {(directory?.groups ?? []).length > 0 && (
            <div className="space-y-2">
              <Label>Grup</Label>
              <div className="space-y-2 rounded-lg border p-3">
                {directory!.groups.map((g) => {
                  const checked = selectedAssignees.some((a) => a.type === 'group' && a.id === g.id)
                  return (
                    <label key={g.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={checked} onCheckedChange={() => togglePrincipal({ type: 'group', id: g.id })} />
                      <span>{g.name}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
          <div className="space-y-2">
            <Label>Pengguna</Label>
            <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border p-3">
              {(directory?.users ?? []).map((u) => {
                const checked = selectedAssignees.some((a) => a.type === 'user' && a.id === u.id)
                return (
                  <label key={u.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox checked={checked} onCheckedChange={() => togglePrincipal({ type: 'user', id: u.id })} />
                    <span className="flex-1 truncate">{u.displayName}</span>
                    <span className="text-xs text-muted-foreground">@{u.username}</span>
                  </label>
                )
              })}
            </div>
          </div>
        </div>
      </FormSheet>
    </div>
  )
}

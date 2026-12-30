/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  FileText,
  Hand,
  Paperclip,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { LOCALE } from '@/locale'
import {
  APPROVAL_MODE_LABELS,
  filesLocked,
  type DirectoryPayload,
  type FileFieldValue,
  type FileMeta,
  type PrincipalRef,
  type RunDetail,
  type RunFieldValue,
  type RunValues,
  type TableColumnDef,
  type TableRowValue,
} from '@/features/alurkerja/contract'
import { evaluateRunLogic, interpolateSnippet } from '@/features/alurkerja/logic'
import { PUBLIC_FIELD_TYPES } from '@/features/alurkerja/contract-automation'
import { CommentsPanel } from './CommentsPanel'
import { EmailWidget } from './EmailWidget'
import { SnoozeButton } from './SnoozeButton'
import { TaskLinks } from './TaskLinks'
import { RichView } from './RichText'
import { LineEditor, type LineColumn, type LineRow } from '@/ui/line-editor/LineEditor'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'

function formatDue(ms: number | null, tz: string): string {
  if (ms === null) return 'Tanpa tenggat'
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms))
}

function formatDateTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

type EditableTableRow = LineRow & Record<string, string | number>

function TableFieldInput({
  columns,
  value,
  onChange,
}: {
  columns: TableColumnDef[]
  value: TableRowValue[]
  onChange: (rows: TableRowValue[]) => void
}) {
  const [rows, setRows] = useState<EditableTableRow[]>(() =>
    value.length
      ? value.map((r, i) => ({ key: `row_${i}_${Math.random().toString(36).slice(2, 6)}`, ...r }))
      : [{ key: `row_0_${Math.random().toString(36).slice(2, 6)}` }],
  )

  const lineCols = useMemo<LineColumn<EditableTableRow>[]>(
    () =>
      columns.map((col) => ({
        id: col.key,
        header: col.label,
        align: col.type === 'number' ? 'right' : 'left',
        cell: (row, update) => (
          <Input
            type={col.type === 'number' ? 'number' : 'text'}
            className="h-8 text-sm"
            value={row[col.key] === undefined ? '' : String(row[col.key])}
            onChange={(e) => {
              const raw = e.target.value
              if (col.type === 'number') {
                update({ [col.key]: raw === '' ? '' : Number(raw) } as Partial<EditableTableRow>)
              } else {
                update({ [col.key]: raw } as Partial<EditableTableRow>)
              }
            }}
          />
        ),
      })),
    [columns],
  )

  function handleChange(next: EditableTableRow[]) {
    setRows(next)
    const stripped: TableRowValue[] = []
    for (const r of next) {
      const clean: TableRowValue = {}
      let any = false
      for (const col of columns) {
        const v = r[col.key]
        if (v !== undefined && v !== '') {
          clean[col.key] = col.type === 'number' ? Number(v) : String(v)
          any = true
        }
      }
      if (any) stripped.push(clean)
    }
    onChange(stripped)
  }

  return (
    <LineEditor<EditableTableRow>
      rows={rows}
      onChange={handleChange}
      columns={lineCols}
      newRow={() => ({ key: `row_${Math.random().toString(36).slice(2, 8)}` })}
      minRows={1}
      addLabel="Tambah baris"
    />
  )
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
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(() => new Set())
  const [savingValues, setSavingValues] = useState(false)
  const [actingTask, setActingTask] = useState(false)
  const [approvalNote, setApprovalNote] = useState('')
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({})
  const [removingFile, setRemovingFile] = useState<{ widgetKey: string; file: FileFieldValue } | null>(null)
  const [uploadingFieldKey, setUploadingFieldKey] = useState<string | null>(null)

  const valuesDirty = dirtyKeys.size > 0
  useUnsaved(valuesDirty || approvalNote.trim().length > 0, savingValues || actingTask)

  // Assignee editor state
  const [assigneeSheetOpen, setAssigneeSheetOpen] = useState(false)
  const [selectedAssignees, setSelectedAssignees] = useState<PrincipalRef[]>([])
  const [savingAssignees, setSavingAssignees] = useState(false)

  useEffect(() => {
    if (!run) return
    setDraftValues(run.values)
    setDirtyKeys(new Set())
  }, [run?.id, run?.updatedAt])

  // Live AST evaluation in browser so fields & tasks react immediately while typing
  const liveLogic = useMemo(
    () => (run ? evaluateRunLogic(run, draftValues) : { hiddenTasks: new Set<string>(), hiddenFields: new Set<string>() }),
    [run, draftValues],
  )

  const visibleTaskRuns = useMemo(
    () => (run?.taskRuns ?? []).filter((t) => !liveLogic.hiddenTasks.has(t.taskKey)),
    [run, liveLogic.hiddenTasks],
  )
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
    return userNameMap.get(ref.id) ?? `Pengguna #${ref.id}`
  }

  function setFieldValue(key: string, value: RunFieldValue) {
    setDraftValues((prev) => ({ ...prev, [key]: value }))
    setDirtyKeys((prev) => {
      const next = new Set(prev)
      next.add(key)
      return next
    })
  }

  async function uploadRunFieldFile(widgetKey: string, file: File) {
    if (!run || !activeTaskRun) return
    setUploadingFieldKey(widgetKey)
    try {
      const form = new FormData()
      form.set('targetType', 'run_field')
      form.set('runId', String(run.id))
      form.set('taskKey', activeTaskRun.taskKey)
      form.set('widgetKey', widgetKey)
      form.set('file', file)
      const res = await fetch('/api/alurkerja/files', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      })
      const data = await res.json().catch(() => ({})) as Partial<FileMeta> & { error?: string }
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Gagal mengunggah file.')
      }
      const nextVal: FileFieldValue = {
        fileId: data.id,
        filename: data.filename!,
        contentType: data.contentType!,
        sizeBytes: data.sizeBytes!,
      }
      setDraftValues((prev) => ({ ...prev, [widgetKey]: nextVal }))
      void qc.invalidateQueries({ queryKey: [runUrl] })
      toast.success(`File "${data.filename}" berhasil diunggah.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengunggah file.')
    } finally {
      setUploadingFieldKey(null)
    }
  }

  /** Errors go to the dialog that asked (ConfirmDialog). */
  async function removeRunFieldFile({ widgetKey, file }: { widgetKey: string; file: FileFieldValue }) {
    await request(`/api/alurkerja/files/${file.fileId}?${new URLSearchParams({ runId: String(run!.id), widgetKey })}`, 'DELETE')
    setDraftValues((prev) => ({ ...prev, [widgetKey]: null }))
    void qc.invalidateQueries({ queryKey: [runUrl] })
    toast.success('File dihapus dari isian ini.')
  }

  async function saveValues(silent = false): Promise<boolean> {
    if (!run) return true
    const keysToSave = new Set<string>(dirtyKeys)
    if (activeTaskDef) {
      for (const w of activeTaskDef.widgets) {
        if (w.kind === 'field' && w.key in draftValues) keysToSave.add(w.key)
      }
    }
    if (!keysToSave.size) return true
    const patch: RunValues = {}
    for (const key of keysToSave) {
      if (key in draftValues) patch[key] = draftValues[key] ?? null
    }
    setSavingValues(true)
    try {
      const updated = await request<RunDetail>(`/api/alurkerja/runs/${run.id}/values`, 'PATCH', { values: patch })
      qc.setQueryData([runUrl], updated)
      setDirtyKeys(new Set())
      if (!silent) toast.success('Isian tersimpan.')
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan isian.')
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

  async function handleApproval(decision: 'approved' | 'rejected') {
    if (!run || !activeTaskRun) return
    setActingTask(true)
    try {
      if (valuesDirty) {
        const saved = await saveValues(true)
        if (!saved) return
      }
      const updated = await request<RunDetail>(
        `/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/approve`,
        'POST',
        { decision, note: approvalNote },
      )
      qc.setQueryData([runUrl], updated)
      setApprovalNote('')
      toast.success(decision === 'approved' ? 'Persetujuan dicatat.' : 'Tugas ditolak.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mencatat persetujuan.')
    } finally {
      setActingTask(false)
    }
  }

  async function handleResetApproval() {
    if (!run || !activeTaskRun) return
    setActingTask(true)
    try {
      const updated = await request<RunDetail>(
        `/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/reset-approval`,
        'POST',
      )
      qc.setQueryData([runUrl], updated)
      toast.success('Persetujuan diajukan ulang.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengajukan ulang persetujuan.')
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

  const completedCount = visibleTaskRuns.filter((t) => t.status === 'completed' || t.status === 'approved').length
  const pct = visibleTaskRuns.length ? Math.round((completedCount / visibleTaskRuns.length) * 100) : 0
  const canShareTask = activeTaskRun?.status === 'pending' && run.status === 'active' && activeTaskRun.kind === 'task'
    && activeTaskDef?.permissions?.mode !== 'restricted'
    && Boolean(activeTaskDef?.widgets.some((w) => w.kind === 'field' && (PUBLIC_FIELD_TYPES as readonly string[]).includes(w.type)))
  const taskApprovals = activeTaskRun ? run.approvals.filter((a) => a.taskKey === activeTaskRun.taskKey) : []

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
        description={`${run.workflowEmoji ? `${run.workflowEmoji} ` : ''}${run.workflowTitle} · Progres ${completedCount}/${visibleTaskRuns.length} tugas (${pct}%)`}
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
            const rejected = tr.status === 'rejected'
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
                ) : rejected ? (
                  <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                ) : tr.kind === 'approval' ? (
                  <BadgeCheck className="mt-0.5 size-4 shrink-0 text-amber-600" />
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
                        Penghenti
                      </Badge>
                    )}
                    {tr.kind === 'approval' && (
                      <Badge variant={rejected ? 'destructive' : 'outline'} className="px-1.5 py-0 text-[10px]">
                        {rejected ? 'Ditolak' : tr.status === 'approved' ? 'Disetujui' : 'Persetujuan'}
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
        <section className="min-w-0 space-y-5 overflow-x-hidden rounded-xl border bg-card p-4 sm:p-5">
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
                    {activeTaskRun.kind === 'approval' && (
                      <Badge variant={activeTaskRun.status === 'rejected' ? 'destructive' : 'default'} className="gap-1">
                        <BadgeCheck className="size-3" />
                        Persetujuan
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3.5" />
                      {formatDue(activeTaskRun.dueAt, run.timezone)}
                    </span>
                    {activeTaskRun.snoozedUntil !== null && (
                      <Badge variant="secondary">Ditunda sampai {formatDue(activeTaskRun.snoozedUntil, run.timezone)}</Badge>
                    )}
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <Users className="size-3.5" />
                      {activeTaskRun.assignees.length
                        ? activeTaskRun.assignees.map(principalLabel).join(', ')
                        : 'Belum ditugaskan'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  {activeTaskRun.status === 'pending' && run.status === 'active' && (
                    <SnoozeButton
                      key={`snooze-${activeTaskRun.id}`}
                      snoozedUntil={activeTaskRun.snoozedUntil}
                      timezone={run.timezone}
                      label={activeTaskRun.title}
                      save={async (date) => {
                        qc.setQueryData([runUrl], await request<RunDetail>(`/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/snooze`, 'POST', { date }))
                      }}
                    />
                  )}
                  {/* The directory is refused to guests, who make no links either. */}
                  {directory && canShareTask && <TaskLinks key={`links-${activeTaskRun.id}`} runId={run.id} taskKey={activeTaskRun.taskKey} taskTitle={activeTaskRun.title} />}
                  {directory && activeTaskRun.kind !== 'approval' && (
                    <Button variant="outline" size="sm" onClick={openAssigneeSheet}>
                      <Users className="size-3.5" />
                      Penanggung jawab
                    </Button>
                  )}
                </div>
              </div>

              {blockedByStop && activeTaskRun.status === 'pending' && (
                <Alert role="status">
                  <AlertTriangle className="size-4" />
                  <AlertDescription>
                    Tugas ini terkunci oleh tugas penghenti <strong>{blockedByStop.title}</strong> di atasnya. Selesaikan tugas penghenti tersebut terlebih dahulu.
                  </AlertDescription>
                </Alert>
              )}

              {/* Approval steps progress */}
              {activeTaskRun.kind === 'approval' && activeTaskRun.approvalState && (
                <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tahap persetujuan ({APPROVAL_MODE_LABELS[activeTaskRun.approvalState.mode]})
                  </div>
                  <div className="space-y-1.5">
                    {activeTaskRun.approvalState.steps.map((st, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-xs">
                        <div>
                          <span className="font-medium">{idx + 1}. {st.label}</span>
                          <span className="ml-2 text-muted-foreground">
                            ({st.approvers.map(principalLabel).join(', ')})
                          </span>
                        </div>
                        <Badge
                          variant={
                            st.status === 'approved'
                              ? 'default'
                              : st.status === 'rejected'
                                ? 'destructive'
                                : 'outline'
                          }
                        >
                          {st.status === 'approved' ? 'Disetujui' : st.status === 'rejected' ? 'Ditolak' : 'Menunggu'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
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
                    if (widget.type === 'snippet') {
                      return (
                        <div key={widget.key} className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm">
                          {widget.label && <div className="mb-1 text-xs font-semibold text-primary">{widget.label}</div>}
                          <p className="whitespace-pre-line leading-relaxed">
                            {interpolateSnippet(widget.template, draftValues)}
                          </p>
                        </div>
                      )
                    }
                    if (widget.type === 'send_email') {
                      return (
                        <EmailWidget
                          key={widget.key}
                          widget={widget}
                          state={run.emails[widget.key]}
                          enabled={run.emailEnabled}
                          taskDone={activeTaskRun.status === 'completed'}
                          fill={(template) => interpolateSnippet(template, run.values)}
                          send={async () => {
                            qc.setQueryData([runUrl], await request<RunDetail>(`/api/alurkerja/runs/${run.id}/tasks/${encodeURIComponent(activeTaskRun.taskKey)}/emails/${encodeURIComponent(widget.key)}`, 'POST'))
                          }}
                        />
                      )
                    }
                    if (widget.type === 'page') {
                      const linked = run.linkedPages[String(widget.pageId)]
                      if (!linked) return null
                      const expanded = Boolean(expandedPages[widget.key])
                      return (
                        <div key={widget.key} className="space-y-2 rounded-lg border bg-background p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-medium">
                              <FileText className="size-4 text-primary" />
                              <span>{linked.title}</span>
                              <Badge variant="outline">v{linked.versionNo}</Badge>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setExpandedPages((p) => ({ ...p, [widget.key]: !p[widget.key] }))}
                              >
                                {expanded ? 'Tutup pratinjau' : 'Baca di sini'}
                              </Button>
                              <a
                                href={`/app/pages/${linked.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                Buka SOP
                                <ExternalLink className="size-3" />
                              </a>
                            </div>
                          </div>
                          {expanded && (
                            <div className="border-t pt-2">
                              <RichView doc={linked.content} />
                            </div>
                          )}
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
                    if (widget.type === 'file') {
                      return (
                        <div key={widget.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-4 py-3 text-sm">
                          <div className="flex min-w-0 items-center gap-2">
                            <Paperclip className="size-4 shrink-0 text-primary" />
                            <div className="min-w-0">
                              <div className="truncate font-medium">{widget.label || widget.filename || 'File tanpa nama'}</div>
                              <div className="text-xs text-muted-foreground">
                                {widget.filename || 'File tanpa nama'}
                                {widget.sizeBytes ? ` · ${Math.max(1, Math.round(widget.sizeBytes / 1024))} KB` : ''}
                              </div>
                            </div>
                          </div>
                          <Button asChild size="sm" variant="outline">
                            <a href={`/api/alurkerja/files/${widget.fileId}`} target="_blank" rel="noopener noreferrer">
                              <Download className="size-3.5" />
                              Unduh
                            </a>
                          </Button>
                        </div>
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
                              title={widget.label || 'Sematan'}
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
                    return null
                  }

                  // Form field — check live Conditional Logic AST
                  if (liveLogic.hiddenFields.has(widget.key)) {
                    return null
                  }

                  const val = draftValues[widget.key]
                  if (widget.type === 'hidden') {
                    return (
                      <div key={widget.key} className="rounded-lg border border-dashed bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                        Isian tersembunyi <strong>{widget.label}</strong>: <code>{String(val ?? widget.defaultValue ?? '–')}</code>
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
                          {(widget.dataSetLookup ? (run.lookupOptions?.[widget.key] ?? []) : (widget.options ?? [])).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      )}

                      {widget.type === 'file_upload' && (() => {
                        const fileVal = val && typeof val === 'object' && !Array.isArray(val) && 'fileId' in val
                          ? (val as FileFieldValue)
                          : null
                        return (
                          <div className="space-y-2 rounded-lg border bg-background p-3">
                            {fileVal ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                <div className="flex min-w-0 items-center gap-2">
                                  <Paperclip className="size-4 shrink-0 text-primary" />
                                  <span className="truncate font-medium">{fileVal.filename}</span>
                                  <span className="text-xs text-muted-foreground">
                                    ({Math.max(1, Math.round(fileVal.sizeBytes / 1024))} KB)
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                                    <a href={`/api/alurkerja/files/${fileVal.fileId}`} target="_blank" rel="noopener noreferrer">
                                      <Download className="size-3.5" />
                                      Unduh
                                    </a>
                                  </Button>
                                  {!filesLocked(run.status, activeTaskRun.status) && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 text-xs text-destructive"
                                      onClick={() => setRemovingFile({ widgetKey: widget.key, file: fileVal })}
                                    >
                                      <Trash2 className="size-3.5" />
                                      Hapus
                                    </Button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed py-4 text-xs text-muted-foreground hover:bg-muted/40">
                                <Upload className="size-4" />
                                <span>{uploadingFieldKey === widget.key ? 'Mengunggah file…' : 'Pilih file untuk diunggah'}</span>
                                <input
                                  id={fieldId}
                                  type="file"
                                  className="hidden"
                                  disabled={uploadingFieldKey !== null}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0]
                                    e.target.value = ''
                                    if (f) void uploadRunFieldFile(widget.key, f)
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        )
                      })()}

                      {widget.type === 'multi_choice' && (
                        <div className="space-y-1.5 rounded-lg border p-3">
                          {(widget.options ?? []).map((opt) => {
                            const current = Array.isArray(val) ? (val as string[]) : []
                            const selected = current.includes(opt)
                            return (
                              <label key={opt} className="flex cursor-pointer items-center gap-2 text-sm">
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={() => {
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

                      {widget.type === 'table' && (
                        <TableFieldInput
                          columns={widget.columns ?? []}
                          value={Array.isArray(val) ? (val as TableRowValue[]) : []}
                          onChange={(rows) => setFieldValue(widget.key, rows)}
                        />
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Action bar */}
              <div className="space-y-3 border-t pt-4">
                {activeTaskRun.kind === 'approval' ? (
                  <div className="space-y-3">
                    {activeTaskRun.status === 'pending' && (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={approvalNote}
                          onChange={(e) => setApprovalNote(e.target.value)}
                          placeholder="Catatan persetujuan (wajib diisi bila menolak)..."
                          className="flex-1"
                        />
                        <div className="flex gap-2">
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={actingTask}
                            onClick={() => void handleApproval('rejected')}
                          >
                            <X className="size-4" />
                            Tolak
                          </Button>
                          <Button
                            size="sm"
                            disabled={actingTask}
                            onClick={() => void handleApproval('approved')}
                          >
                            <Check className="size-4" />
                            Setujui
                          </Button>
                        </div>
                      </div>
                    )}
                    {activeTaskRun.status === 'rejected' && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-destructive">Persetujuan ini berstatus ditolak.</span>
                        <Button variant="outline" size="sm" disabled={actingTask} onClick={() => void handleResetApproval()}>
                          <RotateCcw className="size-4" />
                          Ajukan ulang persetujuan
                        </Button>
                      </div>
                    )}
                    {taskApprovals.length > 0 && (
                      <div className="space-y-1.5 rounded-lg bg-muted/40 p-3 text-xs">
                        <div className="font-semibold">Riwayat persetujuan</div>
                        {taskApprovals.map((rec) => (
                          <div key={rec.id} className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                            <Badge variant={rec.decision === 'approved' ? 'default' : 'destructive'} className="text-[10px]">
                              {rec.decision === 'approved' ? 'Disetujui' : 'Ditolak'}
                            </Badge>
                            <strong className="text-foreground">{rec.actorName}</strong>
                            <span>(Tahap {rec.stepOrder})</span>
                            <span>· {formatDateTime(rec.createdAt, run.timezone)}</span>
                            {rec.note && <span className="text-foreground">— &quot;{rec.note}&quot;</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!valuesDirty || savingValues}
                      onClick={() => void saveValues(false)}
                    >
                      <Save className="size-4" />
                      {savingValues ? 'Menyimpan...' : 'Simpan isian'}
                    </Button>

                    {activeTaskRun.status === 'completed' ? (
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
                )}
              </div>

              <CommentsPanel entityType="task_run" entityId={activeTaskRun.id} title="Komentar Tugas" compact />
            </>
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Tidak ada tugas yang tampil pada eksekusi ini.</p>
          )}
        </section>
      </div>

      <CommentsPanel entityType="run" entityId={run.id} title="Diskusi Eksekusi" />

      <FormSheet
        open={assigneeSheetOpen}
        onOpenChange={setAssigneeSheetOpen}
        title={`Penanggung jawab: ${activeTaskRun?.title ?? ''}`}
        description="Pilih pengguna atau grup yang bertanggung jawab menyelesaikan tugas ini."
        dirty={
          activeTaskRun !== null
          && JSON.stringify([...selectedAssignees].map((a) => `${a.type}:${a.id}`).sort())
            !== JSON.stringify([...activeTaskRun.assignees].map((a) => `${a.type}:${a.id}`).sort())
        }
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

      {removingFile && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setRemovingFile(null)}
          destructive
          title="Hapus file ini?"
          description={<span className="wrap-anywhere">File &quot;{removingFile.file.filename}&quot; akan hilang dari isian ini. Bila tidak dipakai di tempat lain, file itu dihapus untuk selamanya dan tidak bisa dikembalikan.</span>}
          confirmLabel="Hapus file"
          onConfirm={() => removeRunFieldFile(removingFile)}
        />
      )}
    </div>
  )
}

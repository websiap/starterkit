/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  Hand,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  CONTENT_WIDGET_TYPES,
  FORM_FIELD_TYPES,
  type ContentWidgetType,
  type DirectoryPayload,
  type FormFieldType,
  type LibraryPayload,
  type PrincipalRef,
  type RoleSlot,
  type RunDetail,
  type WorkflowDetail,
  type WorkflowSchemaV1,
  type WorkflowTaskV1,
  type WorkflowWidgetV1,
} from '@/features/alurkerja/contract'
import type { DueDateAnchor, DueDateRule, DueDateUnit } from '@/features/alurkerja/dates'
import { richFromText } from '@/features/alurkerja/richtext'
import { RichEditor } from './RichText'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'

const CONTENT_LABELS: Record<ContentWidgetType, string> = {
  text: 'Teks kaya (TipTap)',
  image: 'Gambar (URL)',
  video: 'Video (URL)',
  subtasks: 'Checklist sub-tugas',
  embed: 'Embed (YouTube/Figma/Loom/Docs)',
}

const FIELD_LABELS: Record<FormFieldType, string> = {
  short_text: 'Teks singkat',
  long_text: 'Teks panjang',
  email: 'Email',
  website: 'Website (URL)',
  date: 'Tanggal',
  numbers: 'Angka',
  dropdown: 'Dropdown (Pilihan tunggal)',
  multi_choice: 'Pilihan ganda',
  user: 'Pengguna',
  hidden: 'Field tersembunyi',
}

function makeKey(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`
}

function encodePrincipal(ref: PrincipalRef | null | undefined): string {
  return ref ? `${ref.type}:${ref.id}` : ''
}

function decodePrincipal(raw: string): PrincipalRef | null {
  const m = /^(user|group):(\d+)$/.exec(raw)
  return m ? { type: m[1] as 'user' | 'group', id: Number(m[2]) } : null
}

function DueRuleEditor({
  value,
  onChange,
  priorTasks,
  dateFields,
  allowTaskAnchor,
}: {
  value: DueDateRule | null | undefined
  onChange: (next: DueDateRule | null) => void
  priorTasks: WorkflowTaskV1[]
  dateFields: Array<{ key: string; label: string }>
  allowTaskAnchor: boolean
}) {
  const enabled = Boolean(value)
  return (
    <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
        <Checkbox
          checked={enabled}
          onCheckedChange={(checked) => {
            if (checked) {
              onChange({ anchor: 'run_start', offsetValue: 1, offsetUnit: 'business_days' })
            } else {
              onChange(null)
            }
          }}
        />
        Aktifkan tenggat dinamis (Dynamic Due Date)
      </label>
      {value && (
        <div className="grid gap-2 sm:grid-cols-3">
          <select
            aria-label="Patokan tenggat"
            className="h-9 rounded-md border border-input bg-background px-2 text-xs"
            value={value.anchor}
            onChange={(e) => {
              const anchor = e.target.value as DueDateAnchor
              const anchorKey =
                anchor === 'task_completed'
                  ? priorTasks[0]?.key
                  : anchor === 'date_field'
                    ? dateFields[0]?.key
                    : undefined
              onChange({ ...value, anchor, ...(anchorKey ? { anchorKey } : { anchorKey: undefined }) })
            }}
          >
            <option value="run_start">Setelah eksekusi dimulai</option>
            {allowTaskAnchor && priorTasks.length > 0 && <option value="task_completed">Setelah tugas selesai</option>}
            {dateFields.length > 0 && <option value="date_field">Dari field tanggal</option>}
          </select>

          {value.anchor === 'task_completed' && (
            <select
              aria-label="Tugas patokan"
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={value.anchorKey ?? ''}
              onChange={(e) => onChange({ ...value, anchorKey: e.target.value })}
            >
              {priorTasks.map((t) => (
                <option key={t.key} value={t.key}>{t.title}</option>
              ))}
            </select>
          )}

          {value.anchor === 'date_field' && (
            <select
              aria-label="Field tanggal patokan"
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={value.anchorKey ?? ''}
              onChange={(e) => onChange({ ...value, anchorKey: e.target.value })}
            >
              {dateFields.map((f) => (
                <option key={f.key} value={f.key}>{f.label} ({f.key})</option>
              ))}
            </select>
          )}

          <div className="flex gap-1.5">
            <Input
              type="number"
              min={-365}
              max={365}
              aria-label="Jumlah selisih"
              className="h-9 w-20 text-xs"
              value={value.offsetValue}
              onChange={(e) => onChange({ ...value, offsetValue: Number(e.target.value) || 0 })}
            />
            <select
              aria-label="Satuan tenggat"
              className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-xs"
              value={value.offsetUnit}
              onChange={(e) => onChange({ ...value, offsetUnit: e.target.value as DueDateUnit })}
            >
              <option value="business_days">Hari kerja</option>
              <option value="days">Hari kalender</option>
              <option value="hours">Jam</option>
            </select>
          </div>
        </div>
      )}
    </div>
  )
}

export default function WorkflowBuilder() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const wfUrl = `/api/alurkerja/workflows/${id}`
  const { data: wf, isLoading, error } = useQuery<WorkflowDetail>({ queryKey: [wfUrl], enabled: Boolean(id) })
  const { data: directory } = useQuery<DirectoryPayload>({ queryKey: ['/api/alurkerja/directory'] })
  const { data: lib } = useQuery<LibraryPayload>({
    queryKey: [`/api/alurkerja/library?scope=${wf?.scope ?? 'org'}`],
    enabled: Boolean(wf),
  })

  const [title, setTitle] = useState('')
  const [emoji, setEmoji] = useState('')
  const [description, setDescription] = useState('')
  const [folderId, setFolderId] = useState<number | null>(null)
  const [schema, setSchema] = useState<WorkflowSchemaV1 | null>(null)
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [lastSavedText, setLastSavedText] = useState<string>('')
  const hydratedId = useRef<number | null>(null)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const bypassUnsaved = useUnsaved(dirty, saving || publishing)

  useEffect(() => {
    if (!wf || hydratedId.current === wf.id) return
    hydratedId.current = wf.id
    setTitle(wf.title)
    setEmoji(wf.emoji)
    setDescription(wf.description)
    setFolderId(wf.folderId)
    setSchema(wf.draft)
    setSelectedTaskKey(wf.draft.tasks[0]?.key ?? null)
    setDirty(false)
  }, [wf])

  // Debounced auto-save draft after 2.5s of inactivity
  useEffect(() => {
    if (!dirty || !wf || !schema || saving || publishing) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(() => {
      void persistDraft(true)
    }, 2500)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [dirty, title, emoji, description, folderId, schema])

  const dateFields = useMemo(() => {
    const out: Array<{ key: string; label: string }> = []
    for (const t of schema?.tasks ?? []) {
      for (const w of t.widgets) {
        if (w.kind === 'field' && w.type === 'date') {
          out.push({ key: w.key, label: w.label })
        }
      }
    }
    return out
  }, [schema])

  const selectedIndex = (schema?.tasks ?? []).findIndex((t) => t.key === selectedTaskKey)
  const selectedTask = selectedIndex >= 0 ? schema!.tasks[selectedIndex]! : null

  function mutateSchema(updater: (prev: WorkflowSchemaV1) => WorkflowSchemaV1) {
    setSchema((prev) => (prev ? updater(prev) : prev))
    setDirty(true)
  }

  function updateTask(taskKey: string, updater: (t: WorkflowTaskV1) => WorkflowTaskV1) {
    mutateSchema((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.key === taskKey ? updater(t) : t)),
    }))
  }

  function addTask() {
    const key = makeKey('t')
    const newTask: WorkflowTaskV1 = {
      key,
      title: `Tugas ${(schema?.tasks.length ?? 0) + 1}`,
      kind: 'task',
      isStop: false,
      widgets: [],
    }
    mutateSchema((prev) => ({ ...prev, tasks: [...prev.tasks, newTask] }))
    setSelectedTaskKey(key)
  }

  function moveTask(index: number, delta: -1 | 1) {
    const target = index + delta
    if (!schema || target < 0 || target >= schema.tasks.length) return
    mutateSchema((prev) => {
      const next = [...prev.tasks]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved!)
      return { ...prev, tasks: next }
    })
  }

  function removeTask(taskKey: string) {
    if (!schema) return
    const nextTasks = schema.tasks.filter((t) => t.key !== taskKey)
    mutateSchema((prev) => ({ ...prev, tasks: nextTasks }))
    if (selectedTaskKey === taskKey) setSelectedTaskKey(nextTasks[0]?.key ?? null)
  }

  function addContentWidget(type: ContentWidgetType) {
    if (!selectedTask) return
    const key = makeKey('w')
    let widget: WorkflowWidgetV1
    switch (type) {
      case 'text':
        widget = { kind: 'content', type: 'text', key, label: 'Instruksi', doc: richFromText('') }
        break
      case 'image':
        widget = { kind: 'content', type: 'image', key, label: 'Gambar', url: 'https://placehold.co/600x320', alt: '' }
        break
      case 'video':
        widget = { kind: 'content', type: 'video', key, label: 'Video', url: 'https://example.com/video.mp4' }
        break
      case 'subtasks':
        widget = { kind: 'content', type: 'subtasks', key, label: 'Daftar sub-tugas', items: [{ key: makeKey('s'), label: 'Sub-tugas pertama' }] }
        break
      case 'embed':
        widget = { kind: 'content', type: 'embed', key, label: 'Embed', url: 'https://www.youtube.com/embed/dQw4w9WgXcQ' }
        break
    }
    updateTask(selectedTask.key, (t) => ({ ...t, widgets: [...t.widgets, widget] }))
  }

  function addFieldWidget(type: FormFieldType) {
    if (!selectedTask) return
    const key = makeKey('f')
    const widget: WorkflowWidgetV1 = {
      kind: 'field',
      type,
      key,
      label: FIELD_LABELS[type],
      required: false,
      ...(type === 'dropdown' || type === 'multi_choice' ? { options: ['Opsi 1', 'Opsi 2'] } : {}),
    }
    updateTask(selectedTask.key, (t) => ({ ...t, widgets: [...t.widgets, widget] }))
  }

  function updateWidget(taskKey: string, idx: number, next: WorkflowWidgetV1) {
    updateTask(taskKey, (t) => ({
      ...t,
      widgets: t.widgets.map((w, i) => (i === idx ? next : w)),
    }))
  }

  function moveWidget(taskKey: string, idx: number, delta: -1 | 1) {
    updateTask(taskKey, (t) => {
      const target = idx + delta
      if (target < 0 || target >= t.widgets.length) return t
      const next = [...t.widgets]
      const [moved] = next.splice(idx, 1)
      next.splice(target, 0, moved!)
      return { ...t, widgets: next }
    })
  }

  function removeWidget(taskKey: string, idx: number) {
    updateTask(taskKey, (t) => ({
      ...t,
      widgets: t.widgets.filter((_, i) => i !== idx),
    }))
  }

  function addRoleSlot() {
    const slot: RoleSlot = { key: makeKey('role'), label: 'Peran baru', defaultAssignee: null }
    mutateSchema((prev) => ({ ...prev, roleSlots: [...prev.roleSlots, slot] }))
  }

  async function persistDraft(silent = false): Promise<boolean> {
    if (!wf || !schema) return false
    setSaving(true)
    try {
      const saved = await request<WorkflowDetail>(wfUrl, 'PUT', {
        title: title.trim() || wf.title,
        emoji: emoji.trim(),
        description: description.trim(),
        scope: wf.scope,
        folderId,
        draft: schema,
      })
      setDirty(false)
      setLastSavedText(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }))
      qc.setQueryData([wfUrl], saved)
      if (!silent) toast.success('Draft tersimpan.')
      return true
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : 'Gagal menyimpan draft.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function handlePublish() {
    if (!wf) return
    setPublishing(true)
    try {
      if (dirty) {
        const ok = await persistDraft(false)
        if (!ok) return
      }
      const published = await request<WorkflowDetail>(`/api/alurkerja/workflows/${wf.id}/publish`, 'POST')
      qc.setQueryData([wfUrl], published)
      setDirty(false)
      toast.success(`Alur kerja diterbitkan sebagai versi v${published.publishedVersionNo}.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menerbitkan alur kerja.')
    } finally {
      setPublishing(false)
    }
  }

  async function handleQuickRun() {
    if (!wf) return
    try {
      const started = await request<RunDetail>('/api/alurkerja/runs', 'POST', {
        workflowId: wf.id,
        title: `${title || wf.title}`,
        roleMap: {},
      })
      bypassUnsaved.current = true
      navigate(`/app/runs/${started.id}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memulai eksekusi.')
    }
  }

  if (isLoading || !schema) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (error || !wf) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertDescription>{error instanceof Error ? error.message : 'Alur kerja tidak ditemukan.'}</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/app/library', label: 'Kembali ke Pustaka' }}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{emoji ? `${emoji} ` : ''}{title || wf.title}</span>
            {wf.publishedVersionNo ? (
              <Badge variant="default">Terbit v{wf.publishedVersionNo}</Badge>
            ) : (
              <Badge variant="secondary">Draft</Badge>
            )}
            {dirty ? (
              <Badge variant="outline">Belum disimpan</Badge>
            ) : lastSavedText ? (
              <span className="text-xs font-normal text-muted-foreground">Tersimpan {lastSavedText}</span>
            ) : null}
          </span>
        }
        description="Susun tugas, Stop Task, widget konten, form field, peran, dan tenggat dinamis lalu terbitkan versi baru."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={saving || !dirty} onClick={() => void persistDraft(false)}>
              <Save className="size-4" />
              {saving ? 'Menyimpan...' : 'Simpan draft'}
            </Button>
            <Button size="sm" disabled={publishing || saving} onClick={() => void handlePublish()}>
              <UploadCloud className="size-4" />
              {publishing ? 'Menerbitkan...' : 'Terbitkan'}
            </Button>
            {wf.publishedVersionId && (
              <Button variant="secondary" size="sm" onClick={() => void handleQuickRun()}>
                <Play className="size-4" />
                Jalankan
              </Button>
            )}
          </div>
        }
      />

      <Tabs defaultValue="tasks" className="space-y-4">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="tasks">Tugas &amp; Widget ({schema.tasks.length})</TabsTrigger>
          <TabsTrigger value="settings">
            <SlidersHorizontal className="mr-1.5 size-3.5" />
            Pengaturan &amp; Peran ({schema.roleSlots.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="tasks">
          <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
            {/* Left sidebar: task list */}
            <div className="min-w-0 space-y-2 rounded-xl border bg-card p-3">
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Daftar Tugas ({schema.tasks.length})
                </span>
                <Button variant="ghost" size="sm" className="h-7 px-2" onClick={addTask}>
                  <Plus className="size-3.5" />
                  Tugas
                </Button>
              </div>
              {schema.tasks.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  Belum ada tugas. Klik &quot;+ Tugas&quot; untuk memulai.
                </p>
              ) : (
                schema.tasks.map((task, idx) => (
                  <div
                    key={task.key}
                    className={`flex items-start gap-1.5 rounded-lg border p-2 text-sm transition-colors ${
                      task.key === selectedTaskKey
                        ? 'border-primary bg-primary/5 font-medium'
                        : 'border-transparent hover:bg-muted/60'
                    }`}
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setSelectedTaskKey(task.key)}
                    >
                      <div className="truncate">{idx + 1}. {task.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {task.isStop && (
                          <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[10px]">
                            <Hand className="size-2.5" />
                            Stop
                          </Badge>
                        )}
                        <span className="text-[11px] text-muted-foreground">{task.widgets.length} blok</span>
                      </div>
                    </button>
                    <div className="flex shrink-0 flex-col gap-0.5">
                      <Button variant="ghost" size="icon" className="size-6" aria-label="Pindah ke atas" disabled={idx === 0} onClick={() => moveTask(idx, -1)}>
                        <ArrowUp className="size-3" />
                      </Button>
                      <Button variant="ghost" size="icon" className="size-6" aria-label="Pindah ke bawah" disabled={idx === schema.tasks.length - 1} onClick={() => moveTask(idx, 1)}>
                        <ArrowDown className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

                    {/* Right panel: selected task editor */}
            <div className="min-w-0 space-y-5 overflow-x-hidden rounded-xl border bg-card p-4 sm:p-5">
              {selectedTask ? (
                <>
                  <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Label htmlFor="ak-task-title">Judul tugas</Label>
                      <Input
                        id="ak-task-title"
                        value={selectedTask.title}
                        maxLength={200}
                        onChange={(e) => updateTask(selectedTask.key, (t) => ({ ...t, title: e.target.value }))}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedTask.isStop ? 'secondary' : 'outline'}
                        onClick={() => updateTask(selectedTask.key, (t) => ({ ...t, isStop: !t.isStop }))}
                      >
                        <Hand className="size-3.5" />
                        {selectedTask.isStop ? 'Stop Task aktif' : 'Jadikan Stop Task'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label="Hapus tugas"
                        onClick={() => removeTask(selectedTask.key)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {/* Role slot & Due rule */}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ak-task-slot" className="text-xs">Slot Peran (Role Assignment)</Label>
                      <select
                        id="ak-task-slot"
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={selectedTask.roleSlotKey ?? ''}
                        onChange={(e) => updateTask(selectedTask.key, (t) => ({ ...t, roleSlotKey: e.target.value || null }))}
                      >
                        <option value="">(Tanpa slot peran — pakai default/pemulai)</option>
                        {schema.roleSlots.map((slot) => (
                          <option key={slot.key} value={slot.key}>{slot.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ak-task-assignee" className="text-xs">Penanggung jawab default (bila tanpa slot)</Label>
                      <select
                        id="ak-task-assignee"
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={encodePrincipal(selectedTask.defaultAssignees?.[0])}
                        onChange={(e) => {
                          const ref = decodePrincipal(e.target.value)
                          updateTask(selectedTask.key, (t) => ({ ...t, defaultAssignees: ref ? [ref] : [] }))
                        }}
                      >
                        <option value="">(Otomatis: pemulai eksekusi)</option>
                        {(directory?.groups ?? []).length > 0 && (
                          <optgroup label="Grup">
                            {directory!.groups.map((g) => (
                              <option key={`g-${g.id}`} value={`group:${g.id}`}>Grup: {g.name}</option>
                            ))}
                          </optgroup>
                        )}
                        {(directory?.users ?? []).length > 0 && (
                          <optgroup label="Pengguna">
                            {directory!.users.map((u) => (
                              <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.displayName}</option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </div>

                  <DueRuleEditor
                    value={selectedTask.dueRule}
                    onChange={(next) => updateTask(selectedTask.key, (t) => ({ ...t, dueRule: next }))}
                    priorTasks={schema.tasks.slice(0, selectedIndex)}
                    dateFields={dateFields}
                    allowTaskAnchor
                  />

                  {/* Widgets list */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Widget Konten &amp; Form Field</h3>
                      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                        <select
                          aria-label="Tambah widget konten"
                          className="h-8 w-full max-w-full rounded-md border border-input bg-background px-2 text-xs sm:w-auto"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) addContentWidget(e.target.value as ContentWidgetType)
                          }}
                        >
                          <option value="">+ Widget konten...</option>
                          {CONTENT_WIDGET_TYPES.map((type) => (
                            <option key={type} value={type}>{CONTENT_LABELS[type]}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Tambah form field"
                          className="h-8 w-full max-w-full rounded-md border border-input bg-background px-2 text-xs sm:w-auto"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) addFieldWidget(e.target.value as FormFieldType)
                          }}
                        >
                          <option value="">+ Form field...</option>
                          {FORM_FIELD_TYPES.map((type) => (
                            <option key={type} value={type}>{FIELD_LABELS[type]}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {selectedTask.widgets.length === 0 ? (
                      <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                        Tambahkan widget konten (instruksi, gambar, video, sub-tugas, embed) atau form field di atas.
                      </div>
                    ) : (
                      selectedTask.widgets.map((widget, wIdx) => (
                        <div key={widget.key} className="space-y-3 rounded-lg border bg-background p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={widget.kind === 'field' ? 'default' : 'outline'}>
                                {widget.kind === 'field' ? FIELD_LABELS[widget.type] : CONTENT_LABELS[widget.type]}
                              </Badge>
                              <code className="text-xs text-muted-foreground">{widget.key}</code>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="icon" className="size-7" disabled={wIdx === 0} onClick={() => moveWidget(selectedTask.key, wIdx, -1)}>
                                <ArrowUp className="size-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="size-7" disabled={wIdx === selectedTask.widgets.length - 1} onClick={() => moveWidget(selectedTask.key, wIdx, 1)}>
                                <ArrowDown className="size-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="size-7" onClick={() => removeWidget(selectedTask.key, wIdx)}>
                                <Trash2 className="size-3.5 text-destructive" />
                              </Button>
                            </div>
                          </div>

                          {widget.kind === 'content' && widget.type === 'text' && (
                            <div className="space-y-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Judul blok teks (opsional)"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              <RichEditor
                                key={`${selectedTask.key}-${widget.key}`}
                                value={widget.doc}
                                onChange={(doc) => updateWidget(selectedTask.key, wIdx, { ...widget, doc })}
                              />
                            </div>
                          )}

                          {widget.kind === 'content' && (widget.type === 'image' || widget.type === 'video' || widget.type === 'embed') && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Label (opsional)"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              <Input
                                value={widget.url}
                                placeholder="https://..."
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, url: e.target.value })}
                              />
                            </div>
                          )}

                          {widget.kind === 'content' && widget.type === 'subtasks' && (
                            <div className="space-y-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Judul checklist sub-tugas"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              {widget.items.map((item, sIdx) => (
                                <div key={item.key} className="flex gap-2">
                                  <Input
                                    value={item.label}
                                    onChange={(e) => {
                                      const items = widget.items.map((it, i) => (i === sIdx ? { ...it, label: e.target.value } : it))
                                      updateWidget(selectedTask.key, wIdx, { ...widget, items })
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={widget.items.length <= 1}
                                    onClick={() => {
                                      const items = widget.items.filter((_, i) => i !== sIdx)
                                      updateWidget(selectedTask.key, wIdx, { ...widget, items })
                                    }}
                                  >
                                    <Trash2 className="size-3.5 text-destructive" />
                                  </Button>
                                </div>
                              ))}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  updateWidget(selectedTask.key, wIdx, {
                                    ...widget,
                                    items: [...widget.items, { key: makeKey('s'), label: `Item ${widget.items.length + 1}` }],
                                  })
                                }
                              >
                                <Plus className="size-3.5" />
                                Tambah item
                              </Button>
                            </div>
                          )}

                          {widget.kind === 'field' && (
                            <div className="space-y-2.5">
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label className="text-xs">Label field</Label>
                                  <Input
                                    value={widget.label}
                                    onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-xs">Kunci field (unik, huruf kecil &amp; `_`)</Label>
                                  <Input
                                    value={widget.key}
                                    onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, key: e.target.value })}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-4">
                                <label className="flex cursor-pointer items-center gap-2 text-xs">
                                  <Checkbox
                                    checked={Boolean(widget.required)}
                                    onCheckedChange={(checked) => updateWidget(selectedTask.key, wIdx, { ...widget, required: Boolean(checked) })}
                                  />
                                  Wajib diisi sebelum tugas selesai
                                </label>
                                {widget.type === 'hidden' && (
                                  <Input
                                    className="h-8 max-w-xs text-xs"
                                    value={widget.defaultValue ?? ''}
                                    placeholder="Nilai default field tersembunyi"
                                    onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, defaultValue: e.target.value })}
                                  />
                                )}
                              </div>
                              {(widget.type === 'dropdown' || widget.type === 'multi_choice') && (
                                <div className="space-y-1">
                                  <Label className="text-xs">Daftar opsi (satu per baris)</Label>
                                  <Textarea
                                    rows={3}
                                    value={(widget.options ?? []).join('\n')}
                                    onChange={(e) =>
                                      updateWidget(selectedTask.key, wIdx, {
                                        ...widget,
                                        options: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                                      })
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Pilih atau tambahkan tugas di panel kiri.
                </p>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Informasi Alur Kerja</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-[80px_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="ak-set-emoji">Ikon</Label>
                  <Input id="ak-set-emoji" value={emoji} maxLength={8} onChange={(e) => { setEmoji(e.target.value); setDirty(true) }} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ak-set-title">Judul</Label>
                  <Input id="ak-set-title" value={title} maxLength={160} onChange={(e) => { setTitle(e.target.value); setDirty(true) }} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ak-set-desc">Deskripsi</Label>
                <Textarea id="ak-set-desc" value={description} maxLength={1000} onChange={(e) => { setDescription(e.target.value); setDirty(true) }} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ak-set-folder">Folder</Label>
                <select
                  id="ak-set-folder"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={folderId ?? ''}
                  onChange={(e) => { setFolderId(e.target.value ? Number(e.target.value) : null); setDirty(true) }}
                >
                  <option value="">(Root)</option>
                  {(lib?.folders ?? []).map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Tenggat keseluruhan eksekusi (opsional)</Label>
                <DueRuleEditor
                  value={schema.runDueRule}
                  onChange={(next) => mutateSchema((prev) => ({ ...prev, runDueRule: next }))}
                  priorTasks={[]}
                  dateFields={dateFields}
                  allowTaskAnchor={false}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Slot Peran (Role Assignment)</CardTitle>
              <Button type="button" size="sm" variant="outline" onClick={addRoleSlot}>
                <Plus className="size-4" />
                Tambah peran
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {schema.roleSlots.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tambahkan slot peran (mis. HR &amp; GA, IT Support, Manajer) agar penugasan tugas dapat dipetakan sekaligus saat memulai eksekusi.
                </p>
              ) : (
                schema.roleSlots.map((slot, idx) => (
                  <div key={slot.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto]">
                    <Input
                      value={slot.label}
                      placeholder="Nama peran"
                      onChange={(e) =>
                        mutateSchema((prev) => ({
                          ...prev,
                          roleSlots: prev.roleSlots.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s)),
                        }))
                      }
                    />
                    <select
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={encodePrincipal(slot.defaultAssignee)}
                      onChange={(e) => {
                        const ref = decodePrincipal(e.target.value)
                        mutateSchema((prev) => ({
                          ...prev,
                          roleSlots: prev.roleSlots.map((s, i) => (i === idx ? { ...s, defaultAssignee: ref } : s)),
                        }))
                      }}
                    >
                      <option value="">(Default: pilih saat mulai)</option>
                      {(directory?.groups ?? []).map((g) => (
                        <option key={`g-${g.id}`} value={`group:${g.id}`}>Grup: {g.name}</option>
                      ))}
                      {(directory?.users ?? []).map((u) => (
                        <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.displayName}</option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        mutateSchema((prev) => ({
                          ...prev,
                          roleSlots: prev.roleSlots.filter((_, i) => i !== idx),
                          tasks: prev.tasks.map((t) => (t.roleSlotKey === slot.key ? { ...t, roleSlotKey: null } : t)),
                        }))
                      }
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

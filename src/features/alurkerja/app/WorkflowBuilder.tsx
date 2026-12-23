/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Download,
  GitBranch,
  GitCompare,
  Hand,
  Lock,
  Paperclip,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  Upload,
  UploadCloud,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  CONTENT_WIDGET_TYPES,
  FORM_FIELD_TYPES,
  type ApprovalMode,
  type ContentWidgetType,
  type DataSetSummary,
  type DirectoryPayload,
  type FileMeta,
  type FormFieldType,
  type LibraryPayload,
  type PagesListPayload,
  type PrincipalRef,
  type RoleSlot,
  type RunDetail,
  type TableColumnDef,
  type TaskPermissionMode,
  type WorkflowDetail,
  type WorkflowSchemaV1,
  type WorkflowTaskV1,
  type WorkflowWidgetV1,
} from '@/features/alurkerja/contract'
import type { DueDateAnchor, DueDateRule, DueDateUnit } from '@/features/alurkerja/dates'
import { diffWorkflowSchemas } from '@/features/alurkerja/diff'
import { LOGIC_OPS, type LogicOp, type LogicRuleV1 } from '@/features/alurkerja/logic'
import { richFromText } from '@/features/alurkerja/richtext'
import { RichEditor } from './RichText'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'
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
  file: 'File lampiran (R2)',
  video: 'Video (URL)',
  subtasks: 'Checklist sub-tugas',
  embed: 'Embed (YouTube/Figma/Loom/Docs)',
  snippet: 'Snippet dinamis ({{field}})',
  page: 'Halaman SOP tertaut',
  send_email: 'Kirim email',
}

const FIELD_LABELS: Record<FormFieldType, string> = {
  short_text: 'Teks singkat',
  long_text: 'Teks panjang',
  email: 'Email',
  website: 'Website (URL)',
  file_upload: 'Unggah file (R2)',
  date: 'Tanggal',
  numbers: 'Angka',
  dropdown: 'Dropdown (Pilihan tunggal)',
  multi_choice: 'Pilihan ganda',
  user: 'Pengguna',
  table: 'Tabel (Baris terstruktur)',
  hidden: 'Field tersembunyi',
}

const LOGIC_OP_LABELS: Record<LogicOp, string> = {
  is: 'sama dengan',
  is_not: 'tidak sama dengan',
  contains: 'mengandung',
  not_contains: 'tidak mengandung',
  is_empty: 'kosong',
  is_not_empty: 'tidak kosong',
  gt: 'lebih dari (>)',
  lt: 'kurang dari (<)',
  in: 'salah satu dari (pisah koma)',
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
            className="h-9 max-w-full rounded-md border border-input bg-background px-2 text-xs"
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
              className="h-9 max-w-full rounded-md border border-input bg-background px-2 text-xs"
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
              className="h-9 max-w-full rounded-md border border-input bg-background px-2 text-xs"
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
  const { data: pagesList } = useQuery<PagesListPayload>({ queryKey: ['/api/alurkerja/pages'] })
  const { data: dataSetsData } = useQuery<{ dataSets: DataSetSummary[]; canManage: boolean }>({
    queryKey: ['/api/alurkerja/datasets'],
  })
  const [uploadingFileKey, setUploadingFileKey] = useState<string | null>(null)
  const newFileInputRef = useRef<HTMLInputElement | null>(null)

  const [title, setTitle] = useState('')
  const [emoji, setEmoji] = useState('')
  const [description, setDescription] = useState('')
  const [folderId, setFolderId] = useState<number | null>(null)
  const [schema, setSchema] = useState<WorkflowSchemaV1 | null>(null)
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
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

  const allFields = useMemo(() => {
    const out: Array<{ key: string; label: string; type: FormFieldType }> = []
    for (const t of schema?.tasks ?? []) {
      for (const w of t.widgets) {
        if (w.kind === 'field') out.push({ key: w.key, label: w.label, type: w.type })
      }
    }
    return out
  }, [schema])

  const dateFields = useMemo(() => allFields.filter((f) => f.type === 'date'), [allFields])

  const diff = useMemo(
    () => (schema && wf ? diffWorkflowSchemas(wf.publishedSchema, schema) : null),
    [wf?.publishedSchema, schema],
  )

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

  function toggleApprovalMode(task: WorkflowTaskV1) {
    const fallbackApprover: PrincipalRef | null = directory?.users[0] ? { type: 'user', id: directory.users[0].id } : null
    if (task.kind === 'approval') {
      updateTask(task.key, (t) => ({ ...t, kind: 'task', approval: null }))
    } else {
      updateTask(task.key, (t) => ({
        ...t,
        kind: 'approval',
        approval: t.approval ?? {
          mode: 'single',
          steps: [{ label: 'Penyetuju 1', approvers: fallbackApprover ? [fallbackApprover] : [] }],
        },
      }))
    }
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
      case 'file':
        newFileInputRef.current?.click()
        return
      case 'video':
        widget = { kind: 'content', type: 'video', key, label: 'Video', url: 'https://example.com/video.mp4' }
        break
      case 'subtasks':
        widget = { kind: 'content', type: 'subtasks', key, label: 'Daftar sub-tugas', items: [{ key: makeKey('s'), label: 'Sub-tugas pertama' }] }
        break
      case 'embed':
        widget = { kind: 'content', type: 'embed', key, label: 'Embed', url: 'https://www.youtube.com/embed/dQw4w9WgXcQ' }
        break
      case 'snippet':
        widget = { kind: 'content', type: 'snippet', key, label: 'Ringkasan dinamis', template: allFields[0] ? `Ringkasan: {{${allFields[0].key}}}` : 'Tulis template dengan {{kunci_field}}' }
        break
      case 'send_email':
        widget = {
          kind: 'content', type: 'send_email', key, label: 'Kirim email', trigger: 'manual',
          to: allFields.find((f) => f.type === 'email') ? `{{${allFields.find((f) => f.type === 'email')!.key}}}` : '', subject: '', body: '',
        }
        break
      case 'page': {
        const firstPageId = pagesList?.pages[0]?.id
        if (!firstPageId) {
          toast.error('Buat minimal satu Halaman SOP terlebih dahulu di menu Halaman SOP.')
          return
        }
        widget = { kind: 'content', type: 'page', key, label: 'Panduan SOP terkait', pageId: firstPageId }
        break
      }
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
      ...(type === 'table'
        ? {
            columns: [
              { key: 'item', label: 'Item', type: 'text' },
              { key: 'jumlah', label: 'Jumlah', type: 'number' },
            ] as TableColumnDef[],
          }
        : {}),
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

  async function uploadTemplateFile(file: File, replaceIdx?: number) {
    if (!wf || !selectedTask) return
    const existing = replaceIdx !== undefined ? selectedTask.widgets[replaceIdx] : undefined
    const widgetKey = existing?.key ?? makeKey('w')
    setUploadingFileKey(widgetKey)
    try {
      const form = new FormData()
      form.set('targetType', 'workflow_widget')
      form.set('workflowId', String(wf.id))
      form.set('taskKey', selectedTask.key)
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
      const nextWidget: WorkflowWidgetV1 = {
        kind: 'content',
        type: 'file',
        key: widgetKey,
        label: existing?.kind === 'content' ? existing.label : 'File lampiran',
        fileId: data.id,
        filename: data.filename,
        contentType: data.contentType,
        sizeBytes: data.sizeBytes,
      }
      if (replaceIdx !== undefined) {
        updateWidget(selectedTask.key, replaceIdx, nextWidget)
      } else {
        updateTask(selectedTask.key, (t) => ({ ...t, widgets: [...t.widgets, nextWidget] }))
      }
      toast.success(`File "${data.filename}" berhasil diunggah.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengunggah file.')
    } finally {
      setUploadingFileKey(null)
    }
  }

  function addRoleSlot() {
    const slot: RoleSlot = { key: makeKey('role'), label: 'Peran baru', defaultAssignee: null }
    mutateSchema((prev) => ({ ...prev, roleSlots: [...prev.roleSlots, slot] }))
  }

  function addLogicRule() {
    if (!allFields.length) {
      toast.error('Tambahkan minimal satu form field terlebih dahulu sebelum membuat aturan logika.')
      return
    }
    const targetTask = schema?.tasks[1]?.key ?? schema?.tasks[0]?.key ?? ''
    const rule: LogicRuleV1 = {
      id: makeKey('rule'),
      note: '',
      match: 'all',
      conditions: [{ fieldKey: allFields[0]!.key, op: 'is', value: '' }],
      actions: [
        allFields[1]
          ? { effect: 'hide', targetType: 'field', targetKey: allFields[1].key }
          : { effect: 'hide', targetType: 'task', targetKey: targetTask },
      ],
    }
    mutateSchema((prev) => ({ ...prev, rules: [...prev.rules, rule] }))
  }

  function updateLogicRule(ruleId: string, updater: (r: LogicRuleV1) => LogicRuleV1) {
    mutateSchema((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === ruleId ? updater(r) : r)),
    }))
  }

  function removeLogicRule(ruleId: string) {
    mutateSchema((prev) => ({ ...prev, rules: prev.rules.filter((r) => r.id !== ruleId) }))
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
      setDiffOpen(false)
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
      if (dirty) {
        const saved = await persistDraft(false)
        if (!saved) return
      }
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
      <input
        ref={newFileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void uploadTemplateFile(f)
        }}
      />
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
        description="Susun tugas, Stop Task, logika kondisional AST, persetujuan, widget & form field, lalu bandingkan sebelum terbit."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setDiffOpen(true)}>
              <GitCompare className="size-4" />
              Bandingkan
            </Button>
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
          <TabsTrigger value="tasks">Tugas ({schema.tasks.length})</TabsTrigger>
          <TabsTrigger value="logic">
            <GitBranch className="mr-1.5 size-3.5" />
            Logika ({schema.rules.length})
          </TabsTrigger>
          <TabsTrigger value="settings">
            <SlidersHorizontal className="mr-1.5 size-3.5" />
            Pengaturan ({schema.roleSlots.length})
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
                        {task.kind === 'approval' && (
                          <Badge variant="default" className="gap-0.5 px-1.5 py-0 text-[10px]">
                            <BadgeCheck className="size-2.5" />
                            Approval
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
                        {selectedTask.isStop ? 'Stop aktif' : 'Jadikan Stop'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedTask.kind === 'approval' ? 'default' : 'outline'}
                        onClick={() => toggleApprovalMode(selectedTask)}
                      >
                        <BadgeCheck className="size-3.5" />
                        {selectedTask.kind === 'approval' ? 'Mode Approval' : 'Jadikan Approval'}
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

                  {/* Approval config panel */}
                  {selectedTask.kind === 'approval' && selectedTask.approval && (
                    <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                          Konfigurasi Persetujuan
                        </span>
                        <select
                          aria-label="Mode persetujuan"
                          className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                          value={selectedTask.approval.mode}
                          onChange={(e) =>
                            updateTask(selectedTask.key, (t) => ({
                              ...t,
                              approval: t.approval ? { ...t.approval, mode: e.target.value as ApprovalMode } : null,
                            }))
                          }
                        >
                          <option value="single">Tunggal (Single)</option>
                          <option value="sequential">Berjenjang (Sequential)</option>
                          <option value="parallel">Paralel (Semua tahap wajib setuju)</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        {selectedTask.approval.steps.map((step, sIdx) => (
                          <div key={sIdx} className="grid gap-2 rounded-md border bg-background p-2.5 sm:grid-cols-[1fr_1fr_auto]">
                            <Input
                              className="h-8 text-xs"
                              value={step.label}
                              placeholder="Nama tahap (mis. Manajer HR)"
                              onChange={(e) =>
                                updateTask(selectedTask.key, (t) => ({
                                  ...t,
                                  approval: t.approval
                                    ? {
                                        ...t.approval,
                                        steps: t.approval.steps.map((st, i) => (i === sIdx ? { ...st, label: e.target.value } : st)),
                                      }
                                    : null,
                                }))
                              }
                            />
                            <select
                              aria-label={`Penyetuju tahap ${sIdx + 1}`}
                              className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                              value={encodePrincipal(step.approvers[0])}
                              onChange={(e) => {
                                const ref = decodePrincipal(e.target.value)
                                if (!ref) return
                                updateTask(selectedTask.key, (t) => ({
                                  ...t,
                                  approval: t.approval
                                    ? {
                                        ...t.approval,
                                        steps: t.approval.steps.map((st, i) => (i === sIdx ? { ...st, approvers: [ref] } : st)),
                                      }
                                    : null,
                                }))
                              }}
                            >
                              <option value="">Pilih penyetuju...</option>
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
                              className="size-8"
                              disabled={selectedTask.approval!.steps.length <= 1}
                              onClick={() =>
                                updateTask(selectedTask.key, (t) => ({
                                  ...t,
                                  approval: t.approval
                                    ? { ...t.approval, steps: t.approval.steps.filter((_, i) => i !== sIdx) }
                                    : null,
                                }))
                              }
                            >
                              <Trash2 className="size-3.5 text-destructive" />
                            </Button>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {selectedTask.approval.mode !== 'single' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => {
                              const fallback = directory?.users[0] ? [{ type: 'user' as const, id: directory.users[0].id }] : []
                              updateTask(selectedTask.key, (t) => ({
                                ...t,
                                approval: t.approval
                                  ? {
                                      ...t.approval,
                                      steps: [
                                        ...t.approval.steps,
                                        { label: `Tahap ${t.approval.steps.length + 1}`, approvers: fallback },
                                      ],
                                    }
                                  : null,
                              }))
                            }}
                          >
                            <Plus className="size-3" />
                            Tambah tahap
                          </Button>
                        )}
                        {selectedIndex > 0 && (
                          <select
                            aria-label="Tugas yang dibuka ulang saat ditolak"
                            className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                            value={selectedTask.approval.reopenTaskKey ?? ''}
                            onChange={(e) =>
                              updateTask(selectedTask.key, (t) => ({
                                ...t,
                                approval: t.approval
                                  ? { ...t.approval, reopenTaskKey: e.target.value || null }
                                  : null,
                              }))
                            }
                          >
                            <option value="">Saat ditolak: tidak membuka ulang tugas lain</option>
                            {schema.tasks.slice(0, selectedIndex).map((prev) => (
                              <option key={prev.key} value={prev.key}>Saat ditolak: buka ulang &quot;{prev.title}&quot;</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Role slot, default assignee & permissions */}
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="ak-task-slot" className="text-xs">Slot Peran</Label>
                      <select
                        id="ak-task-slot"
                        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                        value={selectedTask.roleSlotKey ?? ''}
                        onChange={(e) => updateTask(selectedTask.key, (t) => ({ ...t, roleSlotKey: e.target.value || null }))}
                      >
                        <option value="">(Tanpa slot peran)</option>
                        {schema.roleSlots.map((slot) => (
                          <option key={slot.key} value={slot.key}>{slot.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ak-task-assignee" className="text-xs">Penanggung jawab default</Label>
                      <select
                        id="ak-task-assignee"
                        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                        value={encodePrincipal(selectedTask.defaultAssignees?.[0])}
                        onChange={(e) => {
                          const ref = decodePrincipal(e.target.value)
                          updateTask(selectedTask.key, (t) => ({ ...t, defaultAssignees: ref ? [ref] : [] }))
                        }}
                      >
                        <option value="">(Pemulai eksekusi)</option>
                        {(directory?.groups ?? []).map((g) => (
                          <option key={`g-${g.id}`} value={`group:${g.id}`}>Grup: {g.name}</option>
                        ))}
                        {(directory?.users ?? []).map((u) => (
                          <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.displayName}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ak-task-perm" className="inline-flex items-center gap-1 text-xs">
                        <Lock className="size-3" />
                        Izin Tugas
                      </Label>
                      <select
                        id="ak-task-perm"
                        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                        value={selectedTask.permissions?.mode ?? 'all'}
                        onChange={(e) => {
                          const mode = e.target.value as TaskPermissionMode
                          updateTask(selectedTask.key, (t) => ({
                            ...t,
                            permissions:
                              mode === 'all'
                                ? null
                                : mode === 'restricted'
                                  ? { mode, allow: t.permissions?.allow ?? (directory?.users[0] ? [{ type: 'user', id: directory.users[0].id }] : []) }
                                  : { mode },
                          }))
                        }}
                      >
                        <option value="all">Semua peserta eksekusi</option>
                        <option value="assignees_only">Hanya penanggung jawab</option>
                        <option value="restricted">Terbatas (hanya user/grup tertentu)</option>
                      </select>
                    </div>
                  </div>

                  {selectedTask.permissions?.mode === 'restricted' && (
                    <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
                      <Label className="text-xs">Siapa yang boleh melihat &amp; mengerjakan tugas terbatas ini:</Label>
                      <select
                        aria-label="User atau grup diizinkan"
                        className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                        value={encodePrincipal(selectedTask.permissions.allow?.[0])}
                        onChange={(e) => {
                          const ref = decodePrincipal(e.target.value)
                          updateTask(selectedTask.key, (t) => ({
                            ...t,
                            permissions: { mode: 'restricted', allow: ref ? [ref] : [] },
                          }))
                        }}
                      >
                        <option value="">Pilih pengguna atau grup...</option>
                        {(directory?.groups ?? []).map((g) => (
                          <option key={`g-${g.id}`} value={`group:${g.id}`}>Grup: {g.name}</option>
                        ))}
                        {(directory?.users ?? []).map((u) => (
                          <option key={`u-${u.id}`} value={`user:${u.id}`}>{u.displayName}</option>
                        ))}
                      </select>
                    </div>
                  )}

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
                        Tambahkan widget konten (instruksi, gambar, video, sub-tugas, embed, snippet, halaman SOP, email) atau form field di atas.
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

                          {widget.kind === 'content' && widget.type === 'file' && (
                            <div className="space-y-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Label file (opsional)"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                                <div className="flex min-w-0 items-center gap-2">
                                  <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                                  <span className="truncate font-medium">{widget.filename || `File #${widget.fileId}`}</span>
                                  {widget.sizeBytes ? (
                                    <span className="text-muted-foreground">({Math.max(1, Math.round(widget.sizeBytes / 1024))} KB)</span>
                                  ) : null}
                                </div>
                                <div className="flex items-center gap-2">
                                  <a
                                    href={`/api/alurkerja/files/${widget.fileId}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                  >
                                    <Download className="size-3.5" />
                                    Unduh
                                  </a>
                                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border bg-background px-2 py-1 hover:bg-accent">
                                    <Upload className="size-3" />
                                    {uploadingFileKey === widget.key ? 'Mengunggah…' : 'Ganti'}
                                    <input
                                      type="file"
                                      className="hidden"
                                      disabled={uploadingFileKey !== null}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0]
                                        e.target.value = ''
                                        if (f) void uploadTemplateFile(f, wIdx)
                                      }}
                                    />
                                  </label>
                                </div>
                              </div>
                            </div>
                          )}

                          {widget.kind === 'content' && widget.type === 'snippet' && (
                            <div className="space-y-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Judul snippet (opsional)"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              <Textarea
                                rows={3}
                                value={widget.template}
                                placeholder="Contoh: Onboarding {{nama_lengkap}} — divisi {{divisi}}"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, template: e.target.value })}
                              />
                              {allFields.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 text-xs">
                                  <span className="text-muted-foreground">Sisipkan field:</span>
                                  {allFields.slice(0, 8).map((f) => (
                                    <button
                                      key={f.key}
                                      type="button"
                                      className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted"
                                      onClick={() =>
                                        updateWidget(selectedTask.key, wIdx, {
                                          ...widget,
                                          template: `${widget.template}{{${f.key}}}`,
                                        })
                                      }
                                    >
                                      {`{{${f.key}}}`}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {widget.kind === 'content' && widget.type === 'send_email' && (
                            <div className="space-y-2">
                              <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Judul blok (opsional)</p>
                                <Input
                                  value={widget.label ?? ''}
                                  aria-label="Label email"
                                  placeholder="Label (opsional)"
                                  onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                                />
                              </div>
                              <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Kepada</p>
                                <Input
                                  value={widget.to}
                                  maxLength={1000}
                                  aria-label="Penerima email"
                                  placeholder="Penerima: nama@contoh.com, {{email_pelanggan}}"
                                  onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, to: e.target.value })}
                                />
                              </div>
                              <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Subjek</p>
                                <Input
                                  value={widget.subject}
                                  maxLength={200}
                                  aria-label="Subjek email"
                                  placeholder="Subjek: Pesanan {{nomor_pesanan}} sudah dikirim"
                                  onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, subject: e.target.value })}
                                />
                              </div>
                              <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Isi</p>
                                <Textarea
                                  rows={5}
                                  value={widget.body}
                                  maxLength={10000}
                                  aria-label="Isi email"
                                  placeholder={'Halo {{nama}},\n\n...'}
                                  onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, body: e.target.value })}
                                />
                              </div>
                              {allFields.length > 0 && (
                                <p className="text-xs break-words text-muted-foreground">
                                  Field yang bisa disisipkan: {allFields.slice(0, 12).map((f) => `{{${f.key}}}`).join(' ')}
                                </p>
                              )}
                              <div className="space-y-1">
                                <p className="text-xs text-muted-foreground">Waktu kirim</p>
                                <select
                                  aria-label="Waktu kirim email"
                                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                                  value={widget.trigger}
                                  onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, trigger: e.target.value === 'on_complete' ? 'on_complete' : 'manual' })}
                                >
                                  <option value="manual">Dikirim dengan tombol</option>
                                  <option value="on_complete">Dikirim otomatis saat tugas selesai</option>
                                </select>
                              </div>
                            </div>
                          )}

                          {widget.kind === 'content' && widget.type === 'page' && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Input
                                value={widget.label ?? ''}
                                placeholder="Label (opsional)"
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, label: e.target.value })}
                              />
                              <select
                                aria-label="Pilih halaman SOP"
                                className="h-9 max-w-full rounded-md border border-input bg-background px-2.5 text-sm"
                                value={widget.pageId}
                                onChange={(e) => updateWidget(selectedTask.key, wIdx, { ...widget, pageId: Number(e.target.value) })}
                              >
                                {(pagesList?.pages ?? []).map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.title} (v{p.currentVersionNo})
                                  </option>
                                ))}
                              </select>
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
                              {widget.type === 'dropdown' && (
                                <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Label className="text-xs">Sumber opsi dropdown:</Label>
                                    <select
                                      aria-label="Sumber opsi dropdown"
                                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                                      value={widget.dataSetLookup ? 'dataset' : 'manual'}
                                      onChange={(e) => {
                                        if (e.target.value === 'dataset') {
                                          const firstDs = dataSetsData?.dataSets[0]
                                          const firstCol = firstDs?.columns[0]
                                          if (!firstDs || !firstCol) {
                                            toast.error('Buat minimal satu Data Set terlebih dahulu di menu Data Set.')
                                            return
                                          }
                                          updateWidget(selectedTask.key, wIdx, {
                                            ...widget,
                                            options: undefined,
                                            dataSetLookup: { dataSetId: firstDs.id, columnKey: firstCol.key },
                                          })
                                        } else {
                                          updateWidget(selectedTask.key, wIdx, {
                                            ...widget,
                                            dataSetLookup: null,
                                            options: widget.options?.length ? widget.options : ['Opsi 1', 'Opsi 2'],
                                          })
                                        }
                                      }}
                                    >
                                      <option value="manual">Opsi manual</option>
                                      <option value="dataset">Lookup dari Data Set</option>
                                    </select>
                                  </div>

                                  {widget.dataSetLookup ? (
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      <div className="space-y-1">
                                        <Label className="text-xs">Data Set</Label>
                                        <select
                                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                                          value={widget.dataSetLookup.dataSetId}
                                          onChange={(e) => {
                                            const ds = dataSetsData?.dataSets.find((d) => d.id === Number(e.target.value))
                                            if (!ds || !ds.columns[0]) return
                                            updateWidget(selectedTask.key, wIdx, {
                                              ...widget,
                                              dataSetLookup: { dataSetId: ds.id, columnKey: ds.columns[0].key },
                                            })
                                          }}
                                        >
                                          {(dataSetsData?.dataSets ?? []).map((ds) => (
                                            <option key={ds.id} value={ds.id}>{ds.name}</option>
                                          ))}
                                        </select>
                                      </div>
                                      <div className="space-y-1">
                                        <Label className="text-xs">Kolom referensi</Label>
                                        <select
                                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                                          value={widget.dataSetLookup.columnKey}
                                          onChange={(e) =>
                                            updateWidget(selectedTask.key, wIdx, {
                                              ...widget,
                                              dataSetLookup: { ...widget.dataSetLookup!, columnKey: e.target.value },
                                            })
                                          }
                                        >
                                          {(
                                            dataSetsData?.dataSets.find((d) => d.id === widget.dataSetLookup?.dataSetId)?.columns ?? []
                                          ).map((col) => (
                                            <option key={col.key} value={col.key}>{col.label}</option>
                                          ))}
                                        </select>
                                      </div>
                                    </div>
                                  ) : (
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
                              {widget.type === 'multi_choice' && (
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
                              {widget.type === 'table' && (
                                <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                                  <Label className="text-xs">Kolom tabel</Label>
                                  {(widget.columns ?? []).map((col, cIdx) => (
                                    <div key={cIdx} className="grid gap-1.5 sm:grid-cols-[1fr_1fr_110px_auto]">
                                      <Input
                                        className="h-8 text-xs"
                                        value={col.label}
                                        placeholder="Label kolom"
                                        onChange={(e) => {
                                          const columns = (widget.columns ?? []).map((c, i) => (i === cIdx ? { ...c, label: e.target.value } : c))
                                          updateWidget(selectedTask.key, wIdx, { ...widget, columns })
                                        }}
                                      />
                                      <Input
                                        className="h-8 font-mono text-xs"
                                        value={col.key}
                                        placeholder="kunci_kolom"
                                        onChange={(e) => {
                                          const columns = (widget.columns ?? []).map((c, i) => (i === cIdx ? { ...c, key: e.target.value } : c))
                                          updateWidget(selectedTask.key, wIdx, { ...widget, columns })
                                        }}
                                      />
                                      <select
                                        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                                        value={col.type}
                                        onChange={(e) => {
                                          const columns = (widget.columns ?? []).map((c, i) =>
                                            i === cIdx ? { ...c, type: e.target.value as 'text' | 'number' } : c,
                                          )
                                          updateWidget(selectedTask.key, wIdx, { ...widget, columns })
                                        }}
                                      >
                                        <option value="text">Teks</option>
                                        <option value="number">Angka</option>
                                      </select>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-8"
                                        disabled={(widget.columns ?? []).length <= 1}
                                        onClick={() => {
                                          const columns = (widget.columns ?? []).filter((_, i) => i !== cIdx)
                                          updateWidget(selectedTask.key, wIdx, { ...widget, columns })
                                        }}
                                      >
                                        <Trash2 className="size-3.5 text-destructive" />
                                      </Button>
                                    </div>
                                  ))}
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs"
                                    onClick={() =>
                                      updateWidget(selectedTask.key, wIdx, {
                                        ...widget,
                                        columns: [
                                          ...(widget.columns ?? []),
                                          { key: `kol_${(widget.columns?.length ?? 0) + 1}`, label: `Kolom ${(widget.columns?.length ?? 0) + 1}`, type: 'text' },
                                        ],
                                      })
                                    }
                                  >
                                    <Plus className="size-3" />
                                    Tambah kolom
                                  </Button>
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

        {/* Logic AST tab */}
        <TabsContent value="logic" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Aturan Logika Kondisional (JSON AST)</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Dievaluasi deterministik tanpa <code>eval()</code> di browser maupun server. Field wajib atau Stop Task yang disembunyikan tidak memblokir eksekusi.
                </p>
              </div>
              <Button type="button" size="sm" onClick={addLogicRule}>
                <Plus className="size-4" />
                Tambah aturan
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {schema.rules.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Belum ada aturan logika. Tambahkan aturan untuk menyembunyikan atau menampilkan field/tugas secara otomatis.
                </p>
              ) : (
                schema.rules.map((rule, rIdx) => (
                  <div key={rule.id} className="space-y-3 rounded-lg border bg-background p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">Aturan #{rIdx + 1}</Badge>
                        <select
                          aria-label="Mode cocok"
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                          value={rule.match}
                          onChange={(e) => updateLogicRule(rule.id, (r) => ({ ...r, match: e.target.value as 'all' | 'any' }))}
                        >
                          <option value="all">Cocok SEMUA kondisi (AND)</option>
                          <option value="any">Cocok SALAH SATU kondisi (OR)</option>
                        </select>
                      </div>
                      <Button type="button" variant="ghost" size="icon" className="size-7" onClick={() => removeLogicRule(rule.id)}>
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>

                    <Input
                      className="h-8 text-xs"
                      value={rule.note ?? ''}
                      placeholder="Catatan aturan (opsional, mis. Sembunyikan alamat kirim untuk WFO)"
                      onChange={(e) => updateLogicRule(rule.id, (r) => ({ ...r, note: e.target.value }))}
                    />

                    {/* Conditions */}
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-muted-foreground">JIKA (Kondisi):</div>
                      {rule.conditions.map((cond, cIdx) => (
                        <div key={cIdx} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                          <select
                            className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                            value={cond.fieldKey}
                            onChange={(e) =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                conditions: r.conditions.map((c, i) => (i === cIdx ? { ...c, fieldKey: e.target.value } : c)),
                              }))
                            }
                          >
                            {allFields.map((f) => (
                              <option key={f.key} value={f.key}>{f.label} ({f.key})</option>
                            ))}
                          </select>
                          <select
                            className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                            value={cond.op}
                            onChange={(e) =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                conditions: r.conditions.map((c, i) => (i === cIdx ? { ...c, op: e.target.value as LogicOp } : c)),
                              }))
                            }
                          >
                            {LOGIC_OPS.map((op) => (
                              <option key={op} value={op}>{LOGIC_OP_LABELS[op]}</option>
                            ))}
                          </select>
                          {cond.op !== 'is_empty' && cond.op !== 'is_not_empty' ? (
                            <Input
                              className="h-8 text-xs"
                              value={Array.isArray(cond.value) ? cond.value.join(', ') : String(cond.value ?? '')}
                              placeholder="Nilai pembanding"
                              onChange={(e) => {
                                const raw = e.target.value
                                const nextVal = cond.op === 'in'
                                  ? raw.split(',').map((s) => s.trim()).filter(Boolean)
                                  : raw
                                updateLogicRule(rule.id, (r) => ({
                                  ...r,
                                  conditions: r.conditions.map((c, i) => (i === cIdx ? { ...c, value: nextVal } : c)),
                                }))
                              }}
                            />
                          ) : (
                            <div className="flex items-center text-xs text-muted-foreground">(tanpa nilai)</div>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={rule.conditions.length <= 1}
                            onClick={() =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                conditions: r.conditions.filter((_, i) => i !== cIdx),
                              }))
                            }
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() =>
                          updateLogicRule(rule.id, (r) => ({
                            ...r,
                            conditions: [...r.conditions, { fieldKey: allFields[0]?.key ?? '', op: 'is', value: '' }],
                          }))
                        }
                      >
                        <Plus className="size-3" />
                        Tambah kondisi
                      </Button>
                    </div>

                    {/* Actions */}
                    <div className="space-y-2 border-t pt-2">
                      <div className="text-xs font-medium text-muted-foreground">MAKA (Aksi):</div>
                      {rule.actions.map((act, aIdx) => (
                        <div key={aIdx} className="grid gap-2 sm:grid-cols-[120px_120px_1fr_auto]">
                          <select
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            value={act.effect}
                            onChange={(e) =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                actions: r.actions.map((a, i) => (i === aIdx ? { ...a, effect: e.target.value as 'show' | 'hide' } : a)),
                              }))
                            }
                          >
                            <option value="hide">Sembunyikan</option>
                            <option value="show">Tampilkan</option>
                          </select>
                          <select
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            value={act.targetType}
                            onChange={(e) => {
                              const targetType = e.target.value as 'field' | 'task'
                              const targetKey = targetType === 'field' ? (allFields[0]?.key ?? '') : (schema.tasks[0]?.key ?? '')
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                actions: r.actions.map((a, i) => (i === aIdx ? { ...a, targetType, targetKey } : a)),
                              }))
                            }}
                          >
                            <option value="field">Field</option>
                            <option value="task">Tugas</option>
                          </select>
                          <select
                            className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs"
                            value={act.targetKey}
                            onChange={(e) =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                actions: r.actions.map((a, i) => (i === aIdx ? { ...a, targetKey: e.target.value } : a)),
                              }))
                            }
                          >
                            {act.targetType === 'field'
                              ? allFields.map((f) => <option key={f.key} value={f.key}>{f.label} ({f.key})</option>)
                              : schema.tasks.map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}
                          </select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={rule.actions.length <= 1}
                            onClick={() =>
                              updateLogicRule(rule.id, (r) => ({
                                ...r,
                                actions: r.actions.filter((_, i) => i !== aIdx),
                              }))
                            }
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() =>
                          updateLogicRule(rule.id, (r) => ({
                            ...r,
                            actions: [...r.actions, { effect: 'hide', targetType: 'task', targetKey: schema.tasks[0]?.key ?? '' }],
                          }))
                        }
                      >
                        <Plus className="size-3" />
                        Tambah aksi
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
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
                      className="h-9 max-w-full rounded-md border border-input bg-background px-2 text-sm"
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

      {/* Compare with published Dialog */}
      <Dialog open={diffOpen} onOpenChange={setDiffOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Bandingkan Draft dengan Versi Terbit</DialogTitle>
            <DialogDescription>
              {wf.publishedVersionNo
                ? `Membandingkan draft saat ini dengan versi terbit v${wf.publishedVersionNo}. Eksekusi yang sedang berjalan tetap terpin ke versinya.`
                : 'Alur kerja ini belum pernah diterbitkan. Menerbitkan akan membuat versi v1.'}
            </DialogDescription>
          </DialogHeader>

          {diff && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="default">+{diff.summary.added} Ditambah</Badge>
                <Badge variant="secondary">~{diff.summary.modified} Diubah</Badge>
                <Badge variant="destructive">-{diff.summary.removed} Dihapus</Badge>
              </div>
              {diff.items.length === 0 ? (
                <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                  Tidak ada perbedaan antara draft dan versi terbit saat ini.
                </p>
              ) : (
                <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-lg border p-3">
                  {diff.items.map((item, idx) => (
                    <div key={idx} className="flex items-start gap-2 text-xs">
                      <Badge
                        variant={item.kind === 'added' ? 'default' : item.kind === 'removed' ? 'destructive' : 'secondary'}
                        className="shrink-0 font-mono text-[10px]"
                      >
                        {item.kind === 'added' ? '+' : item.kind === 'removed' ? '-' : '~'}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{item.label}</div>
                        {item.detail && <div className="text-muted-foreground">{item.detail}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDiffOpen(false)}>Tutup</Button>
            <Button disabled={publishing || saving} onClick={() => void handlePublish()}>
              <UploadCloud className="size-4" />
              {publishing ? 'Menerbitkan...' : 'Terbitkan sekarang'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

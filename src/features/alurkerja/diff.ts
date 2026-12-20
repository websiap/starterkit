// Structured diff between published and draft WorkflowSchemaV1 using immutable task & widget keys.
// Pure TypeScript, shared by Builder UI and tests.

import type { WorkflowSchemaV1, WorkflowTaskV1, WorkflowWidgetV1 } from './contract'

export type DiffChangeKind = 'added' | 'removed' | 'modified'

export type DiffItem = {
  kind: DiffChangeKind
  section: 'task' | 'widget' | 'rule' | 'role' | 'settings'
  label: string
  detail?: string
}

export type WorkflowDiff = {
  hasChanges: boolean
  isFirstPublish: boolean
  summary: {
    added: number
    removed: number
    modified: number
  }
  items: DiffItem[]
}

function widgetLabel(w: WorkflowWidgetV1): string {
  if (w.kind === 'field') return `${w.label} (${w.type}, ${w.key})`
  return `${w.label || w.type} (${w.type})`
}

function taskMetaSignature(t: WorkflowTaskV1): string {
  return JSON.stringify({
    title: t.title,
    kind: t.kind,
    isStop: t.isStop,
    roleSlotKey: t.roleSlotKey ?? null,
    defaultAssignees: t.defaultAssignees ?? [],
    dueRule: t.dueRule ?? null,
    permissions: t.permissions ?? null,
    approval: t.approval ?? null,
  })
}

export function diffWorkflowSchemas(published: WorkflowSchemaV1 | null, draft: WorkflowSchemaV1): WorkflowDiff {
  const items: DiffItem[] = []

  if (!published) {
    for (const t of draft.tasks) {
      items.push({
        kind: 'added',
        section: 'task',
        label: `Tugas: ${t.title}`,
        detail: `${t.widgets.length} blok${t.isStop ? ' · Stop Task' : ''}${t.kind === 'approval' ? ' · Persetujuan' : ''}`,
      })
    }
    for (const r of draft.rules) {
      items.push({ kind: 'added', section: 'rule', label: `Aturan logika: ${r.note || r.id}` })
    }
    for (const s of draft.roleSlots) {
      items.push({ kind: 'added', section: 'role', label: `Slot peran: ${s.label}` })
    }
    return {
      hasChanges: items.length > 0 || draft.tasks.length > 0,
      isFirstPublish: true,
      summary: { added: items.length, removed: 0, modified: 0 },
      items,
    }
  }

  // Run-level due rule
  if (JSON.stringify(published.runDueRule ?? null) !== JSON.stringify(draft.runDueRule ?? null)) {
    items.push({ kind: 'modified', section: 'settings', label: 'Tenggat keseluruhan eksekusi diubah' })
  }

  // Role slots
  const pubSlots = new Map(published.roleSlots.map((s) => [s.key, s]))
  const draftSlots = new Map(draft.roleSlots.map((s) => [s.key, s]))
  for (const [k, s] of draftSlots) {
    const prev = pubSlots.get(k)
    if (!prev) items.push({ kind: 'added', section: 'role', label: `Slot peran: ${s.label}` })
    else if (JSON.stringify(prev) !== JSON.stringify(s)) {
      items.push({ kind: 'modified', section: 'role', label: `Slot peran: ${s.label}` })
    }
  }
  for (const [k, s] of pubSlots) {
    if (!draftSlots.has(k)) items.push({ kind: 'removed', section: 'role', label: `Slot peran: ${s.label}` })
  }

  // Tasks by immutable key
  const pubTasks = new Map(published.tasks.map((t, idx) => [t.key, { task: t, idx }]))
  const draftTasks = new Map(draft.tasks.map((t, idx) => [t.key, { task: t, idx }]))

  for (const [key, { task, idx }] of draftTasks) {
    const prev = pubTasks.get(key)
    if (!prev) {
      items.push({
        kind: 'added',
        section: 'task',
        label: `Tugas baru: ${task.title}`,
        detail: `${task.widgets.length} blok`,
      })
      continue
    }

    const changes: string[] = []
    if (prev.idx !== idx) changes.push(`urutan #${prev.idx + 1} → #${idx + 1}`)
    if (prev.task.title !== task.title) changes.push(`judul "${prev.task.title}" → "${task.title}"`)
    if (prev.task.isStop !== task.isStop) changes.push(task.isStop ? 'Stop Task diaktifkan' : 'Stop Task dinonaktifkan')
    if (prev.task.kind !== task.kind) changes.push(`jenis ${prev.task.kind} → ${task.kind}`)
    if (JSON.stringify(prev.task.approval ?? null) !== JSON.stringify(task.approval ?? null)) {
      changes.push('konfigurasi persetujuan diubah')
    }
    if (JSON.stringify(prev.task.permissions ?? null) !== JSON.stringify(task.permissions ?? null)) {
      changes.push('izin tugas diubah')
    }
    if (JSON.stringify(prev.task.dueRule ?? null) !== JSON.stringify(task.dueRule ?? null)) {
      changes.push('tenggat dinamis diubah')
    }
    if (changes.length === 0 && taskMetaSignature(prev.task) !== taskMetaSignature(task)) {
      changes.push('pengaturan penugasan diubah')
    }
    if (changes.length > 0) {
      items.push({ kind: 'modified', section: 'task', label: `Tugas: ${task.title}`, detail: changes.join('; ') })
    }

    // Widgets within task by immutable key
    const prevWidgets = new Map(prev.task.widgets.map((w) => [w.key, w]))
    const nextWidgets = new Map(task.widgets.map((w) => [w.key, w]))
    for (const [wk, w] of nextWidgets) {
      const pw = prevWidgets.get(wk)
      if (!pw) {
        items.push({ kind: 'added', section: 'widget', label: `${task.title} → ${widgetLabel(w)}` })
      } else if (JSON.stringify(pw) !== JSON.stringify(w)) {
        items.push({ kind: 'modified', section: 'widget', label: `${task.title} → ${widgetLabel(w)}` })
      }
    }
    for (const [wk, w] of prevWidgets) {
      if (!nextWidgets.has(wk)) {
        items.push({ kind: 'removed', section: 'widget', label: `${task.title} → ${widgetLabel(w)}` })
      }
    }
  }

  for (const [key, { task }] of pubTasks) {
    if (!draftTasks.has(key)) {
      items.push({ kind: 'removed', section: 'task', label: `Tugas dihapus: ${task.title}` })
    }
  }

  // Logic rules by id
  const pubRules = new Map(published.rules.map((r) => [r.id, r]))
  const draftRules = new Map(draft.rules.map((r) => [r.id, r]))
  for (const [id, r] of draftRules) {
    const prev = pubRules.get(id)
    if (!prev) items.push({ kind: 'added', section: 'rule', label: `Aturan logika: ${r.note || id}` })
    else if (JSON.stringify(prev) !== JSON.stringify(r)) {
      items.push({ kind: 'modified', section: 'rule', label: `Aturan logika: ${r.note || id}` })
    }
  }
  for (const [id, r] of pubRules) {
    if (!draftRules.has(id)) items.push({ kind: 'removed', section: 'rule', label: `Aturan logika: ${r.note || id}` })
  }

  const summary = {
    added: items.filter((i) => i.kind === 'added').length,
    removed: items.filter((i) => i.kind === 'removed').length,
    modified: items.filter((i) => i.kind === 'modified').length,
  }

  return {
    hasChanges: items.length > 0 || JSON.stringify(published) !== JSON.stringify(draft),
    isFirstPublish: false,
    summary,
    items,
  }
}

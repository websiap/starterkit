// What the MCP tools (tools.ts) and the REST API (routes/api/v1) answer: times as ISO 8601, and no layout or internal IDs.

import type { FormFieldWidgetV1, LibraryScope, RunDetail, RunValues, WorkflowDetail, WorkflowTaskV1 } from './contract'
import { interpolateSnippet } from './logic'
import { plainTextOfRich } from './richtext'

/** A Data Set lookup longer than this is left out of a field's options: the caller reads the Data Set instead. */
export const OPTIONS_MAX = 100

export const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

/** The fields and instructions of a template task, as an agent reads them. `run` fills in snippets and page titles. */
function describeTask(task: WorkflowTaskV1, run?: { values: RunValues; linkedPages: RunDetail['linkedPages'] }) {
  const content: { type: string; label?: string; text: string; pageId?: number }[] = []
  const subtasks: { id: string; label: string }[] = []
  const fields: FormFieldWidgetV1[] = []
  for (const widget of task.widgets) {
    if (widget.kind === 'field') {
      fields.push(widget)
      continue
    }
    const base = { type: widget.type, ...(widget.label ? { label: widget.label } : {}) }
    switch (widget.type) {
      case 'text': content.push({ ...base, text: plainTextOfRich(widget.doc) }); break
      case 'snippet': content.push({ ...base, text: run ? interpolateSnippet(widget.template, run.values) : widget.template }); break
      case 'file': content.push({ ...base, text: widget.filename ?? '' }); break
      case 'page': content.push({ ...base, text: run?.linkedPages[String(widget.pageId)]?.title ?? '', pageId: widget.pageId }); break
      // The browser stores a done sub-task as "<widget key>:<item key>".
      case 'subtasks': subtasks.push(...widget.items.map(item => ({ id: `${widget.key}:${item.key}`, label: item.label }))); break
      case 'send_email':
        content.push({ ...base, text: widget.trigger === 'on_complete' ? 'An email is sent when this task is completed.' : 'An email that is sent by hand in the browser.' })
        break
      default: content.push({ ...base, text: widget.url })
    }
  }
  return { content, subtasks, fields }
}

function describeField(field: FormFieldWidgetV1, lookup?: string[]) {
  const options = field.dataSetLookup ? lookup : field.options
  return {
    key: field.key,
    label: field.label,
    type: field.type,
    required: Boolean(field.required),
    ...(field.helpText ? { helpText: field.helpText } : {}),
    ...(options && (!field.dataSetLookup || options.length <= OPTIONS_MAX) ? { options } : {}),
    ...(field.dataSetLookup ? { dataSetLookup: { dataSetId: field.dataSetLookup.dataSetId, columnKey: field.dataSetLookup.columnKey } } : {}),
    ...(field.columns ? { columns: field.columns.map(({ key, label, type }) => ({ key, label, type })) } : {}),
  }
}

type RunHead = Omit<RunDetail, 'workflowEmoji' | 'versionId' | 'schema' | 'values' | 'roleMap' | 'taskRuns' | 'approvals' | 'hiddenFields' | 'linkedPages' | 'lookupOptions' | 'emails' | 'emailEnabled' | 'timezone'>
export const runSummary = (run: RunHead) => ({
  id: run.id, title: run.title, status: run.status, workflowId: run.workflowId, workflowTitle: run.workflowTitle, versionNo: run.versionNo,
  startedBy: run.startedBy, startedByName: run.startedByName, dueAt: iso(run.dueAt), completedAt: iso(run.completedAt),
  totalTasks: run.totalTasks, completedTasks: run.completedTasks, createdAt: iso(run.createdAt), updatedAt: iso(run.updatedAt),
})

/** A run as an agent or another system reads it. The Durable Object already left out everything of a task restricted to others. */
export function runView(run: RunDetail) {
  const definitions = new Map(run.schema.tasks.map(task => [task.key, task]))
  return {
    ...runSummary(run),
    timezone: run.timezone,
    tasks: run.taskRuns.filter(task => !task.isHidden && definitions.has(task.taskKey)).map(task => {
      const { content, subtasks, fields } = describeTask(definitions.get(task.taskKey)!, run)
      const approval = task.approvalState
      return {
        id: task.id,
        key: task.taskKey,
        title: task.title,
        kind: task.kind,
        isStop: task.isStop,
        status: task.status,
        dueAt: iso(task.dueAt),
        completedBy: task.completedBy,
        completedAt: iso(task.completedAt),
        assignees: task.assignees,
        content,
        subtasks: subtasks.map(subtask => ({ ...subtask, done: task.subtasksDone.includes(subtask.id) })),
        fields: fields.filter(field => !run.hiddenFields.includes(field.key)).map(field => ({ ...describeField(field, run.lookupOptions[field.key]), value: run.values[field.key] ?? null })),
        approval: approval && {
          mode: approval.mode,
          steps: approval.steps.map((step, index) => ({
            label: step.label,
            status: step.status,
            active: task.status === 'pending' && step.status === 'pending' && (approval.mode === 'parallel' || index === approval.currentStepIndex),
            approvers: step.approvers,
          })),
          decisions: run.approvals.filter(decision => decision.taskKey === task.taskKey)
            .map(decision => ({ step: decision.stepOrder, actorName: decision.actorName, decision: decision.decision, note: decision.note, createdAt: iso(decision.createdAt) })),
        },
      }
    }),
  }
}
export type RunView = ReturnType<typeof runView>

type WorkflowHead = { id: number; title: string; description: string; scope: LibraryScope; folderId: number | null; ownerId: number; publishedVersionNo: number | null; updatedAt: number }
export const workflowSummary = (w: WorkflowHead) =>
  ({ id: w.id, title: w.title, description: w.description, scope: w.scope, folderId: w.folderId, ownerId: w.ownerId, publishedVersionNo: w.publishedVersionNo, updatedAt: iso(w.updatedAt) })

/** A template as an agent reads it: the published version, or the draft when it was never published. */
export function workflowView(data: WorkflowDetail) {
  const schema = data.publishedSchema ?? data.draft
  return {
    ...workflowSummary(data),
    source: data.publishedSchema ? 'published' : 'draft',
    roleSlots: schema.roleSlots.map(slot => ({ key: slot.key, label: slot.label, defaultAssignee: slot.defaultAssignee ?? null })),
    tasks: schema.tasks.map(task => {
      const { content, subtasks, fields } = describeTask(task)
      return {
        key: task.key, title: task.title, kind: task.kind, isStop: task.isStop, roleSlotKey: task.roleSlotKey ?? null,
        content, subtasks, fields: fields.map(field => describeField(field)),
        approval: task.approval ? { mode: task.approval.mode, steps: task.approval.steps.map(({ label, approvers }) => ({ label, approvers })) } : null,
      }
    }),
    rules: schema.rules,
  }
}

type DataSetHead = { id: number; name: string; description: string; rowCount: number; updatedAt: number; columns: { key: string; label: string; type: string; required?: boolean; options?: string[] }[] }
export const dataSetSummary = (d: DataSetHead) => ({
  id: d.id, name: d.name, description: d.description, rowCount: d.rowCount, updatedAt: iso(d.updatedAt),
  columns: d.columns.map(({ key, label, type, required, options }) => ({ key, label, type, required: Boolean(required), ...(options ? { options } : {}) })),
})

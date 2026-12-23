import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH } from '@/features/list/contract'
import { defineTool, toolError, type ToolConsent, type ToolDefinition, type ToolFailure, type ToolSchema } from '@/server/tool'
import {
  parseApprovalDecisionInput,
  parseCommentInput,
  parseStandaloneTaskInput,
  parseStartRunInput,
  parseUpdateRunValuesInput,
  type ApprovalDecisionInput,
  type CommentInput,
  type FormFieldWidgetV1,
  type LibraryScope,
  type RunDetail,
  type RunStatus,
  type RunValues,
  type StandaloneTaskInput,
  type StartRunInput,
  type UpdateRunValuesInput,
  type WorkflowTaskV1,
} from './contract'
import { interpolateSnippet } from './logic'
import { plainTextOfRich } from './richtext'

// MCP tools of AlurKerja (SPEC 4.13). Each calls the same RPC methods as the routes in routes/api/alurkerja with the
// signed-in user's ID, so roles, ownership, task permissions, and approvers are checked in the Durable Object: a record
// the user may not see answers like a missing one. `tool` below refuses guests before any of them runs.

const SCOPES = ['org', 'private'] as const
const RUN_STATUSES = ['active', 'completed', 'archived'] as const
const ENTITY_TYPES = ['run', 'task_run', 'page'] as const
const DECISIONS = ['approved', 'rejected'] as const
const TASK_KEY_MAX = 64
const NOTE_MAX = 2000
const ROWS_DEFAULT = 100
const ROWS_MAX = 500
/** A Data Set lookup longer than this is left out of a field's options: the agent queries the Data Set instead. */
const OPTIONS_MAX = 100

// --- Schemas ---

const object = (properties: Record<string, unknown>, required = Object.keys(properties)): ToolSchema =>
  ({ type: 'object', properties, required, additionalProperties: false })
const list = (items: unknown) => ({ type: 'array', items })
const nullable = (type: string) => ({ anyOf: [{ type }, { type: 'null' }] })
const text = { type: 'string' } as const
const integer = { type: 'integer' } as const
const boolean = { type: 'boolean' } as const
const time = { ...nullable('string'), description: 'ISO 8601 time in UTC, or null.' }

const id = (description: string) => ({ type: 'integer', minimum: 1, description })
const search = (description: string) => ({ type: 'string', maxLength: MAX_SEARCH_LENGTH, description })
const scopeField = { type: 'string', enum: SCOPES, description: '"org" is the organization library, "private" your own.' }
const runId = id('Run ID (from alurkerja.runList or alurkerja.myWork).')
const taskKey = { type: 'string', minLength: 1, maxLength: TASK_KEY_MAX, description: 'Key of the task in this run (from alurkerja.runGet or alurkerja.myWork).' }
const fieldValues = (description: string) => ({
  type: 'object',
  description: `${description} Keyed by field key. Text, email, website, dropdown: string; date: "YYYY-MM-DD"; numbers: number; multi_choice: array of strings; user: user ID; table: array of row objects keyed by column key; null clears a field. Files can only be uploaded in the browser.`,
})

const principals = list(object({ type: { type: 'string', enum: ['user', 'group'] }, id: integer }))
const contentSchema = list(object({ type: text, label: text, text: { ...text, description: 'Plain text, a URL, or the title of a linked SOP page.' }, pageId: integer }, ['type', 'text']))
const fieldProperties = {
  key: text, label: text, type: text, required: boolean, helpText: text, options: list(text),
  dataSetLookup: { ...object({ dataSetId: integer, columnKey: text }), description: `Options come from this Data Set column; read them with alurkerja.dataSetQuery when "options" is missing (more than ${OPTIONS_MAX}).` },
  columns: list(object({ key: text, label: text, type: text })),
}
const FIELD_REQUIRED = ['key', 'label', 'type', 'required']

const runSummaryProperties = {
  id: integer, title: text, status: { type: 'string', enum: RUN_STATUSES }, workflowId: integer, workflowTitle: text, versionNo: integer,
  startedBy: integer, startedByName: text, dueAt: time, completedAt: time, totalTasks: integer, completedTasks: integer, createdAt: time, updatedAt: time,
}
const runSchema = object({
  ...runSummaryProperties,
  timezone: text,
  tasks: list(object({
    id: { ...integer, description: 'Task run ID: the entityId of a "task_run" comment.' },
    key: text, title: text, kind: { type: 'string', enum: ['task', 'approval'] }, isStop: boolean, status: text, dueAt: time,
    completedBy: nullable('integer'), completedAt: time, assignees: principals, content: contentSchema,
    subtasks: list(object({ id: text, label: text, done: boolean })),
    fields: list(object({ ...fieldProperties, value: { description: 'Current value, null when empty.' } }, [...FIELD_REQUIRED, 'value'])),
    approval: {
      anyOf: [object({
        mode: text,
        steps: list(object({ label: text, status: text, active: boolean, approvers: principals })),
        decisions: list(object({ step: integer, actorName: text, decision: text, note: text, createdAt: time })),
      }), { type: 'null' }],
    },
  })),
})
const standaloneProperties = { id: integer, title: text, status: text, dueAt: time, createdAt: time, completedAt: time }

// --- Arguments ---
// Strict: a wrong argument is an error, where the parsers of the browser routes quietly fall back to a default.

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => !!value && typeof value === 'object' && !Array.isArray(value)
const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const inRange = (value: unknown, max: number) => isId(value) && value <= max
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
const isTaskKey = (value: unknown): value is string => isText(value, TASK_KEY_MAX) && value.length > 0
const isOneOf = (value: unknown, values: readonly string[]) => typeof value === 'string' && values.includes(value)
/** True when every named argument is absent or passes its check. */
const optional = (args: Raw, checks: Record<string, (value: unknown) => boolean>) =>
  Object.entries(checks).every(([key, check]) => args[key] === undefined || check(args[key]))

const parseId = (args: unknown) => {
  const { id } = args as Raw
  return isId(id) ? { id } : null
}

type LibraryArgs = { q?: string; scope?: LibraryScope }
const parseLibraryArgs = (args: unknown) =>
  optional(args as Raw, { q: v => isText(v, MAX_SEARCH_LENGTH), scope: v => isOneOf(v, SCOPES) }) ? (args as LibraryArgs) : null

type RunListArgs = { q?: string; status?: RunStatus; workflowId?: number; assignedToMe?: boolean; page?: number; size?: number }
const parseRunListArgs = (args: unknown) =>
  optional(args as Raw, {
    q: v => isText(v, MAX_SEARCH_LENGTH), status: v => isOneOf(v, RUN_STATUSES), workflowId: isId, assignedToMe: v => typeof v === 'boolean',
    page: v => inRange(v, MAX_PAGE), size: v => inRange(v, MAX_PAGE_SIZE),
  }) ? (args as RunListArgs) : null

type TaskArgs = { runId: number; taskKey: string }
const parseTaskArgs = (args: unknown): TaskArgs | null => {
  const { runId, taskKey } = args as Raw
  return isId(runId) && isTaskKey(taskKey) ? { runId, taskKey } : null
}

// --- Results ---

type Reply<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

/** A refusal of the Durable Object, with its Indonesian message, as a tool failure. */
const refusal = ({ status, error }: { status: number; error: string }): ToolFailure =>
  toolError(status === 404 ? 'not_found' : status === 403 ? 'forbidden' : 'invalid_request', error)

const reply = <T, Out>(result: Reply<T>, view: (data: T) => Out) => (result.ok ? { data: view(result.data) } : refusal(result))

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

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

type RunHead = Omit<RunDetail, 'workflowEmoji' | 'versionId' | 'schema' | 'values' | 'roleMap' | 'taskRuns' | 'approvals' | 'hiddenFields' | 'linkedPages' | 'lookupOptions' | 'timezone'>
const runSummary = (run: RunHead) => ({
  id: run.id, title: run.title, status: run.status, workflowId: run.workflowId, workflowTitle: run.workflowTitle, versionNo: run.versionNo,
  startedBy: run.startedBy, startedByName: run.startedByName, dueAt: iso(run.dueAt), completedAt: iso(run.completedAt),
  totalTasks: run.totalTasks, completedTasks: run.completedTasks, createdAt: iso(run.createdAt), updatedAt: iso(run.updatedAt),
})

/**
 * A run as its caller may see it. `RunDetail` carries the whole schema, every value, and every decision; `taskRuns` alone
 * leaves out the tasks restricted to others. So everything here starts from the visible `taskRuns`, and a restricted
 * task's fields, values, and decisions never leave the Worker, not even through a snippet of another task.
 */
function runView(run: RunDetail) {
  const definitions = new Map(run.schema.tasks.map(task => [task.key, task]))
  const permitted = run.taskRuns.flatMap(task => definitions.get(task.taskKey) ?? [])
  const values: RunValues = {}
  for (const task of permitted) {
    for (const widget of task.widgets) if (widget.kind === 'field') values[widget.key] = run.values[widget.key] ?? null
  }
  return {
    ...runSummary(run),
    timezone: run.timezone,
    tasks: run.taskRuns.filter(task => !task.isHidden && definitions.has(task.taskKey)).map(task => {
      const { content, subtasks, fields } = describeTask(definitions.get(task.taskKey)!, { values, linkedPages: run.linkedPages })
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
        fields: fields.filter(field => !run.hiddenFields.includes(field.key)).map(field => ({ ...describeField(field, run.lookupOptions[field.key]), value: values[field.key] ?? null })),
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
type RunView = ReturnType<typeof runView>

const workflowSummarySchema = {
  id: integer, title: text, description: text, scope: { type: 'string', enum: SCOPES }, folderId: nullable('integer'), ownerId: integer,
  publishedVersionNo: { ...nullable('integer'), description: 'Null while never published: it cannot be started.' }, updatedAt: time,
}
const pageProperties = {
  id: integer, title: text, scope: { type: 'string', enum: SCOPES }, folderId: nullable('integer'), ownerId: integer,
  status: text, versionNo: integer, nextReviewAt: time, updatedAt: time,
}
const dataSetProperties = {
  id: integer, name: text, description: text, rowCount: integer, updatedAt: time,
  columns: list(object({ key: text, label: text, type: text, required: boolean, options: list(text) }, ['key', 'label', 'type', 'required'])),
}

type WorkflowHead = { id: number; title: string; description: string; scope: LibraryScope; folderId: number | null; ownerId: number; publishedVersionNo: number | null; updatedAt: number }
const workflowSummary = (w: WorkflowHead) =>
  ({ id: w.id, title: w.title, description: w.description, scope: w.scope, folderId: w.folderId, ownerId: w.ownerId, publishedVersionNo: w.publishedVersionNo, updatedAt: iso(w.updatedAt) })

type PageHead = { id: number; title: string; scope: LibraryScope; folderId: number | null; ownerId: number; status: string; currentVersionNo: number; nextReviewAt: number | null; updatedAt: number }
const pageSummary = (p: PageHead) =>
  ({ id: p.id, title: p.title, scope: p.scope, folderId: p.folderId, ownerId: p.ownerId, status: p.status, versionNo: p.currentVersionNo, nextReviewAt: iso(p.nextReviewAt), updatedAt: iso(p.updatedAt) })

type DataSetHead = { id: number; name: string; description: string; rowCount: number; updatedAt: number; columns: { key: string; label: string; type: string; required?: boolean; options?: string[] }[] }
const dataSetSummary = (d: DataSetHead) => ({
  id: d.id, name: d.name, description: d.description, rowCount: d.rowCount, updatedAt: iso(d.updatedAt),
  columns: d.columns.map(({ key, label, type, required, options }) => ({ key, label, type, required: Boolean(required), ...(options ? { options } : {}) })),
})

type StandaloneHead = { id: number; title: string; status: string; dueAt: number | null; createdAt: number; completedAt: number | null }
const standaloneView = (s: StandaloneHead) =>
  ({ id: s.id, title: s.title, status: s.status, dueAt: iso(s.dueAt), createdAt: iso(s.createdAt), completedAt: iso(s.completedAt) })

/** Every tool of this file is made here: a guest is refused before `run`, whatever the tool does. */
const tool = <Args, Out>(definition: ToolDefinition<Args, Out>) => defineTool<Args, Out>({
  ...definition,
  async run(db, user, args, env) {
    const access = await db.alurkerjaMcpAccess(user.id)
    return access.ok ? definition.run(db, user, args, env) : refusal(access)
  },
})

/** The consent page's words for these tools (`ToolConsent`). */
export const consent: ToolConsent = {
  read: 'Membaca alur kerja, halaman SOP, Data Set, eksekusi, dan tugas yang bisa dibuka akun Anda.',
  write: 'Memulai eksekusi, mengisi dan menyelesaikan tugas, menyetujui atau menolak persetujuan, berkomentar, dan membuat tugas pribadi atas nama Anda.',
}

export default {
  // --- Read (mcp:read) ---

  'alurkerja.workflowList': tool({
    description: 'List the workflow templates (SOP checklists) you can open, with the folders that hold them. Optional text search on title and description. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ q: search('Only workflows whose title or description contains this text.'), scope: scopeField }, []),
    outputSchema: object({
      folders: list(object({ id: integer, parentId: nullable('integer'), scope: text, name: text })),
      workflows: list(object(workflowSummarySchema)),
    }),
    parse: parseLibraryArgs,
    run: async (db, user, { q, scope }) => reply(await db.alurkerjaListLibrary(user.id, { search: q, scope }), data => ({
      folders: data.folders.map(f => ({ id: f.id, parentId: f.parentId, scope: f.scope, name: f.name })),
      workflows: data.workflows.map(workflowSummary),
    })),
  }),

  'alurkerja.workflowGet': tool({
    description: 'Read one workflow template: its role slots, its tasks in order with instructions, sub-tasks, form fields and approval steps, and its show/hide rules. Shows the published version, or the draft when it was never published. Read it before alurkerja.runStart. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ id: id('Workflow ID (from alurkerja.workflowList).') }),
    outputSchema: object({
      ...workflowSummarySchema,
      source: { type: 'string', enum: ['published', 'draft'] },
      roleSlots: list(object({ key: text, label: text, defaultAssignee: { anyOf: [object({ type: text, id: integer }), { type: 'null' }] } })),
      tasks: list(object({
        key: text, title: text, kind: text, isStop: { ...boolean, description: 'Tasks below cannot be completed before this one.' }, roleSlotKey: nullable('string'),
        content: contentSchema, subtasks: list(object({ id: text, label: text })), fields: list(object(fieldProperties, FIELD_REQUIRED)),
        approval: { anyOf: [object({ mode: text, steps: list(object({ label: text, approvers: principals })) }), { type: 'null' }] },
      })),
      rules: { ...list({ type: 'object' }), description: 'Conditions on field values that show or hide fields and tasks.' },
    }),
    parse: parseId,
    run: async (db, user, args) => reply(await db.alurkerjaGetWorkflow(user.id, args.id), data => {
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
    }),
  }),

  'alurkerja.pageSearch': tool({
    description: 'Find the SOP pages (policy and procedure documents) you can open by title, without their text. Leave q out to list them all. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ q: search('Only pages whose title contains this text.'), scope: scopeField }, []),
    outputSchema: object({ pages: list(object(pageProperties)) }),
    parse: parseLibraryArgs,
    run: async (db, user, { q, scope }) => reply(await db.alurkerjaListPages(user.id, { search: q, scope }), data => ({ pages: data.pages.map(pageSummary) })),
  }),

  'alurkerja.pageGet': tool({
    description: 'Read one SOP page as plain text. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ id: id('Page ID (from alurkerja.pageSearch, or the pageId of a task).') }),
    outputSchema: object({ ...pageProperties, text }),
    parse: parseId,
    run: async (db, user, args) => reply(await db.alurkerjaGetPage(user.id, args.id), data => ({ ...pageSummary(data), text: plainTextOfRich(data.content) })),
  }),

  'alurkerja.dataSetList': tool({
    description: 'List the organization\'s Data Sets (reference tables) with their columns and row counts, without rows. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ dataSets: list(object(dataSetProperties)) }),
    parse: () => ({}),
    run: async (db, user) => reply(await db.alurkerjaListDataSets(user.id), data => ({ dataSets: data.dataSets.map(dataSetSummary) })),
  }),

  'alurkerja.dataSetQuery': tool<{ id: number; q?: string; limit?: number }, unknown>({
    description: 'Read rows of one Data Set in their stored order, optionally only those that contain a text in any column. "truncated" is true when more rows match than were returned: narrow q or raise limit. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({
      id: id('Data Set ID (from alurkerja.dataSetList).'),
      q: search('Only rows that contain this text.'),
      limit: { type: 'integer', minimum: 1, maximum: ROWS_MAX, description: `Most rows to return (default ${ROWS_DEFAULT}).` },
    }, ['id']),
    outputSchema: object({
      ...dataSetProperties,
      rows: list(object({ id: integer, data: { type: 'object', description: 'Cell values keyed by column key.' } })),
      truncated: boolean,
    }),
    parse: args => (isId((args as Raw).id) && optional(args as Raw, { q: v => isText(v, MAX_SEARCH_LENGTH), limit: v => inRange(v, ROWS_MAX) }) ? (args as { id: number }) : null),
    async run(db, user, { id, q, limit = ROWS_DEFAULT }) {
      return reply(await db.alurkerjaGetDataSet(user.id, id, { search: q, limit: limit + 1 }), data => ({
        ...dataSetSummary(data),
        rows: data.rows.slice(0, limit).map(row => ({ id: row.id, data: row.data })),
        truncated: data.rows.length > limit,
      }))
    },
  }),

  'alurkerja.runList': tool({
    description: 'List the workflow runs you can open (those you started or have a task in; every run for an admin), latest change first, with progress counts. Optional title search, filters and paging. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({
      q: search('Only runs whose title contains this text.'),
      status: { type: 'string', enum: RUN_STATUSES },
      workflowId: id('Only runs of this workflow.'),
      assignedToMe: { type: 'boolean', description: 'Only runs with a task assigned to you or one of your groups.' },
      page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Page number, starting at 1.' },
      size: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, description: `Runs per page (default ${DEFAULT_PAGE_SIZE}).` },
    }, []),
    outputSchema: object({ items: list(object(runSummaryProperties)), total: { ...integer, description: 'All runs that match, across pages.' } }),
    parse: parseRunListArgs,
    async run(db, user, { q = '', status, workflowId, assignedToMe, page = 1, size = DEFAULT_PAGE_SIZE }) {
      const state = { q: q.trim(), sort: '-updated_at', page, size, filters: { status: status ? [status] : [] } }
      return reply(await db.alurkerjaListReportRuns(user.id, state, { workflowId, assigned: assignedToMe ? 'me' : '' }), data => ({ items: data.items.map(runSummary), total: data.total }))
    },
  }),

  'alurkerja.runGet': tool<{ id: number }, RunView>({
    description: 'Read one run: the tasks you may see and that its rules currently show, each with instructions, sub-tasks, form fields and their values, assignees, status, and approval steps and decisions. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ id: runId }),
    outputSchema: runSchema,
    parse: parseId,
    run: async (db, user, args) => reply(await db.alurkerjaGetRun(user.id, args.id), runView),
  }),

  'alurkerja.myWork': tool<{ workflowId?: number }, unknown>({
    description: 'Your open work: pending tasks and approvals assigned to you or your groups in active runs, and your own personal tasks (done ones too). "bucket" says how each is due in the organization\'s timezone. Read-only.',
    kind: 'read',
    hints: { idempotent: true },
    inputSchema: object({ workflowId: id('Only run tasks of this workflow.') }, []),
    outputSchema: object({
      timezone: text,
      tasks: list(object({ id: integer, runId: integer, runTitle: text, workflowId: integer, workflowTitle: text, taskKey: text, title: text, kind: text, isStop: boolean, dueAt: time, bucket: text })),
      personalTasks: list(object({ ...standaloneProperties, bucket: text })),
    }),
    parse: args => (optional(args as Raw, { workflowId: isId }) ? (args as { workflowId?: number }) : null),
    run: async (db, user, { workflowId }) => reply(await db.alurkerjaMyWork(user.id, { workflowId }), data => ({
      timezone: data.timezone,
      tasks: data.taskRuns.map(task => ({
        id: task.id, runId: task.runId, runTitle: task.runTitle, workflowId: task.workflowId, workflowTitle: task.workflowTitle,
        taskKey: task.taskKey, title: task.title, kind: task.kind, isStop: task.isStop, dueAt: iso(task.dueAt), bucket: task.bucket,
      })),
      personalTasks: data.standaloneTasks.map(task => ({ ...standaloneView(task), bucket: task.bucket })),
    })),
  }),

  // --- Write (mcp:write) ---

  'alurkerja.runStart': tool<StartRunInput, RunView>({
    description: 'Start a run of a published workflow. Assigns its tasks and notifies the people they are assigned to. Not idempotent: calling twice starts two runs.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: object({
      workflowId: id('Workflow ID (from alurkerja.workflowList).'),
      title: { type: 'string', maxLength: 200, description: 'Title of the run; the workflow\'s title when left out.' },
      roleMap: {
        type: 'object',
        additionalProperties: object({ type: { type: 'string', enum: ['user', 'group'] }, id: { type: 'integer', minimum: 1 } }),
        description: 'Who fills each role slot, keyed by slot key. A slot left out keeps its default assignee.',
      },
      initialValues: fieldValues('Form values to start with.'),
    }, ['workflowId']),
    outputSchema: runSchema,
    parse: args => (optional(args as Raw, { title: v => typeof v === 'string', roleMap: isObject, initialValues: isObject }) ? parseStartRunInput(args) : null),
    run: async (db, user, args) => reply(await db.alurkerjaStartRun(user.id, args), runView),
  }),

  'alurkerja.taskComplete': tool<TaskArgs, RunView>({
    description: 'Mark a task of a run as completed, as you. Refused while a Stop Task above it is open or a required field is empty. Completing the last task completes the run. For an approval task use alurkerja.approvalDecide.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: object({ runId, taskKey }),
    outputSchema: runSchema,
    parse: parseTaskArgs,
    run: async (db, user, args) => reply(await db.alurkerjaCompleteTask(user.id, args.runId, args.taskKey), runView),
  }),

  'alurkerja.taskUpdateFields': tool<{ runId: number; input: UpdateRunValuesInput }, RunView>({
    description: 'Fill in form fields of a run, or tick sub-tasks of one of its tasks, without completing anything. Only the fields given change; their old values are overwritten. Values may show or hide other fields and tasks: read the returned run.',
    kind: 'write',
    hints: { destructive: false, idempotent: true },
    inputSchema: object({
      runId,
      values: fieldValues('New form values.'),
      subtasks: {
        ...object({ taskKey, done: { type: 'array', maxItems: 200, items: { type: 'string', maxLength: 140 }, description: 'IDs of every sub-task that is done: the list replaces the current one.' } }),
        description: 'Sub-tasks of one task.',
      },
    }, ['runId']),
    outputSchema: runSchema,
    parse: args => {
      const { runId, ...rest } = args as Raw
      const input = parseUpdateRunValuesInput(rest)
      return isId(runId) && input ? { runId, input } : null
    },
    run: async (db, user, args) => reply(await db.alurkerjaUpdateRunValues(user.id, args.runId, args.input), runView),
  }),

  'alurkerja.approvalDecide': tool<TaskArgs & { input: ApprovalDecisionInput }, RunView>({
    description: 'Approve or reject an approval task, recorded permanently under your name. Only an approver of the step that is waiting (or an admin) may decide. Rejecting needs a reason in note and may reopen an earlier task. Decide only what the user told you to decide.',
    kind: 'write',
    hints: { destructive: true, idempotent: false },
    inputSchema: object({
      runId, taskKey,
      decision: { type: 'string', enum: DECISIONS },
      note: { type: 'string', maxLength: NOTE_MAX, description: 'Note for the record. Required when rejecting.' },
    }, ['runId', 'taskKey', 'decision']),
    outputSchema: runSchema,
    parse: args => {
      const task = parseTaskArgs(args)
      const input = optional(args as Raw, { note: v => isText(v, NOTE_MAX) }) ? parseApprovalDecisionInput(args) : null
      return task && input ? { ...task, input } : null
    },
    run: async (db, user, args) => reply(await db.alurkerjaDecideApproval(user.id, args.runId, args.taskKey, args.input), runView),
  }),

  'alurkerja.commentAdd': tool<CommentInput, unknown>({
    description: 'Post a comment under your name on a run, a task of a run, or an SOP page. Everyone who can open it can read the comment, and the people involved are notified. Not idempotent.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: object({
      entityType: { type: 'string', enum: ENTITY_TYPES },
      entityId: id('Run ID, task run ID (the "id" of a task in alurkerja.runGet), or page ID.'),
      body: { type: 'string', minLength: 1, maxLength: 4000, description: 'Plain text.' },
    }),
    outputSchema: object({ id: integer, entityType: text, entityId: integer, authorName: text, body: text, createdAt: time }),
    parse: parseCommentInput,
    run: async (db, user, args) => reply(await db.alurkerjaAddComment(user.id, args), c =>
      ({ id: c.id, entityType: c.entityType, entityId: c.entityId, authorName: c.authorName, body: c.body, createdAt: iso(c.createdAt) })),
  }),

  'alurkerja.taskCreate': tool<StandaloneTaskInput, unknown>({
    description: 'Create a personal task in your own "Tugas Saya" list. Only you see it; it belongs to no run. Not idempotent.',
    kind: 'write',
    hints: { destructive: false, idempotent: false },
    inputSchema: object({
      title: { type: 'string', minLength: 1, maxLength: 200 },
      dueDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Due date, YYYY-MM-DD in the organization\'s timezone.' },
    }, ['title']),
    outputSchema: object(standaloneProperties),
    parse: args => {
      const input = parseStandaloneTaskInput(args)
      return input?.title ? input : null
    },
    run: async (db, user, args) => reply(await db.alurkerjaSaveStandaloneTask(user.id, args), standaloneView),
  }),
}

// Workflow runs, Stop Task enforcement, Conditional Logic AST, Task Permissions, Approvals, Dynamic Due Dates, and Tugas Saya.
// Runs inside the Durable Object (AlurkerjaDb); access is enforced here.

import { getSetting } from '@/features/settings/read'
import {
  canEditOrCompleteTask,
  canViewTask,
  loadProgress,
  loadRestricted,
  principalMatchesActor,
  restrictedParts,
  taskViewers,
  withoutRestricted,
} from './access'
import { expandPrincipalUserIds, logActivity, notifyUsers } from './activity'
import {
  isFieldEmpty,
  parseStoredSchema,
  validateFieldValue,
  type ApprovalDecisionInput,
  type ApprovalRecord,
  type ApprovalState,
  type FormFieldWidgetV1,
  type MyWorkPayload,
  type OrgMembership,
  type PrincipalRef,
  type RunDetail,
  type RunStatus,
  type RunSummary,
  type RunValues,
  type StandaloneTask,
  type StandaloneTaskInput,
  type StartRunInput,
  type TaskRunStatus,
  type TaskRunView,
  type UpdateRunValuesInput,
  type WorkflowSchemaV1,
  type WorkflowTaskV1,
} from './contract'
import { resolveLookupOptions } from './datasets'
import { computeDueAt, dueBucket, isoDateToAnchorMs, type DueDateRule } from './dates'
import { evaluateLogic } from './logic'
import { loadLinkedPages } from './pages'
import { emitChange } from './realtime'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

type RunRow = {
  id: number
  workflow_id: number
  workflow_title: string
  workflow_emoji: string
  version_id: number
  version_no: number
  schema_json: string
  title: string
  status: RunStatus
  started_by: number
  started_by_name: string
  due_at: number | null
  completed_at: number | null
  values_json: string
  role_map_json: string
  created_at: number
  updated_at: number
}

type TaskRunRow = {
  id: number
  run_id: number
  task_key: string
  position: number
  title: string
  kind: 'task' | 'approval'
  is_stop: number
  is_hidden: number
  status: TaskRunStatus
  due_at: number | null
  snoozed_until: number | null
  subtasks_done_json: string
  completed_by: number | null
  completed_at: number | null
  approval_json: string | null
}

type StandaloneRow = {
  id: number
  owner_id: number
  title: string
  due_at: number | null
  snoozed_until: number | null
  status: 'pending' | 'completed'
  created_at: number
  completed_at: number | null
}

function orgTimezone(sql: SqlStorage): string {
  return getSetting(sql, 'alurkerja.timezone') || 'Asia/Jakarta'
}

function parseJsonObject<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback
  } catch {
    return fallback
  }
}

function actorDisplayName(sql: SqlStorage, userId: number): string {
  const row = sql.exec<{ name: string }>(
    "SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE id = ?",
    userId,
  ).toArray()[0]
  return row?.name ?? `User #${userId}`
}

function filterValidPrincipals(sql: SqlStorage, refs: PrincipalRef[]): PrincipalRef[] {
  const userIds = [...new Set(refs.filter((r) => r.type === 'user').map((r) => r.id))]
  const groupIds = [...new Set(refs.filter((r) => r.type === 'group').map((r) => r.id))]

  const validUsers = new Set<number>()
  if (userIds.length) {
    const ph = userIds.map(() => '?').join(', ')
    for (const row of sql.exec<{ id: number }>(`SELECT id FROM users WHERE id IN (${ph})`, ...userIds).toArray()) {
      validUsers.add(row.id)
    }
  }
  const validGroups = new Set<number>()
  if (groupIds.length) {
    const ph = groupIds.map(() => '?').join(', ')
    for (const row of sql.exec<{ id: number }>(`SELECT id FROM ak_groups WHERE id IN (${ph})`, ...groupIds).toArray()) {
      validGroups.add(row.id)
    }
  }

  const seen = new Set<string>()
  const out: PrincipalRef[] = []
  for (const ref of refs) {
    const ok = ref.type === 'user' ? validUsers.has(ref.id) : validGroups.has(ref.id)
    const key = `${ref.type}:${ref.id}`
    if (ok && !seen.has(key)) {
      seen.add(key)
      out.push(ref)
    }
  }
  return out
}

function isAssignedToRun(sql: SqlStorage, actor: OrgMembership, runId: number): boolean {
  if (actor.groupIds.length === 0) {
    const found = sql.exec<{ ok: number }>(
      `SELECT 1 AS ok
       FROM ak_task_runs tr
       JOIN ak_task_assignees a ON a.task_run_id = tr.id
       WHERE tr.run_id = ? AND a.principal_type = 'user' AND a.principal_id = ?
       LIMIT 1`,
      runId,
      actor.userId,
    ).toArray()[0]
    return Boolean(found)
  }
  const ph = actor.groupIds.map(() => '?').join(', ')
  const found = sql.exec<{ ok: number }>(
    `SELECT 1 AS ok
     FROM ak_task_runs tr
     JOIN ak_task_assignees a ON a.task_run_id = tr.id
     WHERE tr.run_id = ?
       AND (
         (a.principal_type = 'user' AND a.principal_id = ?)
         OR (a.principal_type = 'group' AND a.principal_id IN (${ph}))
       )
     LIMIT 1`,
    runId,
    actor.userId,
    ...actor.groupIds,
  ).toArray()[0]
  return Boolean(found)
}

export function canAccessRun(sql: SqlStorage, actor: OrgMembership, run: { id: number; started_by: number }): boolean {
  if (actor.orgRole === 'admin') return true
  if (actor.orgRole !== 'guest' && run.started_by === actor.userId) return true
  return isAssignedToRun(sql, actor, run.id)
}

function queryRunRow(sql: SqlStorage, runId: number): RunRow | null {
  return (
    sql.exec<RunRow>(
      `SELECT r.id, r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
              r.version_id, v.version_no, v.schema_json, r.title, r.status,
              r.started_by, COALESCE(NULLIF(u.display_name, ''), u.username) AS started_by_name,
              r.due_at, r.completed_at, r.values_json, r.role_map_json, r.created_at, r.updated_at
       FROM ak_workflow_runs r
       JOIN ak_workflows w ON w.id = r.workflow_id
       JOIN ak_workflow_versions v ON v.id = r.version_id
       JOIN users u ON u.id = r.started_by
       WHERE r.id = ?`,
      runId,
    ).toArray()[0] ?? null
  )
}

function loadTaskRunsWithAssignees(sql: SqlStorage, runId: number): TaskRunView[] {
  const rows = sql.exec<TaskRunRow>(
    `SELECT id, run_id, task_key, position, title, kind, is_stop, is_hidden, status,
            due_at, snoozed_until, subtasks_done_json, completed_by, completed_at, approval_json
     FROM ak_task_runs
     WHERE run_id = ?
     ORDER BY position ASC, id ASC`,
    runId,
  ).toArray()

  if (!rows.length) return []

  const taskIds = rows.map((r) => r.id)
  const ph = taskIds.map(() => '?').join(', ')
  const assigneeRows = sql.exec<{ task_run_id: number; principal_type: 'user' | 'group'; principal_id: number }>(
    `SELECT task_run_id, principal_type, principal_id
     FROM ak_task_assignees
     WHERE task_run_id IN (${ph})
     ORDER BY principal_type ASC, principal_id ASC`,
    ...taskIds,
  ).toArray()

  const byTask = new Map<number, PrincipalRef[]>()
  for (const a of assigneeRows) {
    const list = byTask.get(a.task_run_id)
    const ref: PrincipalRef = { type: a.principal_type, id: a.principal_id }
    if (list) list.push(ref)
    else byTask.set(a.task_run_id, [ref])
  }

  return rows.map((r) => ({
    id: r.id,
    runId: r.run_id,
    taskKey: r.task_key,
    position: r.position,
    title: r.title,
    kind: r.kind,
    isStop: r.is_stop === 1,
    isHidden: r.is_hidden === 1,
    status: r.status,
    dueAt: r.due_at,
    snoozedUntil: r.snoozed_until,
    subtasksDone: parseJsonObject<string[]>(r.subtasks_done_json, []),
    completedBy: r.completed_by,
    completedAt: r.completed_at,
    assignees: byTask.get(r.id) ?? [],
    approvalState: parseJsonObject<ApprovalState | null>(r.approval_json, null),
  }))
}

/** Exported helper for `files.ts` to check task-level edit permissions cleanly. */
export const loadTaskRunsForFileCheck = loadTaskRunsWithAssignees

function loadApprovalHistory(sql: SqlStorage, runId: number): ApprovalRecord[] {
  const rows = sql.exec<{
    id: number
    task_run_id: number
    task_key: string
    run_id: number
    step_order: number
    actor_id: number
    actor_name: string
    decision: 'approved' | 'rejected'
    note: string
    created_at: number
  }>(
    `SELECT a.id, a.task_run_id, tr.task_key, a.run_id, a.step_order, a.actor_id,
            COALESCE(NULLIF(u.display_name, ''), u.username) AS actor_name,
            a.decision, a.note, a.created_at
     FROM ak_approvals a
     JOIN ak_task_runs tr ON tr.id = a.task_run_id
     JOIN users u ON u.id = a.actor_id
     WHERE a.run_id = ?
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT 200`,
    runId,
  ).toArray()

  return rows.map((r) => ({
    id: r.id,
    taskRunId: r.task_run_id,
    taskKey: r.task_key,
    runId: r.run_id,
    stepOrder: r.step_order,
    actorId: r.actor_id,
    actorName: r.actor_name,
    decision: r.decision,
    note: r.note,
    createdAt: r.created_at,
  }))
}

function buildInitialApprovalState(task: WorkflowTaskV1): ApprovalState | null {
  if (task.kind !== 'approval' || !task.approval) return null
  return {
    mode: task.approval.mode,
    currentStepIndex: 0,
    ...(task.approval.reopenTaskKey ? { reopenTaskKey: task.approval.reopenTaskKey } : {}),
    steps: task.approval.steps.map((s) => ({
      label: s.label,
      approvers: s.approvers,
      status: 'pending',
    })),
  }
}

function resolveRuleDueAt(
  rule: DueDateRule | null | undefined,
  ctx: { startedAt: number; values: RunValues; completedAtByTask: Map<string, number>; timezone: string },
): number | null {
  if (!rule) return null
  if (rule.anchor === 'run_start') {
    return computeDueAt(ctx.startedAt, rule, ctx.timezone)
  }
  if (rule.anchor === 'task_completed' && rule.anchorKey) {
    const anchorMs = ctx.completedAtByTask.get(rule.anchorKey)
    return anchorMs !== undefined ? computeDueAt(anchorMs, rule, ctx.timezone) : null
  }
  if (rule.anchor === 'date_field' && rule.anchorKey) {
    const raw = ctx.values[rule.anchorKey]
    if (typeof raw !== 'string') return null
    const anchorMs = isoDateToAnchorMs(raw, ctx.timezone)
    return anchorMs !== null ? computeDueAt(anchorMs, rule, ctx.timezone) : null
  }
  return null
}

/** Syncs `ak_task_runs.is_hidden` from Conditional Logic AST and updates run status if needed. */
export function syncVisibilityAndRunStatus(
  sql: SqlStorage,
  runId: number,
  currentRunStatus: RunStatus,
  schema: WorkflowSchemaV1,
  values: RunValues,
  now: number,
): void {
  const { hiddenTasks } = evaluateLogic(schema, values)
  for (const task of schema.tasks) {
    const hidden = hiddenTasks.has(task.key) ? 1 : 0
    sql.exec('UPDATE ak_task_runs SET is_hidden = ? WHERE run_id = ? AND task_key = ?', hidden, runId, task.key)
  }

  if (currentRunStatus === 'archived') return
  const remaining = sql.exec<{ c: number }>(
    `SELECT COUNT(*) AS c
     FROM ak_task_runs
     WHERE run_id = ? AND is_hidden = 0 AND status NOT IN ('completed', 'approved')`,
    runId,
  ).one().c

  if (remaining === 0 && currentRunStatus === 'active') {
    sql.exec(
      "UPDATE ak_workflow_runs SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?",
      now,
      now,
      runId,
    )
  } else if (remaining > 0 && currentRunStatus === 'completed') {
    sql.exec(
      "UPDATE ak_workflow_runs SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ?",
      now,
      runId,
    )
  }
}

/** A run as `actor` may see it: nothing of a task restricted to others is in the result. Every answer that carries a run is made here. */
function buildRunDetail(sql: SqlStorage, actor: OrgMembership, row: RunRow): RunDetail {
  const fullSchema = parseStoredSchema(row.schema_json)
  const allValues = parseJsonObject<RunValues>(row.values_json, {})
  // Rules are evaluated on everything, also for a caller who sees only part of it.
  const { hiddenFields } = evaluateLogic(fullSchema, allValues)
  const restricted = restrictedParts(actor, fullSchema)
  const schema = withoutRestricted(fullSchema, restricted)
  const slotKeys = new Set(schema.roleSlots.map((s) => s.key))
  const taskRuns = loadTaskRunsWithAssignees(sql, row.id)
    .filter((t) => !restricted.tasks.has(t.taskKey))
    .map((t) =>
      t.approvalState?.reopenTaskKey && restricted.tasks.has(t.approvalState.reopenTaskKey)
        ? { ...t, approvalState: { ...t.approvalState, reopenTaskKey: null } }
        : t,
    )
  const visible = taskRuns.filter((t) => !t.isHidden)
  const completedTasks = visible.filter((t) => t.status === 'completed' || t.status === 'approved').length

  const referencedPageIds: number[] = []
  const lookupOptions: Record<string, string[]> = {}
  for (const t of schema.tasks) {
    for (const w of t.widgets) {
      if (w.kind === 'content' && w.type === 'page') referencedPageIds.push(w.pageId)
      if (w.kind === 'field' && w.type === 'dropdown' && w.dataSetLookup) {
        lookupOptions[w.key] = resolveLookupOptions(sql, w.dataSetLookup.dataSetId, w.dataSetLookup.columnKey)
      }
    }
  }

  return {
    id: row.id,
    workflowId: row.workflow_id,
    workflowTitle: row.workflow_title,
    workflowEmoji: row.workflow_emoji,
    versionId: row.version_id,
    versionNo: row.version_no,
    title: row.title,
    status: row.status,
    startedBy: row.started_by,
    startedByName: row.started_by_name,
    dueAt: row.due_at,
    completedAt: row.completed_at,
    totalTasks: visible.length,
    completedTasks,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    schema,
    values: Object.fromEntries(Object.entries(allValues).filter(([key]) => !restricted.fields.has(key))),
    roleMap: Object.fromEntries(
      Object.entries(parseJsonObject<Record<string, PrincipalRef>>(row.role_map_json, {})).filter(([key]) => slotKeys.has(key)),
    ),
    taskRuns,
    approvals: loadApprovalHistory(sql, row.id).filter((a) => !restricted.tasks.has(a.taskKey)),
    hiddenFields: [...hiddenFields].filter((key) => !restricted.fields.has(key)),
    linkedPages: loadLinkedPages(sql, actor, referencedPageIds),
    lookupOptions,
    timezone: orgTimezone(sql),
  }
}

function validateFieldWithLookup(
  sql: SqlStorage,
  field: FormFieldWidgetV1,
  raw: unknown,
): ReturnType<typeof validateFieldValue> {
  const base = validateFieldValue(field, raw)
  if (!base.ok) return base
  if (field.type === 'dropdown' && field.dataSetLookup && typeof base.value === 'string' && base.value) {
    const allowed = resolveLookupOptions(sql, field.dataSetLookup.dataSetId, field.dataSetLookup.columnKey)
    if (!allowed.includes(base.value)) {
      return { ok: false, error: `Pilihan "${base.value}" tidak tersedia pada Data Set untuk "${field.label}".` }
    }
  }
  return base
}

function allFieldsByKey(schema: WorkflowSchemaV1): Map<string, { taskKey: string; field: FormFieldWidgetV1 }> {
  const map = new Map<string, { taskKey: string; field: FormFieldWidgetV1 }>()
  for (const task of schema.tasks) {
    for (const widget of task.widgets) {
      if (widget.kind === 'field') {
        map.set(widget.key, { taskKey: task.key, field: widget })
      }
    }
  }
  return map
}

function checkStopTasksAbove(taskRuns: TaskRunView[], targetPosition: number): string | null {
  for (const prev of taskRuns) {
    if (prev.position >= targetPosition) break
    if (prev.isHidden) continue
    if (prev.isStop && prev.status !== 'completed' && prev.status !== 'approved') {
      return 'Selesaikan tugas penghenti di atas terlebih dahulu.'
    }
  }
  return null
}

function recalcDownstreamDueDates(
  sql: SqlStorage,
  row: RunRow,
  schema: WorkflowSchemaV1,
  taskRuns: TaskRunView[],
  values: RunValues,
  completedTaskKey: string,
  now: number,
): void {
  const timezone = orgTimezone(sql)
  const completedAtByTask = new Map<string, number>()
  for (const t of taskRuns) {
    if (t.taskKey === completedTaskKey) completedAtByTask.set(t.taskKey, now)
    else if (t.completedAt !== null) completedAtByTask.set(t.taskKey, t.completedAt)
  }
  const dueCtx = { startedAt: row.created_at, values, completedAtByTask, timezone }

  for (const downstream of schema.tasks) {
    if (downstream.dueRule?.anchor === 'task_completed' && downstream.dueRule.anchorKey === completedTaskKey) {
      const tr = taskRuns.find((t) => t.taskKey === downstream.key)
      if (tr && tr.status === 'pending') {
        const nextDue = resolveRuleDueAt(downstream.dueRule, dueCtx)
        sql.exec('UPDATE ak_task_runs SET due_at = ? WHERE id = ?', nextDue, tr.id)
      }
    }
  }
}

export function startRun(sql: SqlStorage, actorId: number, input: StartRunInput, now = Date.now()): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }
  if (actor.orgRole === 'guest') {
    return { ok: false, status: 403, error: 'Tamu tidak dapat memulai eksekusi baru.' }
  }

  const wf = sql.exec<{
    id: number
    scope: 'org' | 'private'
    owner_id: number
    title: string
    published_version_id: number | null
    status: string
  }>(
    'SELECT id, scope, owner_id, title, published_version_id, status FROM ak_workflows WHERE id = ?',
    input.workflowId,
  ).toArray()[0]
  if (!wf) return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  if (wf.scope === 'private' && wf.owner_id !== actor.userId && actor.orgRole !== 'admin') {
    return { ok: false, status: 404, error: 'Alur kerja tidak ditemukan.' }
  }
  if (wf.published_version_id === null) {
    return { ok: false, status: 400, error: 'Terbitkan alur kerja terlebih dahulu sebelum dijalankan.' }
  }

  const version = sql.exec<{ id: number; schema_json: string }>(
    'SELECT id, schema_json FROM ak_workflow_versions WHERE id = ?',
    wf.published_version_id,
  ).toArray()[0]
  if (!version) {
    return { ok: false, status: 400, error: 'Terbitkan alur kerja terlebih dahulu sebelum dijalankan.' }
  }

  const schema = parseStoredSchema(version.schema_json)
  const timezone = orgTimezone(sql)

  // Build role map (template defaults + caller overrides, filtered to existing users/groups)
  const rawRoleMap: Record<string, PrincipalRef> = {}
  for (const slot of schema.roleSlots) {
    const candidate = input.roleMap[slot.key] ?? slot.defaultAssignee ?? null
    if (candidate) {
      const valid = filterValidPrincipals(sql, [candidate])
      if (valid[0]) rawRoleMap[slot.key] = valid[0]
    }
  }

  // Populate default values + validate optional initialValues
  const values: RunValues = {}
  const fieldIndex = allFieldsByKey(schema)
  for (const [key, { field }] of fieldIndex) {
    if (field.defaultValue !== undefined && field.defaultValue !== '') {
      const checked = validateFieldValue(field, field.defaultValue)
      if (checked.ok && checked.value !== null) values[key] = checked.value
    }
  }
  if (input.initialValues) {
    const restricted = restrictedParts(actor, schema)
    for (const [key, raw] of Object.entries(input.initialValues)) {
      const entry = fieldIndex.get(key)
      if (!entry) continue
      if (restricted.fields.has(key)) {
        return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengubah field pada tugas ini.' }
      }
      const checked = validateFieldWithLookup(sql, entry.field, raw)
      if (!checked.ok) return { ok: false, status: 400, error: checked.error }
      values[key] = checked.value
    }
  }

  const { hiddenTasks } = evaluateLogic(schema, values)
  const dueCtx = { startedAt: now, values, completedAtByTask: new Map<string, number>(), timezone }
  const runDueAt = resolveRuleDueAt(schema.runDueRule, dueCtx)
  const runTitle = input.title.trim() || `${wf.title}`

  const insertedRun = sql.exec<{ id: number }>(
    `INSERT INTO ak_workflow_runs
      (workflow_id, version_id, title, status, started_by, due_at, values_json, role_map_json, created_at, updated_at)
     VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)
     RETURNING id`,
    wf.id,
    version.id,
    runTitle,
    actorId,
    runDueAt,
    JSON.stringify(values),
    JSON.stringify(rawRoleMap),
    now,
    now,
  ).one()

  const runId = insertedRun.id

  const allAssignedRefs: PrincipalRef[] = []
  schema.tasks.forEach((task, index) => {
    const taskDueAt = resolveRuleDueAt(task.dueRule, dueCtx)
    const approvalState = buildInitialApprovalState(task)
    const insertedTask = sql.exec<{ id: number }>(
      `INSERT INTO ak_task_runs
        (run_id, task_key, position, title, kind, is_stop, is_hidden, status, due_at, subtasks_done_json, approval_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, '[]', ?)
       RETURNING id`,
      runId,
      task.key,
      index + 1,
      task.title,
      task.kind,
      task.isStop ? 1 : 0,
      hiddenTasks.has(task.key) ? 1 : 0,
      taskDueAt,
      approvalState ? JSON.stringify(approvalState) : null,
    ).one()

    let assignees: PrincipalRef[] = []
    if (task.kind === 'approval' && task.approval) {
      assignees = filterValidPrincipals(
        sql,
        task.approval.steps.flatMap((s) => s.approvers),
      )
    } else if (task.roleSlotKey && rawRoleMap[task.roleSlotKey]) {
      assignees = [rawRoleMap[task.roleSlotKey]!]
    } else if (task.defaultAssignees && task.defaultAssignees.length) {
      assignees = filterValidPrincipals(sql, task.defaultAssignees)
    }
    if (!assignees.length) {
      assignees = [{ type: 'user', id: actorId }]
    }

    for (const ref of assignees) {
      allAssignedRefs.push(ref)
      sql.exec(
        'INSERT OR IGNORE INTO ak_task_assignees (task_run_id, principal_type, principal_id) VALUES (?, ?, ?)',
        insertedTask.id,
        ref.type,
        ref.id,
      )
    }
  })

  notifyUsers(
    sql,
    expandPrincipalUserIds(sql, allAssignedRefs),
    'task_assigned',
    `Anda ditugaskan pada eksekusi "${runTitle}"`,
    `/app/runs/${runId}`,
    actorId,
    now,
  )
  logActivity(sql, actorId, 'run.started', 'run', runId, `Memulai eksekusi "${runTitle}"`, { workflowId: wf.id }, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function listRuns(
  sql: SqlStorage,
  actorId: number,
  options?: { status?: RunStatus; workflowId?: number; mine?: boolean },
): Result<RunSummary[]> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Tidak ditemukan.' }

  const rows = sql.exec<RunRow>(
    `SELECT r.id, r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
            r.version_id, v.version_no, v.schema_json, r.title, r.status,
            r.started_by, COALESCE(NULLIF(u.display_name, ''), u.username) AS started_by_name,
            r.due_at, r.completed_at, r.values_json, r.role_map_json, r.created_at, r.updated_at
     FROM ak_workflow_runs r
     JOIN ak_workflows w ON w.id = r.workflow_id
     JOIN ak_workflow_versions v ON v.id = r.version_id
     JOIN users u ON u.id = r.started_by
     WHERE (? IS NULL OR r.status = ?)
       AND (? IS NULL OR r.workflow_id = ?)
     ORDER BY r.updated_at DESC, r.id DESC
     LIMIT 200`,
    options?.status ?? null,
    options?.status ?? null,
    options?.workflowId ?? null,
    options?.workflowId ?? null,
  ).toArray()

  const visibleRows = rows.filter((r) => {
    if (options?.mine) return isAssignedToRun(sql, actor, r.id)
    return canAccessRun(sql, actor, r)
  })

  const progress = loadProgress(sql, visibleRows, loadRestricted(sql, actor, visibleRows.map((r) => r.version_id)))

  return {
    ok: true,
    data: visibleRows.map((r) => {
      const c = progress.get(r.id)
      return {
        id: r.id,
        workflowId: r.workflow_id,
        workflowTitle: r.workflow_title,
        workflowEmoji: r.workflow_emoji,
        versionId: r.version_id,
        versionNo: r.version_no,
        title: r.title,
        status: r.status,
        startedBy: r.started_by,
        startedByName: r.started_by_name,
        dueAt: r.due_at,
        completedAt: r.completed_at,
        totalTasks: c?.total ?? 0,
        completedTasks: c?.done ?? 0,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }
    }),
  }
}

export function getRun(sql: SqlStorage, actorId: number, runId: number): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }
  return { ok: true, data: buildRunDetail(sql, actor, row) }
}

export function updateRunValues(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  input: UpdateRunValuesInput,
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }

  const schema = parseStoredSchema(row.schema_json)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId)
  const taskRunByKey = new Map(taskRuns.map((t) => [t.taskKey, t]))
  const taskDefByKey = new Map(schema.tasks.map((t) => [t.key, t]))
  const fieldIndex = allFieldsByKey(schema)
  const currentValues = parseJsonObject<RunValues>(row.values_json, {})
  const updatedDateFields = new Set<string>()

  if (input.values) {
    for (const [key, raw] of Object.entries(input.values)) {
      const entry = fieldIndex.get(key)
      if (!entry) return { ok: false, status: 400, error: `Field "${key}" tidak ditemukan pada versi ini.` }
      const targetTask = taskRunByKey.get(entry.taskKey)
      const taskDef = taskDefByKey.get(entry.taskKey)
      if (!targetTask || !taskDef) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
      if (!canEditOrCompleteTask(actor, taskDef, targetTask)) {
        return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengubah field pada tugas ini.' }
      }
      const checked = validateFieldWithLookup(sql, entry.field, raw)
      if (!checked.ok) return { ok: false, status: 400, error: checked.error }
      currentValues[key] = checked.value
      if (entry.field.type === 'date') updatedDateFields.add(key)
    }
  }

  if (input.subtasks) {
    const targetTask = taskRunByKey.get(input.subtasks.taskKey)
    const taskDef = taskDefByKey.get(input.subtasks.taskKey)
    if (!targetTask || !taskDef || !canViewTask(actor, taskDef)) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
    if (!canEditOrCompleteTask(actor, taskDef, targetTask)) {
      return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengubah sub-tugas ini.' }
    }
    sql.exec(
      'UPDATE ak_task_runs SET subtasks_done_json = ? WHERE id = ?',
      JSON.stringify(input.subtasks.done),
      targetTask.id,
    )
  }

  const timezone = orgTimezone(sql)
  let nextRunDueAt = row.due_at

  if (updatedDateFields.size > 0) {
    const completedAtByTask = new Map<string, number>()
    for (const t of taskRuns) {
      if (t.completedAt !== null) completedAtByTask.set(t.taskKey, t.completedAt)
    }
    const dueCtx = { startedAt: row.created_at, values: currentValues, completedAtByTask, timezone }

    if (schema.runDueRule?.anchor === 'date_field' && schema.runDueRule.anchorKey && updatedDateFields.has(schema.runDueRule.anchorKey)) {
      nextRunDueAt = resolveRuleDueAt(schema.runDueRule, dueCtx)
    }

    for (const taskDef of schema.tasks) {
      if (taskDef.dueRule?.anchor === 'date_field' && taskDef.dueRule.anchorKey && updatedDateFields.has(taskDef.dueRule.anchorKey)) {
        const tr = taskRunByKey.get(taskDef.key)
        if (tr && tr.status === 'pending') {
          const nextDue = resolveRuleDueAt(taskDef.dueRule, dueCtx)
          sql.exec('UPDATE ak_task_runs SET due_at = ? WHERE id = ?', nextDue, tr.id)
        }
      }
    }
  }

  sql.exec(
    'UPDATE ak_workflow_runs SET values_json = ?, due_at = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(currentValues),
    nextRunDueAt,
    now,
    runId,
  )

  syncVisibilityAndRunStatus(sql, runId, row.status, schema, currentValues, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function completeTask(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  taskKey: string,
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }

  const schema = parseStoredSchema(row.schema_json)
  const values = parseJsonObject<RunValues>(row.values_json, {})
  const { hiddenFields, hiddenTasks } = evaluateLogic(schema, values)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId).map((t) => ({ ...t, isHidden: hiddenTasks.has(t.taskKey) }))
  const target = taskRuns.find((t) => t.taskKey === taskKey)
  const taskDef = schema.tasks.find((t) => t.key === taskKey)
  if (!target || !taskDef || !canViewTask(actor, taskDef)) {
    return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
  }
  if (target.kind === 'approval') {
    return { ok: false, status: 400, error: 'Gunakan tombol Setujui atau Tolak untuk tugas persetujuan.' }
  }
  if (!canEditOrCompleteTask(actor, taskDef, target)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin untuk mengubah tugas ini.' }
  }

  const stopError = checkStopTasksAbove(taskRuns, target.position)
  if (stopError) return { ok: false, status: 400, error: stopError }

  // Required fields validation (skip hidden fields!)
  for (const widget of taskDef.widgets) {
    if (widget.kind === 'field' && widget.required && !hiddenFields.has(widget.key) && isFieldEmpty(values[widget.key])) {
      return { ok: false, status: 400, error: 'Isi semua field wajib sebelum menyelesaikan tugas.' }
    }
  }

  sql.exec(
    "UPDATE ak_task_runs SET status = 'completed', completed_by = ?, completed_at = ? WHERE id = ?",
    actorId,
    now,
    target.id,
  )

  // If any rejected approval task had `reopenTaskKey === taskKey`, reset that approval to pending for re-review
  for (const other of taskRuns) {
    if (other.kind === 'approval' && other.status === 'rejected' && other.approvalState?.reopenTaskKey === taskKey) {
      const otherDef = schema.tasks.find((t) => t.key === other.taskKey)
      const resetState = otherDef ? buildInitialApprovalState(otherDef) : null
      if (resetState) {
        sql.exec(
          "UPDATE ak_task_runs SET status = 'pending', completed_by = NULL, completed_at = NULL, approval_json = ? WHERE id = ?",
          JSON.stringify(resetState),
          other.id,
        )
      }
    }
  }

  recalcDownstreamDueDates(sql, row, schema, taskRuns, values, taskKey, now)
  syncVisibilityAndRunStatus(sql, runId, row.status, schema, values, now)
  logActivity(sql, actorId, 'task.completed', 'task_run', target.id, `Menyelesaikan tugas "${target.title}" pada "${row.title}"`, { runId, taskKey }, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function decideApproval(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  taskKey: string,
  input: ApprovalDecisionInput,
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }

  const schema = parseStoredSchema(row.schema_json)
  const values = parseJsonObject<RunValues>(row.values_json, {})
  const { hiddenTasks } = evaluateLogic(schema, values)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId).map((t) => ({ ...t, isHidden: hiddenTasks.has(t.taskKey) }))
  const target = taskRuns.find((t) => t.taskKey === taskKey)
  const taskDef = schema.tasks.find((t) => t.key === taskKey)
  if (!target || !taskDef || target.kind !== 'approval' || !canViewTask(actor, taskDef)) {
    return { ok: false, status: 404, error: 'Tugas persetujuan tidak ditemukan.' }
  }

  const stopError = checkStopTasksAbove(taskRuns, target.position)
  if (stopError) return { ok: false, status: 400, error: stopError }

  if (input.decision === 'rejected' && !input.note.trim()) {
    return { ok: false, status: 400, error: 'Cantumkan alasan penolakan.' }
  }

  const state = target.approvalState ?? buildInitialApprovalState(taskDef)
  if (!state || state.steps.length === 0) {
    return { ok: false, status: 400, error: 'Konfigurasi persetujuan tidak valid.' }
  }
  if (target.status === 'approved') {
    return { ok: false, status: 400, error: 'Tugas ini sudah disetujui.' }
  }
  if (target.status === 'rejected') {
    return { ok: false, status: 400, error: 'Persetujuan berstatus ditolak. Ajukan ulang terlebih dahulu.' }
  }

  // Find which step the actor may decide on
  let stepIndex = -1
  if (state.mode === 'parallel') {
    stepIndex = state.steps.findIndex(
      (s) => s.status === 'pending' && (actor.orgRole === 'admin' || principalMatchesActor(actor, s.approvers)),
    )
  } else {
    const active = state.steps[state.currentStepIndex]
    if (active && active.status === 'pending' && (actor.orgRole === 'admin' || principalMatchesActor(actor, active.approvers))) {
      stepIndex = state.currentStepIndex
    }
  }

  if (stepIndex < 0) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki akses untuk menyetujui tugas ini.' }
  }

  const actorName = actorDisplayName(sql, actorId)
  const step = state.steps[stepIndex]!
  step.status = input.decision
  step.decidedBy = actorId
  step.decidedByName = actorName
  step.decidedAt = now
  step.note = input.note

  // Append immutable audit row
  sql.exec(
    `INSERT INTO ak_approvals (task_run_id, run_id, step_order, actor_id, decision, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    target.id,
    runId,
    stepIndex + 1,
    actorId,
    input.decision,
    input.note,
    now,
  )

  if (input.decision === 'rejected') {
    sql.exec(
      "UPDATE ak_task_runs SET status = 'rejected', completed_by = ?, completed_at = ?, approval_json = ? WHERE id = ?",
      actorId,
      now,
      JSON.stringify(state),
      target.id,
    )
    // Optionally reopen configured upstream task so the team can fix and resubmit
    if (state.reopenTaskKey) {
      sql.exec(
        "UPDATE ak_task_runs SET status = 'pending', completed_by = NULL, completed_at = NULL WHERE run_id = ? AND task_key = ?",
        runId,
        state.reopenTaskKey,
      )
    }
    sql.exec(
      "UPDATE ak_workflow_runs SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ?",
      now,
      runId,
    )
  } else {
    const allApproved = state.steps.every((s) => s.status === 'approved')
    if (state.mode === 'sequential' && !allApproved) {
      const nextPending = state.steps.findIndex((s) => s.status === 'pending')
      state.currentStepIndex = nextPending >= 0 ? nextPending : state.steps.length - 1
    }

    if (allApproved) {
      sql.exec(
        "UPDATE ak_task_runs SET status = 'approved', completed_by = ?, completed_at = ?, approval_json = ? WHERE id = ?",
        actorId,
        now,
        JSON.stringify(state),
        target.id,
      )
      recalcDownstreamDueDates(sql, row, schema, taskRuns, values, taskKey, now)
    } else {
      sql.exec(
        'UPDATE ak_task_runs SET approval_json = ? WHERE id = ?',
        JSON.stringify(state),
        target.id,
      )
      sql.exec('UPDATE ak_workflow_runs SET updated_at = ? WHERE id = ?', now, runId)
    }
    syncVisibilityAndRunStatus(sql, runId, row.status, schema, values, now)
  }

  notifyUsers(
    sql,
    taskViewers(sql, [row.started_by], taskDef),
    input.decision === 'approved' ? 'approval_approved' : 'approval_rejected',
    `${actorName} ${input.decision === 'approved' ? 'menyetujui' : 'menolak'} "${target.title}" pada "${row.title}"`,
    `/app/runs/${runId}?task=${encodeURIComponent(taskKey)}`,
    actorId,
    now,
  )
  logActivity(
    sql,
    actorId,
    input.decision === 'approved' ? 'approval.approved' : 'approval.rejected',
    'approval',
    target.id,
    `${input.decision === 'approved' ? 'Menyetujui' : 'Menolak'} "${target.title}" pada "${row.title}"`,
    { runId, taskKey, stepOrder: stepIndex + 1 },
    now,
  )
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function resetApproval(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  taskKey: string,
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }
  if (actor.orgRole === 'guest' || (actor.orgRole === 'user' && row.started_by !== actor.userId)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengajukan ulang persetujuan ini.' }
  }

  const schema = parseStoredSchema(row.schema_json)
  const taskDef = schema.tasks.find((t) => t.key === taskKey)
  const target = sql.exec<{ id: number; kind: string }>(
    'SELECT id, kind FROM ak_task_runs WHERE run_id = ? AND task_key = ?',
    runId,
    taskKey,
  ).toArray()[0]
  if (!target || !taskDef || target.kind !== 'approval' || !canViewTask(actor, taskDef)) {
    return { ok: false, status: 404, error: 'Tugas persetujuan tidak ditemukan.' }
  }

  const fresh = buildInitialApprovalState(taskDef)
  sql.exec(
    "UPDATE ak_task_runs SET status = 'pending', completed_by = NULL, completed_at = NULL, approval_json = ? WHERE id = ?",
    fresh ? JSON.stringify(fresh) : null,
    target.id,
  )
  sql.exec(
    "UPDATE ak_workflow_runs SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ?",
    now,
    runId,
  )
  logActivity(sql, actorId, 'approval.reset', 'approval', target.id, `Mengajukan ulang persetujuan "${taskDef.title}" pada "${row.title}"`, { runId, taskKey }, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function reopenTask(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  taskKey: string,
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }

  const schema = parseStoredSchema(row.schema_json)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId)
  const target = taskRuns.find((t) => t.taskKey === taskKey)
  const taskDef = schema.tasks.find((t) => t.key === taskKey)
  if (!target || !taskDef || !canViewTask(actor, taskDef)) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }

  if (!canEditOrCompleteTask(actor, taskDef, target)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin untuk mengubah tugas ini.' }
  }

  sql.exec(
    "UPDATE ak_task_runs SET status = 'pending', completed_by = NULL, completed_at = NULL WHERE id = ?",
    target.id,
  )

  if (row.status === 'completed') {
    sql.exec(
      "UPDATE ak_workflow_runs SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ?",
      now,
      runId,
    )
  } else {
    sql.exec('UPDATE ak_workflow_runs SET updated_at = ? WHERE id = ?', now, runId)
  }
  logActivity(sql, actorId, 'task.reopened', 'task_run', target.id, `Membuka kembali tugas "${target.title}" pada "${row.title}"`, { runId, taskKey }, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function reassignTask(
  sql: SqlStorage,
  actorId: number,
  runId: number,
  taskKey: string,
  assignees: PrincipalRef[],
  now = Date.now(),
): Result<RunDetail> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const row = queryRunRow(sql, runId)
  if (!row || !canAccessRun(sql, actor, row)) {
    return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  }
  if (actor.orgRole === 'guest' || (actor.orgRole === 'user' && row.started_by !== actor.userId)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengubah penanggung jawab tugas ini.' }
  }

  const target = sql.exec<{ id: number }>(
    'SELECT id FROM ak_task_runs WHERE run_id = ? AND task_key = ?',
    runId,
    taskKey,
  ).toArray()[0]
  const taskDef = parseStoredSchema(row.schema_json).tasks.find((t) => t.key === taskKey)
  if (!target || !canViewTask(actor, taskDef)) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }

  const valid = filterValidPrincipals(sql, assignees)
  sql.exec('DELETE FROM ak_task_assignees WHERE task_run_id = ?', target.id)
  for (const ref of valid) {
    sql.exec(
      'INSERT OR IGNORE INTO ak_task_assignees (task_run_id, principal_type, principal_id) VALUES (?, ?, ?)',
      target.id,
      ref.type,
      ref.id,
    )
  }
  sql.exec('UPDATE ak_workflow_runs SET updated_at = ? WHERE id = ?', now, runId)
  notifyUsers(
    sql,
    taskViewers(sql, expandPrincipalUserIds(sql, valid), taskDef),
    'task_assigned',
    `Anda ditugaskan pada tugas di eksekusi "${row.title}"`,
    `/app/runs/${runId}?task=${encodeURIComponent(taskKey)}`,
    actorId,
    now,
  )
  logActivity(sql, actorId, 'task.reassigned', 'task_run', target.id, `Mengubah penanggung jawab tugas pada "${row.title}"`, { runId, taskKey }, now)
  emitChange(sql, { t: 'run', runId })

  return { ok: true, data: buildRunDetail(sql, actor, queryRunRow(sql, runId)!) }
}

export function myWork(
  sql: SqlStorage,
  actorId: number,
  options?: { workflowId?: number },
  now = Date.now(),
): Result<MyWorkPayload> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }
  const timezone = orgTimezone(sql)

  type AssignedRow = {
    id: number
    run_id: number
    run_title: string
    workflow_id: number
    workflow_title: string
    workflow_emoji: string
    version_id: number
    task_key: string
    title: string
    kind: 'task' | 'approval'
    is_stop: number
    status: TaskRunStatus
    due_at: number | null
  }

  let taskRunRows: AssignedRow[]
  if (actor.groupIds.length === 0) {
    taskRunRows = sql.exec<AssignedRow>(
      `SELECT DISTINCT tr.id, tr.run_id, r.title AS run_title,
              r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
              r.version_id, tr.task_key, tr.title, tr.kind, tr.is_stop, tr.status, tr.due_at
       FROM ak_task_assignees a
       JOIN ak_task_runs tr ON tr.id = a.task_run_id
       JOIN ak_workflow_runs r ON r.id = tr.run_id
       JOIN ak_workflows w ON w.id = r.workflow_id
       WHERE a.principal_type = 'user' AND a.principal_id = ?
         AND r.status = 'active'
         AND tr.is_hidden = 0
         AND tr.status = 'pending'
         AND (? IS NULL OR r.workflow_id = ?)
       ORDER BY (tr.due_at IS NULL) ASC, tr.due_at ASC, tr.id ASC
       LIMIT 200`,
      actor.userId,
      options?.workflowId ?? null,
      options?.workflowId ?? null,
    ).toArray()
  } else {
    const ph = actor.groupIds.map(() => '?').join(', ')
    taskRunRows = sql.exec<AssignedRow>(
      `SELECT DISTINCT tr.id, tr.run_id, r.title AS run_title,
              r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
              r.version_id, tr.task_key, tr.title, tr.kind, tr.is_stop, tr.status, tr.due_at
       FROM ak_task_assignees a
       JOIN ak_task_runs tr ON tr.id = a.task_run_id
       JOIN ak_workflow_runs r ON r.id = tr.run_id
       JOIN ak_workflows w ON w.id = r.workflow_id
       WHERE (
           (a.principal_type = 'user' AND a.principal_id = ?)
           OR (a.principal_type = 'group' AND a.principal_id IN (${ph}))
         )
         AND r.status = 'active'
         AND tr.is_hidden = 0
         AND tr.status = 'pending'
         AND (? IS NULL OR r.workflow_id = ?)
       ORDER BY (tr.due_at IS NULL) ASC, tr.due_at ASC, tr.id ASC
       LIMIT 200`,
      actor.userId,
      ...actor.groupIds,
      options?.workflowId ?? null,
      options?.workflowId ?? null,
    ).toArray()
  }

  // Someone may be assigned to a task they may not see (it is restricted to others): it is no work of theirs.
  const restricted = loadRestricted(sql, actor, taskRunRows.map((r) => r.version_id))
  const visibleRows = taskRunRows.filter((r) => !restricted.get(r.version_id)?.tasks.has(r.task_key))

  const standaloneRows = sql.exec<StandaloneRow>(
    `SELECT id, owner_id, title, due_at, snoozed_until, status, created_at, completed_at
     FROM ak_standalone_tasks
     WHERE owner_id = ?
     ORDER BY (status = 'completed') ASC, (due_at IS NULL) ASC, due_at ASC, id DESC
     LIMIT 200`,
    actor.userId,
  ).toArray()

  return {
    ok: true,
    data: {
      timezone,
      orgRole: actor.orgRole,
      taskRuns: visibleRows.map((r) => ({
        id: r.id,
        runId: r.run_id,
        runTitle: r.run_title,
        workflowId: r.workflow_id,
        workflowTitle: r.workflow_title,
        workflowEmoji: r.workflow_emoji,
        taskKey: r.task_key,
        title: r.title,
        kind: r.kind,
        isStop: r.is_stop === 1,
        status: r.status,
        dueAt: r.due_at,
        bucket: dueBucket(r.due_at, now, timezone),
      })),
      standaloneTasks: standaloneRows.map((s) => ({
        id: s.id,
        ownerId: s.owner_id,
        title: s.title,
        dueAt: s.due_at,
        snoozedUntil: s.snoozed_until,
        status: s.status,
        createdAt: s.created_at,
        completedAt: s.completed_at,
        bucket: dueBucket(s.due_at, now, timezone),
      })),
    },
  }
}

export function saveStandaloneTask(
  sql: SqlStorage,
  actorId: number,
  input: StandaloneTaskInput,
  id?: number,
  now = Date.now(),
): Result<StandaloneTask> {
  const actor = getMembership(sql, actorId)
  if (!actor) return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' }
  if (actor.orgRole === 'guest') {
    return { ok: false, status: 403, error: 'Tamu tidak dapat membuat tugas pribadi.' }
  }
  const timezone = orgTimezone(sql)

  const resolveDue = (dueDate: string | null | undefined, fallback: number | null): number | null => {
    if (dueDate === undefined) return fallback
    if (dueDate === null) return null
    return isoDateToAnchorMs(dueDate, timezone)
  }

  if (id === undefined) {
    if (!input.title) return { ok: false, status: 400, error: 'Judul tugas wajib diisi.' }
    const dueAt = resolveDue(input.dueDate, null)
    const row = sql.exec<StandaloneRow>(
      `INSERT INTO ak_standalone_tasks (owner_id, title, due_at, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)
       RETURNING id, owner_id, title, due_at, snoozed_until, status, created_at, completed_at`,
      actorId,
      input.title,
      dueAt,
      now,
    ).one()
    return {
      ok: true,
      data: {
        id: row.id,
        ownerId: row.owner_id,
        title: row.title,
        dueAt: row.due_at,
        snoozedUntil: row.snoozed_until,
        status: row.status,
        createdAt: row.created_at,
        completedAt: row.completed_at,
      },
    }
  }

  const existing = sql.exec<StandaloneRow>(
    'SELECT id, owner_id, title, due_at, snoozed_until, status, created_at, completed_at FROM ak_standalone_tasks WHERE id = ?',
    id,
  ).toArray()[0]
  if (!existing || existing.owner_id !== actorId) {
    return { ok: false, status: 404, error: 'Tugas pribadi tidak ditemukan.' }
  }

  const nextTitle = input.title ?? existing.title
  const nextDueAt = resolveDue(input.dueDate, existing.due_at)
  const nextStatus = input.status ?? existing.status
  const nextCompletedAt =
    nextStatus === 'completed'
      ? (existing.completed_at ?? now)
      : null

  const row = sql.exec<StandaloneRow>(
    `UPDATE ak_standalone_tasks
     SET title = ?, due_at = ?, status = ?, completed_at = ?
     WHERE id = ?
     RETURNING id, owner_id, title, due_at, snoozed_until, status, created_at, completed_at`,
    nextTitle,
    nextDueAt,
    nextStatus,
    nextCompletedAt,
    id,
  ).one()

  return {
    ok: true,
    data: {
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      dueAt: row.due_at,
      snoozedUntil: row.snoozed_until,
      status: row.status,
      createdAt: row.created_at,
      completedAt: row.completed_at,
    },
  }
}

export function deleteStandaloneTask(sql: SqlStorage, actorId: number, id: number): Result<{ deleted: true }> {
  const existing = sql.exec<{ id: number; owner_id: number }>(
    'SELECT id, owner_id FROM ak_standalone_tasks WHERE id = ?',
    id,
  ).toArray()[0]
  if (!existing || existing.owner_id !== actorId) {
    return { ok: false, status: 404, error: 'Tugas pribadi tidak ditemukan.' }
  }
  sql.exec('DELETE FROM ak_standalone_tasks WHERE id = ?', id)
  return { ok: true, data: { deleted: true } }
}

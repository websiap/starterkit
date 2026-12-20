// Workflow runs, Stop Task enforcement, dynamic due dates, relational assignees, and Tugas Saya (My Work).
// Runs inside the Durable Object (AlurkerjaDb); access is enforced here.

import { getSetting } from '@/features/settings/read'
import {
  EMPTY_WORKFLOW_SCHEMA,
  isFieldEmpty,
  parseWorkflowSchema,
  validateFieldValue,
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
} from './contract'
import { computeDueAt, dueBucket, isoDateToAnchorMs, type DueDateRule } from './dates'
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

function parseSchema(raw: string): WorkflowSchemaV1 {
  try {
    const res = parseWorkflowSchema(JSON.parse(raw))
    return res.ok ? res.schema : EMPTY_WORKFLOW_SCHEMA
  } catch {
    return EMPTY_WORKFLOW_SCHEMA
  }
}

function parseJsonObject<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback
  } catch {
    return fallback
  }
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

function principalMatchesActor(actor: OrgMembership, assignees: PrincipalRef[]): boolean {
  return assignees.some(
    (a) =>
      (a.type === 'user' && a.id === actor.userId)
      || (a.type === 'group' && actor.groupIds.includes(a.id)),
  )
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

function canAccessRun(sql: SqlStorage, actor: OrgMembership, run: { id: number; started_by: number }): boolean {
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
            due_at, snoozed_until, subtasks_done_json, completed_by, completed_at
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
  }))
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

function buildRunDetail(sql: SqlStorage, row: RunRow): RunDetail {
  const schema = parseSchema(row.schema_json)
  const taskRuns = loadTaskRunsWithAssignees(sql, row.id)
  const visible = taskRuns.filter((t) => !t.isHidden)
  const completedTasks = visible.filter((t) => t.status === 'completed' || t.status === 'approved').length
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
    values: parseJsonObject<RunValues>(row.values_json, {}),
    roleMap: parseJsonObject<Record<string, PrincipalRef>>(row.role_map_json, {}),
    taskRuns,
    timezone: orgTimezone(sql),
  }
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

  const schema = parseSchema(version.schema_json)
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
    for (const [key, raw] of Object.entries(input.initialValues)) {
      const entry = fieldIndex.get(key)
      if (!entry) continue
      const checked = validateFieldValue(entry.field, raw)
      if (!checked.ok) return { ok: false, status: 400, error: checked.error }
      values[key] = checked.value
    }
  }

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

  schema.tasks.forEach((task, index) => {
    const taskDueAt = resolveRuleDueAt(task.dueRule, dueCtx)
    const insertedTask = sql.exec<{ id: number }>(
      `INSERT INTO ak_task_runs
        (run_id, task_key, position, title, kind, is_stop, is_hidden, status, due_at, subtasks_done_json)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', ?, '[]')
       RETURNING id`,
      runId,
      task.key,
      index + 1,
      task.title,
      task.kind,
      task.isStop ? 1 : 0,
      taskDueAt,
    ).one()

    let assignees: PrincipalRef[] = []
    if (task.roleSlotKey && rawRoleMap[task.roleSlotKey]) {
      assignees = [rawRoleMap[task.roleSlotKey]!]
    } else if (task.defaultAssignees && task.defaultAssignees.length) {
      assignees = filterValidPrincipals(sql, task.defaultAssignees)
    }
    if (!assignees.length) {
      assignees = [{ type: 'user', id: actorId }]
    }

    for (const ref of assignees) {
      sql.exec(
        'INSERT OR IGNORE INTO ak_task_assignees (task_run_id, principal_type, principal_id) VALUES (?, ?, ?)',
        insertedTask.id,
        ref.type,
        ref.id,
      )
    }
  })

  return { ok: true, data: buildRunDetail(sql, queryRunRow(sql, runId)!) }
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

  if (!visibleRows.length) return { ok: true, data: [] }

  const runIds = visibleRows.map((r) => r.id)
  const ph = runIds.map(() => '?').join(', ')
  const counts = sql.exec<{ run_id: number; total: number; done: number }>(
    `SELECT run_id,
            SUM(CASE WHEN is_hidden = 0 THEN 1 ELSE 0 END) AS total,
            SUM(CASE WHEN is_hidden = 0 AND status IN ('completed', 'approved') THEN 1 ELSE 0 END) AS done
     FROM ak_task_runs
     WHERE run_id IN (${ph})
     GROUP BY run_id`,
    ...runIds,
  ).toArray()
  const countMap = new Map(counts.map((c) => [c.run_id, c]))

  return {
    ok: true,
    data: visibleRows.map((r) => {
      const c = countMap.get(r.id)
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
  return { ok: true, data: buildRunDetail(sql, row) }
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

  const schema = parseSchema(row.schema_json)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId)
  const taskRunByKey = new Map(taskRuns.map((t) => [t.taskKey, t]))
  const fieldIndex = allFieldsByKey(schema)
  const currentValues = parseJsonObject<RunValues>(row.values_json, {})
  const updatedDateFields = new Set<string>()

  if (input.values) {
    for (const [key, raw] of Object.entries(input.values)) {
      const entry = fieldIndex.get(key)
      if (!entry) return { ok: false, status: 400, error: `Field "${key}" tidak ditemukan pada versi ini.` }
      const targetTask = taskRunByKey.get(entry.taskKey)
      if (actor.orgRole === 'guest' && (!targetTask || !principalMatchesActor(actor, targetTask.assignees))) {
        return { ok: false, status: 403, error: 'Anda tidak memiliki izin mengubah field pada tugas ini.' }
      }
      const checked = validateFieldValue(entry.field, raw)
      if (!checked.ok) return { ok: false, status: 400, error: checked.error }
      currentValues[key] = checked.value
      if (entry.field.type === 'date') updatedDateFields.add(key)
    }
  }

  if (input.subtasks) {
    const targetTask = taskRunByKey.get(input.subtasks.taskKey)
    if (!targetTask) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
    if (actor.orgRole === 'guest' && !principalMatchesActor(actor, targetTask.assignees)) {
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

  return { ok: true, data: buildRunDetail(sql, queryRunRow(sql, runId)!) }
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

  const schema = parseSchema(row.schema_json)
  const taskRuns = loadTaskRunsWithAssignees(sql, runId)
  const target = taskRuns.find((t) => t.taskKey === taskKey)
  const taskDef = schema.tasks.find((t) => t.key === taskKey)
  if (!target || !taskDef) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }

  if (actor.orgRole === 'guest' && !principalMatchesActor(actor, target.assignees)) {
    return { ok: false, status: 403, error: 'Anda tidak ditugaskan pada tugas ini.' }
  }

  // Stop Task enforcement: any visible Stop Task above this task must be completed/approved first.
  for (const prev of taskRuns) {
    if (prev.position >= target.position) break
    if (prev.isHidden) continue
    if (prev.isStop && prev.status !== 'completed' && prev.status !== 'approved') {
      return { ok: false, status: 400, error: 'Selesaikan tugas penghenti di atas terlebih dahulu.' }
    }
  }

  // Required fields validation on this task
  const values = parseJsonObject<RunValues>(row.values_json, {})
  for (const widget of taskDef.widgets) {
    if (widget.kind === 'field' && widget.required && isFieldEmpty(values[widget.key])) {
      return { ok: false, status: 400, error: 'Isi semua field wajib sebelum menyelesaikan tugas.' }
    }
  }

  sql.exec(
    "UPDATE ak_task_runs SET status = 'completed', completed_by = ?, completed_at = ? WHERE id = ?",
    actorId,
    now,
    target.id,
  )

  // Recalculate due dates anchored on this task's completion
  const timezone = orgTimezone(sql)
  const completedAtByTask = new Map<string, number>()
  for (const t of taskRuns) {
    if (t.taskKey === taskKey) completedAtByTask.set(t.taskKey, now)
    else if (t.completedAt !== null) completedAtByTask.set(t.taskKey, t.completedAt)
  }
  const dueCtx = { startedAt: row.created_at, values, completedAtByTask, timezone }

  for (const downstream of schema.tasks) {
    if (downstream.dueRule?.anchor === 'task_completed' && downstream.dueRule.anchorKey === taskKey) {
      const tr = taskRuns.find((t) => t.taskKey === downstream.key)
      if (tr && tr.status === 'pending') {
        const nextDue = resolveRuleDueAt(downstream.dueRule, dueCtx)
        sql.exec('UPDATE ak_task_runs SET due_at = ? WHERE id = ?', nextDue, tr.id)
      }
    }
  }

  // Check whether all visible tasks are now complete
  const remaining = sql.exec<{ c: number }>(
    `SELECT COUNT(*) AS c
     FROM ak_task_runs
     WHERE run_id = ? AND is_hidden = 0 AND status NOT IN ('completed', 'approved')`,
    runId,
  ).one().c

  if (remaining === 0) {
    sql.exec(
      "UPDATE ak_workflow_runs SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?",
      now,
      now,
      runId,
    )
  } else {
    sql.exec('UPDATE ak_workflow_runs SET updated_at = ? WHERE id = ?', now, runId)
  }

  return { ok: true, data: buildRunDetail(sql, queryRunRow(sql, runId)!) }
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

  const taskRuns = loadTaskRunsWithAssignees(sql, runId)
  const target = taskRuns.find((t) => t.taskKey === taskKey)
  if (!target) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }

  if (actor.orgRole === 'guest' && !principalMatchesActor(actor, target.assignees)) {
    return { ok: false, status: 403, error: 'Anda tidak ditugaskan pada tugas ini.' }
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

  return { ok: true, data: buildRunDetail(sql, queryRunRow(sql, runId)!) }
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
  if (!target) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }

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

  return { ok: true, data: buildRunDetail(sql, queryRunRow(sql, runId)!) }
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
    task_key: string
    title: string
    is_stop: number
    status: TaskRunStatus
    due_at: number | null
  }

  let taskRunRows: AssignedRow[]
  if (actor.groupIds.length === 0) {
    taskRunRows = sql.exec<AssignedRow>(
      `SELECT DISTINCT tr.id, tr.run_id, r.title AS run_title,
              r.workflow_id, w.title AS workflow_title, w.emoji AS workflow_emoji,
              tr.task_key, tr.title, tr.is_stop, tr.status, tr.due_at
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
              tr.task_key, tr.title, tr.is_stop, tr.status, tr.due_at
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
      taskRuns: taskRunRows.map((r) => ({
        id: r.id,
        runId: r.run_id,
        runTitle: r.run_title,
        workflowId: r.workflow_id,
        workflowTitle: r.workflow_title,
        workflowEmoji: r.workflow_emoji,
        taskKey: r.task_key,
        title: r.title,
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

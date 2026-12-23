// Task permissions: who may see or change a task, and what is left of a run without the tasks a caller may not see.
// Runs inside the Durable Object (`AlurkerjaDb`). Everything that sends task data to a caller goes through here.

import {
  parseStoredSchema,
  type OrgMembership,
  type PrincipalRef,
  type TaskRunStatus,
  type TaskRunView,
  type WorkflowSchemaV1,
  type WorkflowTaskV1,
} from './contract'
import type { DueDateRule } from './dates'
import { getMembership } from './server'

export function principalMatchesActor(actor: OrgMembership, refs: PrincipalRef[]): boolean {
  return refs.some(
    (a) =>
      (a.type === 'user' && a.id === actor.userId)
      || (a.type === 'group' && actor.groupIds.includes(a.id)),
  )
}

export function canViewTask(actor: OrgMembership, taskDef: WorkflowTaskV1 | undefined): boolean {
  if (actor.orgRole === 'admin') return true
  if (taskDef?.permissions?.mode === 'restricted') {
    return principalMatchesActor(actor, taskDef.permissions.allow ?? [])
  }
  return true
}

export function canEditOrCompleteTask(actor: OrgMembership, taskDef: WorkflowTaskV1, taskRun: TaskRunView): boolean {
  if (actor.orgRole === 'admin') return true
  if (taskDef.permissions?.mode === 'restricted') {
    return principalMatchesActor(actor, taskDef.permissions.allow ?? [])
  }
  if (actor.orgRole === 'guest' || taskDef.permissions?.mode === 'assignees_only') {
    return principalMatchesActor(actor, taskRun.assignees)
  }
  return true
}

/** The given users who may see the task: a notification that names a task goes only to them. */
export function taskViewers(sql: SqlStorage, userIds: number[], taskDef: WorkflowTaskV1 | undefined): number[] {
  if (taskDef?.permissions?.mode !== 'restricted') return userIds
  return userIds.filter((id) => {
    const member = getMembership(sql, id)
    return member !== null && canViewTask(member, taskDef)
  })
}

/** Keys of the tasks of one workflow version that a caller may not see, and of the fields in them. */
export type Restricted = { tasks: Set<string>; fields: Set<string> }

export function restrictedParts(actor: OrgMembership, schema: WorkflowSchemaV1): Restricted {
  const out: Restricted = { tasks: new Set(), fields: new Set() }
  for (const task of schema.tasks) {
    if (canViewTask(actor, task)) continue
    out.tasks.add(task.key)
    for (const w of task.widgets) if (w.kind === 'field') out.fields.add(w.key)
  }
  return out
}

/** `restrictedParts` of each version, for lists of runs. Reads each version once; only versions that restrict something are in the result. */
export function loadRestricted(sql: SqlStorage, actor: OrgMembership, versionIds: number[]): Map<number, Restricted> {
  const out = new Map<number, Restricted>()
  if (actor.orgRole === 'admin' || !versionIds.length) return out
  const rows = sql.exec<{ id: number; schema_json: string }>(
    'SELECT id, schema_json FROM ak_workflow_versions WHERE id IN (SELECT value FROM json_each(?))',
    JSON.stringify([...new Set(versionIds)]),
  )
  for (const row of rows) {
    const restricted = restrictedParts(actor, parseStoredSchema(row.schema_json))
    if (restricted.tasks.size) out.set(row.id, restricted)
  }
  return out
}

export type RunProgress = { total: number; done: number }

const DONE: TaskRunStatus[] = ['completed', 'approved']

/** Visible and finished tasks per run, without the tasks in `restricted`. IDs go in as JSON: a query takes at most 100 parameters. */
export function loadProgress(
  sql: SqlStorage,
  runs: { id: number; version_id: number }[],
  restricted: Map<number, Restricted>,
): Map<number, RunProgress> {
  if (!runs.length) return new Map()
  const left = [...restricted].flatMap(([versionId, { tasks }]) => [...tasks].map((key) => `${versionId}:${key}`))
  const rows = sql.exec<{ run_id: number; total: number; done: number }>(
    `SELECT tr.run_id, COUNT(*) AS total, SUM(tr.status IN (${DONE.map((s) => `'${s}'`).join(', ')})) AS done
     FROM json_each(?) run
     CROSS JOIN ak_task_runs tr ON tr.run_id = json_extract(run.value, '$[0]')
     WHERE tr.is_hidden = 0
       AND json_extract(run.value, '$[1]') || ':' || tr.task_key NOT IN (SELECT value FROM json_each(?))
     GROUP BY tr.run_id`,
    JSON.stringify(runs.map((r) => [r.id, r.version_id])),
    JSON.stringify(left),
  )
  return new Map(rows.toArray().map((r) => [r.run_id, { total: r.total, done: r.done }]))
}

/**
 * The schema of a run without its restricted tasks and without every reference to them: role slots only they use, due
 * dates counted from them, and rules about them. A rule with a condition on a restricted field cannot be evaluated by the
 * caller, so it is left out together with all other actions on its targets: `evaluateRunLogic` then keeps those targets as
 * the Durable Object computed them.
 */
export function withoutRestricted(schema: WorkflowSchemaV1, { tasks: hidden, fields }: Restricted): WorkflowSchemaV1 {
  if (!hidden.size) return schema
  const tasks = schema.tasks.filter((t) => !hidden.has(t.key))
  const slotsKept = new Set(tasks.map((t) => t.roleSlotKey))
  const slotsLeft = new Set(schema.tasks.filter((t) => hidden.has(t.key) && !slotsKept.has(t.roleSlotKey)).map((t) => t.roleSlotKey))
  const dueRule = (rule: DueDateRule | null | undefined) =>
    rule?.anchorKey && (rule.anchor === 'date_field' ? fields : hidden).has(rule.anchorKey) ? null : rule

  const target = (a: { targetType: string; targetKey: string }) => `${a.targetType}:${a.targetKey}`
  const secret = schema.rules.filter((r) => r.conditions.some((c) => fields.has(c.fieldKey)))
  const fixed = new Set(secret.flatMap((r) => r.actions.map(target)))
  for (const key of hidden) fixed.add(`task:${key}`)
  for (const key of fields) fixed.add(`field:${key}`)

  return {
    ...schema,
    roleSlots: schema.roleSlots.filter((s) => !slotsLeft.has(s.key)),
    runDueRule: dueRule(schema.runDueRule),
    tasks: tasks.map((t) => ({
      ...t,
      dueRule: dueRule(t.dueRule),
      ...(t.approval?.reopenTaskKey && hidden.has(t.approval.reopenTaskKey) ? { approval: { ...t.approval, reopenTaskKey: null } } : {}),
    })),
    rules: schema.rules.flatMap(({ id, match, conditions, actions }) => {
      const kept = actions.filter((a) => !fixed.has(target(a)))
      // A rule's note may describe what was left out.
      return kept.length ? [{ id, match, conditions, actions: kept }] : []
    }),
  }
}

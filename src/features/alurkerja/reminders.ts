// Due-date reminders, the end of a snooze, and page reviews. Each notice is marked with the date it was sent for
// (`soon_notified_due`, ...), so a task whose date changes is told about again. The partial indexes of migration
// `alurkerja_0005_phase5` hold only rows not told about yet; INDEXED BY makes a query that would miss them an error.

import { getSetting } from '@/features/settings/read'
import { taskViewers } from './access'
import { expandPrincipalUserIds, notifyUsers } from './activity'
import { parseStoredSchema, type PrincipalRef, type WorkflowSchemaV1 } from './contract'
import { emitChange } from './realtime'

const HOUR = 3_600_000
/** Rows handled per run of the alarm; it comes back at once for the rest. */
const BATCH = 50

const TASK_OPEN = "status = 'pending' AND is_hidden = 0 AND due_at IS NOT NULL"
const PERSONAL_OPEN = "status = 'pending' AND due_at IS NOT NULL"
const PAGE_OPEN = "status = 'published' AND next_review_at IS NOT NULL AND review_notified_for IS NOT next_review_at"

/** How long before a due date the first notice is sent, or null when an admin turned it off. */
function leadTime(sql: SqlStorage): number | null {
  const hours = getSetting(sql, 'alurkerja.reminderHours')
  return hours > 0 ? hours * HOUR : null
}

/** When the next notice is due, or null. Reads the first row of each index. */
export function nextReminderAt(sql: SqlStorage): number | null {
  const first = (query: string) => sql.exec<{ at: number | null }>(query).one().at
  const lead = leadTime(sql)
  const times = [
    first(`SELECT min(due_at) AS at FROM ak_task_runs INDEXED BY ak_task_runs_overdue WHERE ${TASK_OPEN} AND overdue_notified_due IS NOT due_at`),
    first(`SELECT min(due_at) AS at FROM ak_standalone_tasks INDEXED BY ak_standalone_tasks_overdue WHERE ${PERSONAL_OPEN} AND overdue_notified_due IS NOT due_at`),
    first('SELECT min(snoozed_until) AS at FROM ak_task_runs INDEXED BY ak_task_runs_snoozed WHERE snoozed_until IS NOT NULL'),
    first('SELECT min(snoozed_until) AS at FROM ak_standalone_tasks INDEXED BY ak_standalone_tasks_snoozed WHERE snoozed_until IS NOT NULL'),
    first(`SELECT min(next_review_at) AS at FROM ak_pages INDEXED BY ak_pages_review WHERE ${PAGE_OPEN}`),
  ]
  if (lead !== null) {
    const soon = [
      first(`SELECT min(due_at) AS at FROM ak_task_runs INDEXED BY ak_task_runs_soon WHERE ${TASK_OPEN} AND soon_notified_due IS NOT due_at`),
      first(`SELECT min(due_at) AS at FROM ak_standalone_tasks INDEXED BY ak_standalone_tasks_soon WHERE ${PERSONAL_OPEN} AND soon_notified_due IS NOT due_at`),
    ]
    times.push(...soon.map((at) => (at === null ? null : at - lead)))
  }
  const known = times.filter((at): at is number => at !== null)
  return known.length ? Math.min(...known) : null
}

type Notice = 'overdue' | 'soon' | 'awake'
const KINDS: Record<Notice, string> = { overdue: 'task_overdue', soon: 'task_due_soon', awake: 'task_snooze_ended' }
const words = (notice: Notice, task: string) =>
  notice === 'overdue' ? `Tugas "${task}" melewati tenggat`
    : notice === 'soon' ? `Tugas "${task}" segera jatuh tempo`
      : `Penundaan tugas "${task}" berakhir`

/** Sends every notice due by `now`, at most one batch of each kind. Call inside a transaction. */
export function sendReminders(sql: SqlStorage, now: number): void {
  const lead = leadTime(sql)
  // Overdue first: it marks a task as told about in both ways, so a task never gets both at once.
  const passes: { notice: Notice; until: number }[] = [
    { notice: 'awake', until: now },
    { notice: 'overdue', until: now },
    ...(lead === null ? [] : [{ notice: 'soon' as const, until: now + lead }]),
  ]
  const schemas = new Map<number, WorkflowSchemaV1>()

  for (const { notice, until } of passes) {
    const where = (table: string, open: string) =>
      notice === 'awake'
        ? `${table} INDEXED BY ${table}_snoozed WHERE snoozed_until <= ?`
        : `${table} INDEXED BY ${table}_${notice} WHERE ${open} AND ${notice}_notified_due IS NOT due_at AND due_at <= ?`
    const mark = (table: string, id: number) => {
      if (notice === 'awake') sql.exec(`UPDATE ${table} SET snoozed_until = NULL WHERE id = ?`, id)
      else sql.exec(`UPDATE ${table} SET soon_notified_due = due_at${notice === 'overdue' ? ', overdue_notified_due = due_at' : ''} WHERE id = ?`, id)
    }

    type TaskRow = { id: number; run_id: number; task_key: string; title: string; status: string; is_hidden: number; snoozed_until: number | null }
    const tasks = sql.exec<TaskRow>(
      `SELECT id, run_id, task_key, title, status, is_hidden, snoozed_until FROM ${where('ak_task_runs', TASK_OPEN)} LIMIT ${BATCH}`,
      until,
    ).toArray()
    for (const task of tasks) {
      mark('ak_task_runs', task.id)
      const run = sql.exec<{ title: string; status: string; version_id: number }>(
        'SELECT title, status, version_id FROM ak_workflow_runs WHERE id = ?',
        task.run_id,
      ).one()
      // A snoozed task is quiet until the snooze ends.
      if (run.status !== 'active' || task.status !== 'pending' || task.is_hidden === 1 || (notice !== 'awake' && task.snoozed_until !== null)) continue
      if (!schemas.has(run.version_id)) {
        schemas.set(run.version_id, parseStoredSchema(
          sql.exec<{ schema_json: string }>('SELECT schema_json FROM ak_workflow_versions WHERE id = ?', run.version_id).one().schema_json,
        ))
      }
      const assignees = sql.exec<PrincipalRef>(
        'SELECT principal_type AS type, principal_id AS id FROM ak_task_assignees WHERE task_run_id = ?',
        task.id,
      ).toArray()
      notifyUsers(
        sql,
        taskViewers(sql, expandPrincipalUserIds(sql, assignees), schemas.get(run.version_id)!.tasks.find((t) => t.key === task.task_key)),
        KINDS[notice],
        `${words(notice, task.title)} pada "${run.title}"`,
        `/app/runs/${task.run_id}?task=${encodeURIComponent(task.task_key)}`,
        null,
        now,
      )
      emitChange(sql, { t: 'run', runId: task.run_id })
    }

    const personal = sql.exec<{ id: number; owner_id: number; title: string; status: string; snoozed_until: number | null }>(
      `SELECT id, owner_id, title, status, snoozed_until FROM ${where('ak_standalone_tasks', PERSONAL_OPEN)} LIMIT ${BATCH}`,
      until,
    ).toArray()
    for (const task of personal) {
      mark('ak_standalone_tasks', task.id)
      if (task.status !== 'pending' || (notice !== 'awake' && task.snoozed_until !== null)) continue
      notifyUsers(sql, [task.owner_id], KINDS[notice], words(notice, task.title), '/app', null, now)
    }
  }

  const pages = sql.exec<{ id: number; owner_id: number; title: string }>(
    `SELECT id, owner_id, title FROM ak_pages INDEXED BY ak_pages_review WHERE ${PAGE_OPEN} AND next_review_at <= ? LIMIT ${BATCH}`,
    now,
  ).toArray()
  for (const page of pages) {
    sql.exec('UPDATE ak_pages SET review_notified_for = next_review_at WHERE id = ?', page.id)
    notifyUsers(sql, [page.owner_id], 'page_review_due', `Halaman SOP "${page.title}" perlu ditinjau ulang`, `/app/pages/${page.id}`, null, now)
  }
}

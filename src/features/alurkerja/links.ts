// Links that let someone without an account in: `form` starts a run from a public form, `task` fills in and completes one
// task of a run, `hook` starts a run from another system. Only the SHA-256 of the token is stored. A link acts with the
// rights of the account that made it and dies with that account's access. Runs inside the Durable Object.

import { canEditOrCompleteTask, canViewTask } from './access'
import { logActivity } from './activity'
import { isFieldEmpty, type FormFieldWidgetV1, type OrgMembership, type RunDetail, type RunValues, type WorkflowTaskV1 } from './contract'
import { PUBLIC_FIELD_TYPES, type LinkInput, type LinkKind, type PublicForm, type PublicFormResult, type ShareLink } from './contract-automation'
import { resolveLookupOptions } from './datasets'
import { isoDateToDayEndMs } from './dates'
import { evaluateLogic } from './logic'
import { completeTask, getRun, loadStartable, orgTimezone, startRun, startValues, updateRunValues, validateFieldWithLookup, type Startable } from './runs'
import { automationActor } from './schedules'
import { getMembership } from './server'
import { canViewWorkflow } from './workflows'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

export const RATE_LIMITED = { ok: false as const, status: 429, error: 'Terlalu banyak permintaan. Coba lagi beberapa saat.' }
const NOT_FOUND = { ok: false as const, status: 404, error: 'Tautan tidak ditemukan.' }
const MINUTE = 60_000

type Row = {
  id: number; kind: LinkKind; label: string; workflow_id: number; workflow_title: string
  scope: 'org' | 'private'; workflow_owner: number; published_version_id: number | null
  run_id: number | null; run_title: string | null; task_key: string | null
  created_by: number; created_by_name: string; created_at: number; expires_at: number | null; revoked_at: number | null
  use_count: number; last_used_at: number | null
}

const SELECT = `SELECT l.id, l.kind, l.label, l.workflow_id, w.title AS workflow_title, w.scope, w.owner_id AS workflow_owner, w.published_version_id,
  l.run_id, r.title AS run_title, l.task_key, l.created_by, COALESCE(NULLIF(u.display_name, ''), u.username) AS created_by_name,
  l.created_at, l.expires_at, l.revoked_at, l.use_count, l.last_used_at
  FROM ak_share_links l
  JOIN ak_workflows w ON w.id = l.workflow_id
  JOIN users u ON u.id = l.created_by
  LEFT JOIN ak_workflow_runs r ON r.id = l.run_id`

const mapLink = (row: Row): ShareLink => ({
  id: row.id, kind: row.kind, label: row.label, workflowId: row.workflow_id, workflowTitle: row.workflow_title,
  runId: row.run_id, runTitle: row.run_title, taskKey: row.task_key, createdByName: row.created_by_name, createdAt: row.created_at,
  expiresAt: row.expires_at, revokedAt: row.revoked_at, useCount: row.use_count, lastUsedAt: row.last_used_at,
})

// --- Management ---

const publicFields = (task: WorkflowTaskV1): FormFieldWidgetV1[] =>
  task.widgets.filter((w): w is FormFieldWidgetV1 => w.kind === 'field' && (PUBLIC_FIELD_TYPES as readonly string[]).includes(w.type))

/** The task a public form of this workflow shows: the first one open at the start, not restricted, with a field a stranger can fill. */
function formTask({ schema }: Startable, values: RunValues): WorkflowTaskV1 | null {
  const { hiddenTasks } = evaluateLogic(schema, values)
  return schema.tasks.find((t) => t.kind === 'task' && t.permissions?.mode !== 'restricted' && !hiddenTasks.has(t.key) && publicFields(t).length > 0) ?? null
}

type SharedTask = { actor: OrgMembership; run: RunDetail; task: WorkflowTaskV1; status: string }

/** The task of a `task` link, when `actorId` may complete it and no permission keeps strangers out of it. */
function sharedTask(sql: SqlStorage, actorId: number, runId: number, taskKey: string): Result<SharedTask> {
  const actor = getMembership(sql, actorId)
  const run = getRun(sql, actorId, runId)
  if (!actor || !run.ok) return { ok: false, status: 404, error: 'Eksekusi tidak ditemukan.' }
  const task = run.data.schema.tasks.find((t) => t.key === taskKey)
  const taskRun = run.data.taskRuns.find((t) => t.taskKey === taskKey)
  if (!task || !taskRun || !canViewTask(actor, task)) return { ok: false, status: 404, error: 'Tugas tidak ditemukan.' }
  if (actor.orgRole === 'guest' || !canEditOrCompleteTask(actor, task, taskRun)) {
    return { ok: false, status: 403, error: 'Anda tidak memiliki izin membagikan tugas ini.' }
  }
  if (task.kind !== 'task') return { ok: false, status: 400, error: 'Tugas persetujuan tidak bisa dibagikan lewat tautan publik.' }
  if (task.permissions?.mode === 'restricted') return { ok: false, status: 400, error: 'Tugas terbatas tidak bisa dibagikan lewat tautan publik.' }
  if (!publicFields(task).length) return { ok: false, status: 400, error: 'Tugas ini tidak punya field yang bisa diisi lewat tautan publik.' }
  return { ok: true, data: { actor, run: run.data, task, status: taskRun.isHidden ? 'hidden' : taskRun.status } }
}

export function createLink(sql: SqlStorage, actorId: number, input: LinkInput, tokenHash: string, now: number): Result<ShareLink> {
  let workflowId: number
  let about: string
  if (input.kind === 'task') {
    const shared = sharedTask(sql, actorId, input.runId!, input.taskKey!)
    if (!shared.ok) return shared
    if (shared.data.status !== 'pending' || shared.data.run.status !== 'active') return { ok: false, status: 400, error: 'Hanya tugas yang belum selesai yang bisa dibagikan.' }
    workflowId = shared.data.run.workflowId
    about = `tugas "${shared.data.task.title}" pada "${shared.data.run.title}"`
  } else {
    const actor = automationActor(sql, actorId)
    if (!actor.ok) return actor
    const startable = loadStartable(sql, actorId, input.workflowId!)
    if (!startable.ok) return startable
    if (input.kind === 'form') {
      const values = startValues(sql, startable.data)
      if (!values.ok) return values
      if (!formTask(startable.data, values.data)) {
        return { ok: false, status: 400, error: 'Alur ini belum punya tugas awal dengan field yang bisa diisi publik.' }
      }
    }
    workflowId = input.workflowId!
    about = `alur "${startable.data.title}"`
  }

  const expiresAt = input.expiresOn === null ? null : isoDateToDayEndMs(input.expiresOn, orgTimezone(sql))
  if (expiresAt !== null && expiresAt <= now) return { ok: false, status: 400, error: 'Tanggal kedaluwarsa sudah lewat.' }
  const { id } = sql.exec<{ id: number }>(
    `INSERT INTO ak_share_links (kind, label, workflow_id, run_id, task_key, token_hash, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    input.kind, input.label, workflowId, input.runId ?? null, input.taskKey ?? null, tokenHash, actorId, now, expiresAt,
  ).one()
  logActivity(
    sql, actorId, 'link.created', input.kind === 'task' ? 'run' : 'workflow', input.runId ?? workflowId,
    `Membuat ${input.kind === 'hook' ? 'pemicu masuk' : 'tautan publik'} untuk ${about}`, { linkId: id, kind: input.kind }, now,
  )
  return { ok: true, data: mapLink(sql.exec<Row>(`${SELECT} WHERE l.id = ?`, id).one()) }
}

/** Whether the caller may see and revoke a link: of a run task, who may complete that task; else who manages automations. */
function mayManage(sql: SqlStorage, actorId: number, row: Row): boolean {
  if (row.kind === 'task') return sharedTask(sql, actorId, row.run_id!, row.task_key!).ok
  const actor = automationActor(sql, actorId)
  return actor.ok && canViewWorkflow(actor.data, { scope: row.scope, owner_id: row.workflow_owner, published_version_id: row.published_version_id })
}

/** Links of one run, or (`runId` null) the public forms and incoming triggers. */
export function listLinks(sql: SqlStorage, actorId: number, runId: number | null): Result<ShareLink[]> {
  if (runId === null) {
    const actor = automationActor(sql, actorId)
    if (!actor.ok) return actor
  } else {
    const run = getRun(sql, actorId, runId)
    if (!run.ok) return run
  }
  const rows = runId === null
    ? sql.exec<Row>(`${SELECT} WHERE l.kind != 'task' ORDER BY l.id DESC`).toArray()
    : sql.exec<Row>(`${SELECT} WHERE l.run_id = ? ORDER BY l.id DESC`, runId).toArray()
  return { ok: true, data: rows.filter((row) => mayManage(sql, actorId, row)).map(mapLink) }
}

export function revokeLink(sql: SqlStorage, actorId: number, id: number, now: number): Result<ShareLink> {
  const row = sql.exec<Row>(`${SELECT} WHERE l.id = ?`, id).toArray()[0]
  if (!row || !mayManage(sql, actorId, row)) return NOT_FOUND
  if (row.revoked_at === null) {
    sql.exec('UPDATE ak_share_links SET revoked_at = ? WHERE id = ?', now, id)
    logActivity(
      sql, actorId, 'link.revoked', row.kind === 'task' ? 'run' : 'workflow', row.run_id ?? row.workflow_id,
      `Mencabut ${row.kind === 'hook' ? 'pemicu masuk' : 'tautan publik'} "${row.label || row.workflow_title}"`, { linkId: id }, now,
    )
  }
  return { ok: true, data: mapLink({ ...row, revoked_at: row.revoked_at ?? now }) }
}

// --- Use by someone without an account ---

/** Counts one call against `key`; false when the limit of its window is reached. */
export function takeRate(sql: SqlStorage, key: string, limit: number, window: number, now: number): boolean {
  sql.exec('DELETE FROM ak_rate_limits WHERE reset_at <= ?', now)
  const count = sql.exec<{ count: number }>('SELECT count FROM ak_rate_limits WHERE key = ?', key).toArray()[0]?.count ?? 0
  // A refused call writes nothing: a flood costs reads only.
  if (count >= limit) return false
  sql.exec('INSERT INTO ak_rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1', key, now + window)
  return true
}

/** The link of a token, while it is valid: not revoked or expired, and made by an account that is active and no guest. */
function findLink(sql: SqlStorage, tokenHash: string, hook: boolean, now: number): Row | null {
  const row = sql.exec<Row>(
    `${SELECT} WHERE l.token_hash = ? AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > ?) AND u.active = 1`,
    tokenHash,
    now,
  ).toArray()[0]
  if (!row || (row.kind === 'hook') !== hook) return null
  return (getMembership(sql, row.created_by)?.orgRole ?? 'guest') === 'guest' ? null : row
}

type OpenForm =
  | { state: 'open'; link: Row; title: string; task: WorkflowTaskV1; schema: Startable['schema']; values: RunValues }
  | { state: 'done'; title: string }

/** What a form or task link shows now, or null when it leads nowhere any more. */
function openForm(sql: SqlStorage, tokenHash: string, now: number): OpenForm | null {
  const link = findLink(sql, tokenHash, false, now)
  if (!link) return null
  if (link.kind === 'task') {
    const shared = sharedTask(sql, link.created_by, link.run_id!, link.task_key!)
    if (!shared.ok) return null
    const { run, task, status } = shared.data
    if (status === 'completed') return { state: 'done', title: task.title }
    if (status !== 'pending' || run.status !== 'active') return null
    return { state: 'open', link, title: task.title, task, schema: run.schema, values: run.values }
  }
  const startable = loadStartable(sql, link.created_by, link.workflow_id)
  if (!startable.ok) return null
  const values = startValues(sql, startable.data)
  const task = values.ok ? formTask(startable.data, values.data) : null
  return values.ok && task ? { state: 'open', link, title: link.label || startable.data.title, task, schema: startable.data.schema, values: values.data } : null
}

function toPublicForm(sql: SqlStorage, form: Extract<OpenForm, { state: 'open' }>, values: RunValues): PublicForm {
  const { hiddenFields } = evaluateLogic(form.schema, values)
  const fields = publicFields(form.task).filter((f) => !hiddenFields.has(f.key))
  return {
    title: form.title,
    description: form.task.title === form.title ? '' : form.task.title,
    fields: fields.map((f) => (f.dataSetLookup ? { ...f, options: lookupOf(sql, f) } : f)),
    // Only the fields shown: other values of the run are not for whoever holds the link.
    values: Object.fromEntries(fields.map((f) => [f.key, values[f.key] ?? null])),
  }
}

const lookupOf = (sql: SqlStorage, field: FormFieldWidgetV1) => resolveLookupOptions(sql, field.dataSetLookup!.dataSetId, field.dataSetLookup!.columnKey)

export function readPublicForm(sql: SqlStorage, tokenHash: string, now: number): PublicFormResult | null {
  const form = openForm(sql, tokenHash, now)
  if (!form) return null
  return form.state === 'done' ? { status: 'done', title: form.title } : { status: 'open', form: toPublicForm(sql, form, form.values) }
}

export type Submission = {
  /** Who sends it, for the rate limit. */
  from: string
  values: Record<string, string | string[]>
  /** Keys of the fields the sender's page showed: a field that appeared since is asked for before anything is saved. */
  shown: string[]
}

class Refused extends Error {}

export function submitPublicForm(storage: DurableObjectStorage, tokenHash: string, input: Submission, now: number): Result<PublicFormResult> {
  const { sql } = storage
  const form = openForm(sql, tokenHash, now)
  if (!form) return NOT_FOUND
  if (form.state === 'done') return { ok: true, data: { status: 'done', title: form.title } }
  const { link, task } = form
  // Counted outside the transaction below: a send that is refused counts too.
  if (!takeRate(sql, `send:${link.id}:${input.from}`, 20, 10 * MINUTE, now) || !takeRate(sql, `link:${link.id}`, 300, 60 * MINUTE, now)) return RATE_LIMITED

  const sent: RunValues = {}
  let error: string | undefined
  for (const field of publicFields(task)) {
    const raw = input.values[field.key]
    if (raw === undefined) continue
    const checked = validateFieldWithLookup(sql, field, field.type === 'multi_choice' ? [raw].flat() : [raw].flat()[0])
    if (checked.ok) {
      sent[field.key] = checked.value
    } else {
      sent[field.key] = raw
      error ??= checked.error
    }
  }
  // What the rules hide counts for nothing, and may hide more in turn.
  let hidden = evaluateLogic(form.schema, { ...form.values, ...sent }).hiddenFields
  for (let left = true; left;) {
    left = false
    for (const key of Object.keys(sent)) if (hidden.has(key)) { delete sent[key]; left = true }
    if (left) hidden = evaluateLogic(form.schema, { ...form.values, ...sent }).hiddenFields
  }
  const values = { ...form.values, ...sent }
  const visible = publicFields(task).filter((f) => !hidden.has(f.key))
  const again = (message: string): Result<PublicFormResult> => ({ ok: true, data: { status: 'open', form: toPublicForm(sql, form, values), error: message } })
  if (error) return again(error)
  if (visible.some((f) => !input.shown.includes(f.key))) return again('Ada isian tambahan sesuai jawaban Anda. Lengkapi lalu kirim lagi.')
  const missing = visible.find((f) => f.required && isFieldEmpty(sent[f.key]))
  if (missing) return again(`"${missing.label}" wajib diisi.`)

  try {
    storage.transactionSync(() => {
      let runId = link.run_id
      if (runId === null) {
        const run = startRun(sql, link.created_by, { workflowId: link.workflow_id, title: `${form.title} #${link.use_count + 1}`, roleMap: {}, initialValues: sent }, now, 'form')
        if (!run.ok) throw new Refused(run.error)
        runId = run.data.id
      } else {
        const saved = updateRunValues(sql, link.created_by, runId, { values: sent }, now)
        if (!saved.ok) throw new Refused(saved.error)
      }
      const done = completeTask(sql, link.created_by, runId, task.key, now, true)
      // A new run keeps its open task when something else is still needed (a file, or a task before it).
      if (!done.ok && link.kind === 'task') throw new Refused(done.error)
      sql.exec('UPDATE ak_share_links SET use_count = use_count + 1, last_used_at = ? WHERE id = ?', now, link.id)
    })
  } catch (failure) {
    if (failure instanceof Refused) return again(failure.message)
    throw failure
  }
  return { ok: true, data: { status: 'done', title: form.title } }
}

/** Starts a run from another system. `body` is `{ title?, values? }`, or the field values themselves. */
export function runHook(sql: SqlStorage, tokenHash: string, body: Record<string, unknown>, now: number): Result<{ runId: number; title: string }> {
  const link = findLink(sql, tokenHash, true, now)
  if (!link) return NOT_FOUND
  if (!takeRate(sql, `link:${link.id}`, 60, MINUTE, now)) return RATE_LIMITED
  const nested = body.values !== null && typeof body.values === 'object' && !Array.isArray(body.values)
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
  const run = startRun(
    sql,
    link.created_by,
    { workflowId: link.workflow_id, title, roleMap: {}, initialValues: (nested ? body.values : body) as RunValues },
    now,
    'hook',
  )
  if (!run.ok) return run
  sql.exec('UPDATE ak_share_links SET use_count = use_count + 1, last_used_at = ? WHERE id = ?', now, link.id)
  return { ok: true, data: { runId: run.data.id, title: run.data.title } }
}

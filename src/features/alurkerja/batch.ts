// "Jalankan banyak": starts one run per pasted row. Everything is checked before anything is saved; the alarm then
// starts a few runs per step (scheduler.ts), so that a long list never holds the write lock. Runs inside the Durable Object.

import { expandPrincipalUserIds, notifyUsers } from './activity'
import { restrictedParts } from './access'
import type { FormFieldWidgetV1, PrincipalRef } from './contract'
import { BATCH_FIELD_TYPES, BATCH_TITLE, type BatchInput, type BatchIssue, type BatchRow } from './contract-automation'
import { addJob, type JobRow } from './jobs'
import { loadStartable, startRun, validateFieldWithLookup, type Startable } from './runs'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

const PER_STEP = 10

type Payload = BatchInput & { actorId: number; next: number; runIds: number[]; failed: number }

/** The fields a pasted row can fill in for this caller, by key. */
function batchFields({ actor, schema }: Startable): Map<string, FormFieldWidgetV1> {
  const restricted = restrictedParts(actor, schema).fields
  return new Map(schema.tasks.flatMap((t) => t.widgets).flatMap((w) =>
    w.kind === 'field' && (BATCH_FIELD_TYPES as readonly string[]).includes(w.type) && !restricted.has(w.key) ? [[w.key, w] as const] : []))
}

const cellValue = (field: FormFieldWidgetV1, cell: string): unknown =>
  field.type === 'multi_choice' ? cell.split(/[;,]/).map((part) => part.trim()).filter(Boolean) : cell.trim()

function issuesOf(sql: SqlStorage, startable: Startable, rows: BatchRow[]): BatchIssue[] {
  const fields = batchFields(startable)
  return rows.flatMap((row, index) => {
    const issues: BatchIssue[] = []
    if ((row[BATCH_TITLE] ?? '').trim().length > 200) issues.push({ row: index, field: BATCH_TITLE, message: 'Judul maksimal 200 karakter.' })
    for (const [key, cell] of Object.entries(row)) {
      const field = fields.get(key)
      if (!field) {
        if (key !== BATCH_TITLE) issues.push({ row: index, field: key, message: `Kolom "${key.slice(0, 64)}" tidak bisa diisi dari sini.` })
        continue
      }
      const checked = validateFieldWithLookup(sql, field, cellValue(field, cell))
      if (!checked.ok) issues.push({ row: index, field: key, message: checked.error })
    }
    return issues
  })
}

export function previewBatch(sql: SqlStorage, actorId: number, input: BatchInput): Result<BatchIssue[]> {
  const startable = loadStartable(sql, actorId, input.workflowId)
  return startable.ok ? { ok: true, data: issuesOf(sql, startable.data, input.rows) } : startable
}

export function startBatch(sql: SqlStorage, actorId: number, input: BatchInput, now: number): Result<{ queued: number }> {
  const issues = previewBatch(sql, actorId, input)
  if (!issues.ok) return issues
  const first = issues.data[0]
  if (first) return { ok: false, status: 400, error: `Baris ${first.row + 1}: ${first.message}` }
  addJob(sql, 'run_batch', { ...input, actorId, next: 0, runIds: [], failed: 0 } satisfies Payload, now)
  return { ok: true, data: { queued: input.rows.length } }
}

/** Starts the next runs of a bulk start. Returns when to go on (at once), or null when it is done. */
export function runBatch(sql: SqlStorage, job: JobRow, now: number): number | null {
  const batch = JSON.parse(job.payload_json) as Payload
  const active = sql.exec("SELECT 1 FROM users WHERE id = ? AND active = 1", batch.actorId).toArray().length > 0
  if (!active) return null

  const startable = loadStartable(sql, batch.actorId, batch.workflowId)
  for (const row of batch.rows.slice(batch.next, batch.next + PER_STEP)) {
    // The workflow may have changed since the rows were checked: such a row counts as failed.
    const run = startable.ok ? startRow(sql, batch, startable.data, row, now) : startable
    if (run.ok) batch.runIds.push(run.data.id)
    else batch.failed++
  }
  batch.next += PER_STEP
  if (batch.next < batch.rows.length) {
    sql.exec('UPDATE ak_jobs SET payload_json = ? WHERE id = ?', JSON.stringify(batch), job.id)
    return now
  }

  const title = sql.exec<{ title: string }>('SELECT title FROM ak_workflows WHERE id = ?', batch.workflowId).one().title
  const made = batch.runIds.length
  const assignees = sql.exec<PrincipalRef>(
    `SELECT DISTINCT a.principal_type AS type, a.principal_id AS id
     FROM json_each(?) run
     JOIN ak_task_runs tr ON tr.run_id = run.value
     JOIN ak_task_assignees a ON a.task_run_id = tr.id`,
    JSON.stringify(batch.runIds),
  ).toArray()
  notifyUsers(sql, expandPrincipalUserIds(sql, assignees), 'task_assigned', `Anda ditugaskan pada ${made} eksekusi baru "${title}"`, '/app', batch.actorId, now)
  notifyUsers(
    sql,
    [batch.actorId],
    'batch_done',
    `${made} eksekusi "${title}" selesai dibuat${batch.failed ? `, ${batch.failed} baris gagal` : ''}`,
    '/app/runs',
    null,
    now,
  )
  return null
}

/** A bulk start that could not go on, even after its retries: tells whoever started it how far it came. */
export function failBatch(sql: SqlStorage, job: JobRow, now: number): void {
  const batch = JSON.parse(job.payload_json) as Payload
  notifyUsers(
    sql,
    [batch.actorId],
    'batch_failed',
    `Eksekusi massal berhenti: ${batch.runIds.length} dari ${batch.rows.length} baris selesai dibuat`,
    '/app/runs',
    null,
    now,
  )
}

function startRow(sql: SqlStorage, batch: Payload, startable: Startable, row: BatchRow, now: number) {
  const fields = batchFields(startable)
  const initialValues = Object.fromEntries(
    Object.entries(row).flatMap(([key, cell]) => (fields.has(key) && cell.trim() ? [[key, cellValue(fields.get(key)!, cell) as string | string[]]] : [])),
  )
  return startRun(
    sql,
    batch.actorId,
    { workflowId: batch.workflowId, title: row[BATCH_TITLE] ?? '', roleMap: batch.roleMap, initialValues },
    now,
    'batch',
  )
}

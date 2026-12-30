// The queue of the Durable Object's one alarm (`ak_jobs`) and the time the alarm is set to. A write adds its job in its
// own transaction; `afterWrite` then points the alarm at the earliest work. scheduler.ts runs the jobs.

import { nextMailDue } from '@/features/mail/server'
import { nextReminderAt } from './reminders'

export type JobKind = 'schedule' | 'run_batch' | 'webhook' | 'telegram' | 'file_delete'
export type JobRow = { id: number; kind: JobKind; ref_id: number; payload_json: string; run_at: number; attempts: number }

const MINUTE = 60_000
/** Waits before the 1st, 2nd, and 3rd retry of a failed job. */
export const RETRY_DELAYS = [1 * MINUTE, 5 * MINUTE, 30 * MINUTE] as const
/** Webhook deliveries are kept this long. */
export const DELIVERY_KEEP = 30 * 24 * 60 * MINUTE

/** Sets when the job of `ref` runs next (its failures are forgotten), or removes it (`null`). */
export function setJob(sql: SqlStorage, kind: JobKind, ref: number, runAt: number | null, now: number): void {
  if (runAt === null) {
    sql.exec('DELETE FROM ak_jobs WHERE kind = ? AND ref_id = ?', kind, ref)
    return
  }
  sql.exec(
    `INSERT INTO ak_jobs (kind, ref_id, run_at, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (kind, ref_id) WHERE ref_id > 0 DO UPDATE SET run_at = excluded.run_at, attempts = 0, last_error = NULL`,
    kind,
    ref,
    runAt,
    now,
  )
}

/** Adds a job that belongs to no record. */
export function addJob(sql: SqlStorage, kind: JobKind, payload: unknown, runAt: number): void {
  sql.exec('INSERT INTO ak_jobs (kind, payload_json, run_at, created_at) VALUES (?, ?, ?, ?)', kind, JSON.stringify(payload), runAt, runAt)
}

export const jobById = (sql: SqlStorage, id: number): JobRow | null =>
  sql.exec<JobRow>('SELECT id, kind, ref_id, payload_json, run_at, attempts FROM ak_jobs WHERE id = ?', id).toArray()[0] ?? null

/** Due jobs of these kinds, longest due first. */
export const dueJobs = (sql: SqlStorage, now: number, kinds: JobKind[], limit: number): JobRow[] =>
  sql.exec<JobRow>(
    `SELECT id, kind, ref_id, payload_json, run_at, attempts FROM ak_jobs
     WHERE run_at <= ? AND kind IN (${kinds.map(() => '?').join(', ')}) ORDER BY run_at, id LIMIT ?`,
    now,
    ...kinds,
    limit,
  ).toArray()

/** Plans the next try of a failed job; false when it had its last one (the caller decides what then). */
export function retryLater(sql: SqlStorage, job: JobRow, error: string, now: number): boolean {
  const delay = RETRY_DELAYS[job.attempts]
  if (delay === undefined) return false
  sql.exec('UPDATE ak_jobs SET attempts = attempts + 1, last_error = ?, run_at = ? WHERE id = ?', error.slice(0, 500), now + delay, job.id)
  return true
}

/** When the alarm has work next, or null. Every part reads one row of an index: it is asked after each write. */
export function nextWorkAt(sql: SqlStorage): number | null {
  const jobAt = sql.exec<{ at: number | null }>('SELECT min(run_at) AS at FROM ak_jobs').one().at
  const oldest = sql.exec<{ at: number | null }>('SELECT min(created_at) AS at FROM ak_webhook_deliveries').one().at
  const times = [jobAt, nextReminderAt(sql), oldest === null ? null : oldest + DELIVERY_KEEP, nextMailDue(sql)]
    .filter((at): at is number => at !== null)
  return times.length ? Math.min(...times) : null
}

// The time last set, per storage: most writes move nothing, and setting an alarm is a write of its own.
const alarms = new WeakMap<DurableObjectStorage, number | null>()

/** Points the alarm at the next work, not before `now`, or clears it. Synchronous: storage calls keep their order without awaiting. */
export function scheduleAlarm(storage: DurableObjectStorage, now = Date.now()): void {
  const next = nextWorkAt(storage.sql)
  if (alarms.has(storage) && alarms.get(storage) === next) return
  alarms.set(storage, next)
  if (next === null) void storage.deleteAlarm()
  else void storage.setAlarm(Math.max(next, now))
}

/** The alarm fired, which clears it: the next `scheduleAlarm` must set it again even to the same time. */
export const alarmFired = (storage: DurableObjectStorage): boolean => alarms.delete(storage)

// The job table (SPEC "Scheduler"): one row per next run of each recurring thing, `(kind, ref_id)` unique. Writes that
// create, change, or remove such a thing set its job in the same transaction; `afterWrite` then points the Durable
// Object's alarm at the earliest run. rt_jobs is left out of backups (rowlessTables): `ensureJobs` rebuilds it from the
// tables it summarizes when a restored database starts without it. Runs inside the Durable Object.
import { nextMailDue } from '@/features/mail/server'
import { clockNow } from './clock'

export const JOB_KINDS = ['card_recurrence', 'checkin_round', 'event_reminder', 'post_close', 'due_reminder', 'file_purge', 'retention_sweep'] as const
export type JobKind = (typeof JOB_KINDS)[number]

/** Jobs with one row for the whole company (`ref_id` 0). */
export const SINGLETON_JOBS: readonly JobKind[] = ['due_reminder', 'file_purge', 'retention_sweep']

export type JobRow = { id: number; kind: JobKind; ref_id: number; run_at: number; attempts: number; last_error: string | null }

/** Sets when job `(kind, ref)` runs next, or removes it (`null`). A new time clears earlier failures. */
export function setJob(sql: SqlStorage, kind: JobKind, ref: number, runAt: number | null) {
  if (runAt === null) {
    sql.exec('DELETE FROM rt_jobs WHERE kind = ? AND ref_id = ?', kind, ref)
    return
  }
  sql.exec(`INSERT INTO rt_jobs (kind, ref_id, run_at) VALUES (?, ?, ?)
    ON CONFLICT (kind, ref_id) DO UPDATE SET run_at = excluded.run_at, attempts = 0, last_error = NULL`, kind, ref, Math.round(runAt))
}

/** Moves job `(kind, ref)` earlier when `runAt` comes before its current time (or creates it). */
export function pullJob(sql: SqlStorage, kind: JobKind, ref: number, runAt: number) {
  sql.exec(`INSERT INTO rt_jobs (kind, ref_id, run_at) VALUES (?, ?, ?)
    ON CONFLICT (kind, ref_id) DO UPDATE SET run_at = min(run_at, excluded.run_at)`, kind, ref, Math.round(runAt))
}

export const nextJobAt = (sql: SqlStorage): number | null => sql.exec<{ at: number | null }>('SELECT min(run_at) AS at FROM rt_jobs').one().at

// The alarm time this object last set, per storage (tests run several objects in one isolate). Saves a storage write
// on every write method when nothing moved.
const alarms = new WeakMap<DurableObjectStorage, number | null>()

/** Points the alarm at the earliest job or due mail (`mail` plugin), or clears it. Synchronous: storage calls are ordered without awaiting. */
export function scheduleAlarm(storage: DurableObjectStorage) {
  const jobAt = nextJobAt(storage.sql)
  const mailAt = nextMailDue(storage.sql)
  const next = jobAt === null ? mailAt : mailAt === null ? jobAt : Math.min(jobAt, mailAt)
  if (alarms.has(storage) && alarms.get(storage) === next) return
  alarms.set(storage, next)
  if (next === null) void storage.deleteAlarm()
  else void storage.setAlarm(Math.max(next, Date.now()))
}

/** The alarm fired (and is cleared by the runtime): the next `scheduleAlarm` sets it again. */
export const alarmFired = (storage: DurableObjectStorage) => alarms.delete(storage)

/** Whether the job table looks intact: the retention sweep always has a row once the scheduler has started. */
export const jobsReady = (sql: SqlStorage) =>
  sql.exec("SELECT 1 FROM rt_jobs WHERE kind = 'retention_sweep' AND ref_id = 0").toArray().length > 0

/** Due jobs, earliest first. */
export const dueJobs = (sql: SqlStorage, now: number, limit: number) =>
  sql.exec<JobRow>('SELECT id, kind, ref_id, run_at, attempts, last_error FROM rt_jobs WHERE run_at <= ? ORDER BY run_at, id LIMIT ?', now, limit).toArray()

export const jobById = (sql: SqlStorage, id: number) =>
  sql.exec<JobRow>('SELECT id, kind, ref_id, run_at, attempts, last_error FROM rt_jobs WHERE id = ?', id).toArray()[0] ?? null

/** Backoff after the 1st, 2nd, and 3rd failure (SPEC "Scheduler"); after that the job skips to its next run. */
export const RETRY_MINUTES = [1, 5, 30] as const

/** Records a failure: retry later, or (after the last retry) give up on this run and go on at `skipTo`. */
export function recordFailure(sql: SqlStorage, job: JobRow, error: unknown, skipTo: number | null, now = clockNow()) {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 500)
  if (job.attempts < RETRY_MINUTES.length) {
    sql.exec('UPDATE rt_jobs SET attempts = attempts + 1, last_error = ?, run_at = ? WHERE id = ?', message, now + RETRY_MINUTES[job.attempts]! * 60_000, job.id)
  } else if (skipTo === null) {
    sql.exec('DELETE FROM rt_jobs WHERE id = ?', job.id)
  } else {
    sql.exec('UPDATE rt_jobs SET attempts = 0, last_error = ?, run_at = ? WHERE id = ?', message, skipTo, job.id)
  }
}

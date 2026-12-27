// Durable SQLite job queue driven by the Durable Object's single `alarm` hook.
// Adapted from usecase/donations (atomic transactionSync alarm scheduling + leases + retry backoff).

export type JobKind = 'watchdog_check' | 'followup_sweep' | 'nightly_maintenance' | 'mail_delivery'
export type JobState = 'pending' | 'leased' | 'succeeded' | 'failed'

export interface JobRow {
  id: number
  kind: JobKind
  entity: string | null
  payload_json: string | null
  state: JobState
  run_at: number
  lease_until: number | null
  attempts: number
  max_attempts: number
  last_error: string | null
}

const LEASE_MS = 5 * 60 * 1000 // 5 minutes
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000 // UTC+7
export const WATCHDOG_INTERVAL_MS = 15 * 60 * 1000
export const FOLLOWUP_INTERVAL_MS = 30 * 60 * 1000
export const NIGHTLY_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Computes the next UTC epoch ms for `hourWib:00` in WIB (UTC+7). */
export function nextDailyRunAt(hourWib: number, now = Date.now()): number {
  const h = Math.max(0, Math.min(23, Math.floor(Number.isFinite(hourWib) ? hourWib : 2)))
  const wibNow = new Date(now + WIB_OFFSET_MS)
  let targetUtc =
    Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate(), h, 0, 0, 0) - WIB_OFFSET_MS
  if (targetUtc <= now) targetUtc += NIGHTLY_INTERVAL_MS
  return targetUtc
}

/** Recomputes the earliest due alarm from `sb_jobs` inside the current transaction. */
export function syncJobAlarm(storage: DurableObjectStorage) {
  const row = storage.sql
    .exec<{ next_at: number | null }>(
      `SELECT MIN(ts) AS next_at FROM (
         SELECT MIN(run_at) AS ts FROM sb_jobs WHERE state = 'pending'
         UNION ALL
         SELECT MIN(lease_until) AS ts FROM sb_jobs WHERE state = 'leased' AND lease_until IS NOT NULL
       )`,
    )
    .toArray()[0]

  if (row?.next_at != null) {
    void storage.setAlarm(row.next_at)
  }
}

export function enqueueJob(
  storage: DurableObjectStorage,
  input: { kind: JobKind; entity?: string | null; payload?: unknown; runAt?: number; maxAttempts?: number },
  now = Date.now(),
): number | null {
  let jobId: number | null = null
  storage.transactionSync(() => {
    const sql = storage.sql
    // Dedupe active recurring jobs by (kind, entity)
    if (input.entity) {
      const existing = sql
        .exec<{ id: number }>(
          "SELECT id FROM sb_jobs WHERE kind = ? AND entity = ? AND state IN ('pending', 'leased') LIMIT 1",
          input.kind,
          input.entity,
        )
        .toArray()[0]
      if (existing) {
        jobId = existing.id
        return
      }
    }
    const inserted = sql
      .exec<{ id: number }>(
        `INSERT INTO sb_jobs (kind, entity, payload_json, state, run_at, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?, ?, ?) RETURNING id`,
        input.kind,
        input.entity ?? null,
        input.payload === undefined ? null : JSON.stringify(input.payload),
        input.runAt ?? now,
        input.maxAttempts ?? 3,
        now,
        now,
      )
      .toArray()[0]
    jobId = inserted?.id ?? null
    syncJobAlarm(storage)
  })
  return jobId
}

type RawJobRow = {
  id: number
  kind: string
  entity: string | null
  payload_json: string | null
  state: string
  run_at: number
  lease_until: number | null
  attempts: number
  max_attempts: number
  last_error: string | null
}

/** Reclaims expired leases and claims up to `limit` due jobs atomically. */
export function claimDueJobs(storage: DurableObjectStorage, now = Date.now(), limit = 5): JobRow[] {
  let claimed: JobRow[] = []
  storage.transactionSync(() => {
    const sql = storage.sql
    // Reclaim expired leases
    sql.exec(
      "UPDATE sb_jobs SET state = 'pending', lease_until = NULL, updated_at = ? WHERE state = 'leased' AND lease_until <= ?",
      now,
      now,
    )

    const due = sql
      .exec<RawJobRow>(
        "SELECT id, kind, entity, payload_json, state, run_at, lease_until, attempts, max_attempts, last_error FROM sb_jobs WHERE state = 'pending' AND run_at <= ? ORDER BY run_at ASC LIMIT ?",
        now,
        limit,
      )
      .toArray()

    for (const j of due) {
      sql.exec(
        "UPDATE sb_jobs SET state = 'leased', lease_until = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
        now + LEASE_MS,
        now,
        j.id,
      )
    }
    claimed = due.map(j => ({
      ...j,
      kind: j.kind as JobKind,
      state: 'leased',
      lease_until: now + LEASE_MS,
      attempts: j.attempts + 1,
    }))
    syncJobAlarm(storage)
  })
  return claimed
}

export function finishJob(
  storage: DurableObjectStorage,
  job: Pick<JobRow, 'id' | 'attempts' | 'max_attempts'>,
  outcome: { ok: true } | { ok: false; error: string },
  now = Date.now(),
) {
  storage.transactionSync(() => {
    const sql = storage.sql
    if (outcome.ok) {
      sql.exec(
        "UPDATE sb_jobs SET state = 'succeeded', lease_until = NULL, last_error = NULL, updated_at = ? WHERE id = ?",
        now,
        job.id,
      )
    } else if (job.attempts < job.max_attempts) {
      const backoffMs = Math.min(30 * 60_000, 60_000 * 2 ** (job.attempts - 1))
      sql.exec(
        "UPDATE sb_jobs SET state = 'pending', lease_until = NULL, run_at = ?, last_error = ?, updated_at = ? WHERE id = ?",
        now + backoffMs,
        outcome.error.slice(0, 500),
        now,
        job.id,
      )
    } else {
      sql.exec(
        "UPDATE sb_jobs SET state = 'failed', lease_until = NULL, last_error = ?, updated_at = ? WHERE id = ?",
        outcome.error.slice(0, 500),
        now,
        job.id,
      )
    }
    syncJobAlarm(storage)
  })
}

/** Ensures the 3 recurring SapaBot maintenance schedules exist. */
export function ensureRecurringJobs(storage: DurableObjectStorage, nightlyHourWib = 2, now = Date.now()) {
  enqueueJob(storage, { kind: 'watchdog_check', entity: 'recurring', runAt: now + WATCHDOG_INTERVAL_MS }, now)
  enqueueJob(storage, { kind: 'followup_sweep', entity: 'recurring', runAt: now + FOLLOWUP_INTERVAL_MS }, now)
  enqueueJob(storage, { kind: 'nightly_maintenance', entity: 'recurring', runAt: nextDailyRunAt(nightlyHourWib, now) }, now)
}

const started = new WeakSet<SqlStorage>()

/**
 * Runs after every write (`afterWrite`), and does its work at the first one since the object started: `init` may not
 * write. So the schedules begin by themselves on a new installation, after an update, and after a restore, which brings
 * back the rows of `sb_jobs` but not the alarm of the object.
 */
export function startJobs(storage: DurableObjectStorage, nightlyHourWib: () => number) {
  if (started.has(storage.sql)) return
  ensureRecurringJobs(storage, nightlyHourWib())
  syncJobAlarm(storage)
  started.add(storage.sql)
}

/** The queue keeps what it did for a week. */
export function forgetOldJobs(sql: SqlStorage, now = Date.now()) {
  sql.exec("DELETE FROM sb_jobs WHERE state IN ('succeeded', 'failed') AND updated_at < ?", now - 7 * NIGHTLY_INTERVAL_MS)
}

/** Updates the pending nightly_maintenance job to the new WIB hour (or creates it). */
export function rescheduleNightlyJob(storage: DurableObjectStorage, hourWib: number, now = Date.now()): number {
  const nextAt = nextDailyRunAt(hourWib, now)
  storage.transactionSync(() => {
    const sql = storage.sql
    const existing = sql
      .exec<{ id: number }>(
        "SELECT id FROM sb_jobs WHERE kind = 'nightly_maintenance' AND entity = 'recurring' AND state = 'pending' LIMIT 1",
      )
      .toArray()[0]
    if (existing) {
      sql.exec('UPDATE sb_jobs SET run_at = ?, updated_at = ? WHERE id = ?', nextAt, now, existing.id)
    } else {
      sql.exec(
        `INSERT INTO sb_jobs (kind, entity, payload_json, state, run_at, max_attempts, created_at, updated_at)
         VALUES ('nightly_maintenance', 'recurring', NULL, 'pending', ?, 3, ?, ?)`,
        nextAt,
        now,
        now,
      )
    }
    syncJobAlarm(storage)
  })
  return nextAt
}

export function getNextNightlyRunAt(sql: SqlStorage): number | null {
  return (
    sql
      .exec<{ run_at: number }>(
        "SELECT run_at FROM sb_jobs WHERE kind = 'nightly_maintenance' AND state IN ('pending', 'leased') ORDER BY run_at ASC LIMIT 1",
      )
      .toArray()[0]?.run_at ?? null
  )
}

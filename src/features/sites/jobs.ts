// The job queue (SPEC section 4, "Job queue"): anything that contacts a site is a job, run by the Db alarm. Adapted
// from flowkit's `engine.ts` and its job claims. Runs inside the Durable Object.
//
// - One job per site at a time, at most `slots` sites in parallel: a site with a running job is not claimed again.
// - At most `requestsPerAlarm` outgoing requests per alarm (the Free plan allows 50): each kind says how many requests
//   it makes at most, and a job is claimed only when that many are left.
// - A job is never retried automatically. A claim older than `staleMs` belongs to an alarm that died, and is treated
//   like a timeout: `unknown` for a job that changes the site (the next sync decides), `failed` for any other.
import type { RpcContext } from '@/server/plugin'
import { monitorDueAt } from '@/features/monitor/schedule'
import { alertsDueAt } from '@/features/alerts/server'
import { backupDueAt } from '@/features/sitebackup/due'

export const JOB_LIMITS = {
  slots: 4,
  requestsPerAlarm: 40,
  /** No new claims after this long, so one alarm stays well inside its wall-clock limit; the next alarm goes on. */
  claimWindowMs: 5 * 60_000,
  /** A running job older than this was left by an alarm that died. Longer than any job's calls (120 s each). */
  staleMs: 15 * 60_000,
} as const

export const JOB_MESSAGES = {
  stale: 'Waktu habis: pekerjaan berhenti sebelum selesai.',
  paused: 'Situs sedang dijeda.',
  unknownKind: 'Jenis pekerjaan ini tidak dikenal.',
  crashed: 'Terjadi galat saat menjalankan pekerjaan.',
} as const

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'unknown'
export type JobRow = { id: number; site_id: number; batch_id: string | null; kind: string; payload: string; created_by: number | null; run_at: string; claimed_at: string | null }
export type JobOutcome = { status: Exclude<JobStatus, 'queued' | 'running'>; result: Record<string, unknown> }

export type JobKind = {
  /** The most outgoing requests one job makes, reserved from the alarm's budget when it is claimed. */
  requests: number
  /** A job that changes the site is never repeated; after a timeout it is `unknown`. */
  changes: boolean
  run: (ctx: RpcContext, job: JobRow) => Promise<JobOutcome>
  /** Under the lock, when the job's claim went stale: what its own timeout would have done (a site's status, say). */
  timedOut?: (sql: SqlStorage, storage: DurableObjectStorage, job: JobRow) => void
}

const iso = (ms: number) => new Date(ms).toISOString()

/** Queues a job and points the alarm at it. Runs inside a write. */
export function enqueueJob(sql: SqlStorage, storage: DurableObjectStorage, job: {
  siteId: number; kind: string; payload?: Record<string, unknown>; createdBy?: number | null; batchId?: string | null; runAt?: number
  /** The job is not claimed until `releaseHeld` clears this (or `failHeld` ends it). */
  hold?: string
}): number {
  const id = sql.exec<{ id: number }>(`INSERT INTO sit_jobs (site_id, batch_id, kind, payload, created_by, run_at, hold)
    VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  job.siteId, job.batchId ?? null, job.kind, JSON.stringify(job.payload ?? {}), job.createdBy ?? null, iso(job.runAt ?? Date.now()), job.hold ?? null).one().id
  scheduleAlarm(sql, storage)
  return id
}

/** A site's job of this kind that has not finished yet, if any. */
export function pendingJob(sql: SqlStorage, siteId: number, kind: string): number | null {
  return sql.exec<{ id: number }>("SELECT id FROM sit_jobs WHERE site_id = ? AND kind = ? AND status IN ('queued', 'running') LIMIT 1",
    siteId, kind).toArray()[0]?.id ?? null
}

/**
 * Points the alarm at the next due job, the moment a running job would go stale, monitoring's next check or daily
 * sync, the next schedule or scheduled backup, or alerts waiting to be sent (the alarm runs all of them, `runAlarm` in server.ts); clears it when idle.
 */
export function scheduleAlarm(sql: SqlStorage, storage: DurableObjectStorage) {
  const { queued, claimed, scheduled } = sql.exec<{ queued: string | null; claimed: string | null; scheduled: string | null }>(`SELECT
    (SELECT min(run_at) FROM sit_jobs WHERE status = 'queued' AND hold IS NULL) AS queued,
    (SELECT min(claimed_at) FROM sit_jobs WHERE status = 'running') AS claimed,
    (SELECT min(next_run_at) FROM sit_schedules WHERE enabled = 1) AS scheduled`).one()
  const times = [queued && Date.parse(queued), claimed && Date.parse(claimed) + JOB_LIMITS.staleMs, scheduled && Date.parse(scheduled), monitorDueAt(sql), alertsDueAt(sql), backupDueAt(sql)]
    .filter((t): t is number => !!t)
  if (times.length) void storage.setAlarm(Math.max(Date.now(), Math.min(...times)))
  else void storage.deleteAlarm()
}

/** Lets the jobs held under `hold` run. Runs inside a write. */
export function releaseHeld(sql: SqlStorage, storage: DurableObjectStorage, hold: string) {
  if (sql.exec('UPDATE sit_jobs SET hold = NULL WHERE hold = ?', hold).rowsWritten) scheduleAlarm(sql, storage)
}

/** Ends the jobs held under `hold` as failed, with the reason as their result; returns their sites. Runs inside a write. */
export function failHeld(sql: SqlStorage, hold: string, reason: string): number[] {
  return sql.exec<{ site_id: number }>("UPDATE sit_jobs SET status = 'failed', result = ?, finished_at = ?, hold = NULL WHERE hold = ? AND status = 'queued' RETURNING site_id",
    JSON.stringify({ error: reason }), iso(Date.now()), hold).toArray().map(row => row.site_id)
}

/** Ends a site's queued jobs, with the reason as their result (pausing a site). Runs inside a write. */
export function cancelQueued(sql: SqlStorage, siteId: number, reason: string) {
  sql.exec("UPDATE sit_jobs SET status = 'failed', result = ?, finished_at = ? WHERE status = 'queued' AND site_id = ?",
    JSON.stringify({ error: reason }), iso(Date.now()), siteId)
}

/** Ends stale claims as timeouts, and the queued jobs of paused sites. */
function sweep(sql: SqlStorage, storage: DurableObjectStorage, kinds: Record<string, JobKind>, now: number) {
  const stale = sql.exec<JobRow>("SELECT * FROM sit_jobs WHERE status = 'running' AND claimed_at < ?", iso(now - JOB_LIMITS.staleMs)).toArray()
  for (const job of stale) {
    const kind = kinds[job.kind]
    finishJob(sql, job.id, { status: kind?.changes ? 'unknown' : 'failed', result: { error: JOB_MESSAGES.stale } }, now)
    kind?.timedOut?.(sql, storage, job)
  }
  sql.exec(`UPDATE sit_jobs SET status = 'failed', result = ?, finished_at = ?
    WHERE status = 'queued' AND site_id IN (SELECT id FROM sit_sites WHERE status = 'paused')`,
  JSON.stringify({ error: JOB_MESSAGES.paused }), iso(now))
}

/**
 * Claims the earliest due job of a site that has none running, if its requests fit the budget. A site's later jobs
 * wait for its earlier ones, so its order holds.
 */
function claimNext(sql: SqlStorage, kinds: Record<string, JobKind>, budget: { remaining: number }, now: number): JobRow | null {
  const due = sql.exec<JobRow>(`SELECT * FROM sit_jobs j WHERE status = 'queued' AND hold IS NULL AND run_at <= ?
      AND NOT EXISTS (SELECT 1 FROM sit_jobs r WHERE r.site_id = j.site_id AND r.status = 'running')
    ORDER BY run_at, id LIMIT 50`, iso(now))
  const seen = new Set<number>()
  for (const job of due) {
    if (seen.has(job.site_id)) continue
    seen.add(job.site_id)
    const cost = kinds[job.kind]?.requests ?? 0
    if (cost > budget.remaining) continue
    budget.remaining -= cost
    sql.exec("UPDATE sit_jobs SET status = 'running', claimed_at = ? WHERE id = ?", iso(now), job.id)
    return { ...job, claimed_at: iso(now) }
  }
  return null
}

/** Records how a job ended. Nothing happens if it is no longer running (swept as stale, or its site was removed). */
function finishJob(sql: SqlStorage, id: number, outcome: JobOutcome, now = Date.now()) {
  sql.exec("UPDATE sit_jobs SET status = ?, result = ?, finished_at = ? WHERE id = ? AND status = 'running'",
    outcome.status, JSON.stringify(outcome.result), iso(now), id)
}

async function runJob(ctx: RpcContext, kinds: Record<string, JobKind>, job: JobRow): Promise<JobOutcome> {
  const kind = kinds[job.kind]
  if (!kind) return { status: 'failed', result: { error: JOB_MESSAGES.unknownKind } }
  try {
    return await kind.run(ctx, job)
  } catch (error) {
    console.error(`sites: job ${job.id} (${job.kind}) failed`, error)
    // A change that broke halfway may or may not have reached the site: the next sync decides.
    return { status: kind.changes ? 'unknown' : 'failed', result: { error: JOB_MESSAGES.crashed } }
  }
}

/**
 * The alarm: runs due jobs in parallel slots within the limits above, then points the alarm at what is left. `used`:
 * requests this alarm already made (monitoring's uptime checks), taken from the budget.
 */
export async function runQueue(ctx: RpcContext, kinds: Record<string, JobKind>, used = 0) {
  const started = Date.now()
  const budget = { remaining: JOB_LIMITS.requestsPerAlarm - used }
  await ctx.write(() => {
    sweep(ctx.sql, ctx.storage, kinds, started)
    // If this alarm dies, the next one finds its claims stale.
    void ctx.storage.setAlarm(started + JOB_LIMITS.staleMs)
  })
  const slot = async () => {
    while (Date.now() - started < JOB_LIMITS.claimWindowMs) {
      const job = await ctx.write(() => claimNext(ctx.sql, kinds, budget, Date.now()))
      if (!job) return
      const outcome = await runJob(ctx, kinds, job)
      await ctx.write(() => finishJob(ctx.sql, job.id, outcome))
    }
  }
  await Promise.all(Array.from({ length: JOB_LIMITS.slots }, slot))
  await ctx.write(() => scheduleAlarm(ctx.sql, ctx.storage))
}

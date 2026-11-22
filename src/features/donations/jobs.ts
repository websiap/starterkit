// The durable job core (docs/donations/DESIGN.md §5): work that must happen later or outside a request (expiry,
// cleanup, payment reconciliation) is a row in `donations_jobs`, run by the plugin's single alarm.
//
// Rules this file keeps:
// - Every change to jobs sets the alarm to the earliest due time recomputed from SQL, inside the same synchronous
//   transaction (proved atomic in alarm-proof.test.ts). Never an awaited getAlarm/setAlarm pair.
// - A batch is claimed under the write lock with a lease and a wake-up at the lease's end, run outside the lock, and
//   finished only by the holder of the matching lease. A lease that runs out is put back (repeatable work) or marked
//   `unknown` for a person to resolve (work that may have had an effect): an ambiguous effect is never repeated.
// - The dispatch fence: `external` work runs only with DONATIONS_EFFECTS_ENABLED = "true" (outside the restored SQL)
//   and dispatch not paused in the database; `destructive` work only when not paused; `internal` work always.
import { isBusy } from '@/server/lock'
import type { RpcContext } from '@/server/plugin'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

export type JobEffect = 'internal' | 'destructive' | 'external'
export type JobState = 'pending' | 'leased' | 'succeeded' | 'failed' | 'unknown' | 'cancelled'

/** What a job's run reports. `retry` waits `after` ms (default: backoff) and counts against `maxAttempts`. */
export type JobResult =
  | { done: true; ref?: string }
  | { retry: string; after?: number }
  | { fail: string }
  | { unknown: string; ref?: string }

export type Job = { id: number; kind: string; entity: string | null; entityVersion: number | null; payload: unknown; attempts: number }

export type JobRunContext = Pick<RpcContext, 'env' | 'sql' | 'write' | 'storage'> & {
  /** Aborted when the job's time is up: pass it to `fetch`. */
  signal: AbortSignal
}

export type JobKind = {
  /** Unique, stored with each job: `payment.reconcile`. Renaming one strands queued jobs (they fail as unknown kinds). */
  name: string
  effect: JobEffect
  /**
   * Whether running it again is harmless (an expiry, a status check). Then a lost lease, a timeout or a crash puts it
   * back; otherwise each of those ends it as `unknown`. Default: true, except for `external` work.
   */
  repeatable?: boolean
  /** Runs before `failed`. Default 5. */
  maxAttempts?: number
  run: (job: Job, ctx: JobRunContext) => Promise<JobResult>
}

export const JOB_LIMITS = {
  /** Jobs claimed per wake-up. */
  batch: 20,
  /** Jobs running at once (outgoing requests). */
  concurrency: 2,
  /** One job's time. */
  timeoutMs: 10_000,
  /** No job starts after this much of a wake-up; the rest go back to the queue. */
  windowMs: 20_000,
  /** A claimed job not finished by then is recovered. Longer than the window plus a timeout. */
  leaseMs: 60_000,
  backoffBaseMs: 30_000,
  backoffMaxMs: 60 * 60_000,
  /** When a backup holds the lock at wake-up, try again this much later. */
  busyRetryMs: 30_000,
}
export type JobLimits = typeof JOB_LIMITS

export type Fence = { effects: boolean; paused: boolean }

/** The dispatch fence now: the environment flag and the database's pause. */
export function fenceOf(sql: SqlStorage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>): Fence {
  const paused = sql.exec<{ paused: number }>('SELECT paused FROM donations_dispatch WHERE id = 1').one().paused === 1
  return { effects: env.DONATIONS_EFFECTS_ENABLED === 'true', paused }
}

const runnable = (fence: Fence): JobEffect[] =>
  fence.paused ? ['internal'] : fence.effects ? ['internal', 'destructive', 'external'] : ['internal', 'destructive']

const placeholders = (values: unknown[]) => values.map(() => '?').join(', ')

/**
 * Sets the alarm to the earliest due runnable job or lease end, or clears it. Call it inside the transaction that
 * changed the jobs: the unawaited alarm change commits or rolls back with it.
 */
export function arm(storage: Storage, fence: Fence) {
  const effects = runnable(fence)
  const { at } = storage.sql.exec<{ at: number | null }>(
    `SELECT min(at) AS at FROM (
       SELECT min(due_at) AS at FROM donations_jobs WHERE state = 'pending' AND effect IN (${placeholders(effects)})
       UNION ALL SELECT min(lease_until) FROM donations_jobs WHERE state = 'leased')`, ...effects).one()
  // Never a time in the past or 0: the runtime rejects a time <= 0, and an unawaited rejection would be lost while
  // the transaction commits without its alarm.
  void (at === null ? storage.deleteAlarm() : storage.setAlarm(Math.max(at, Date.now())))
}

/** Points the alarm at the next work again: after a restore, a resume, or a change of the environment flag. */
export function rearmJobs(storage: Storage, fence: Fence) {
  storage.transactionSync(() => arm(storage, fence))
}

export type EnqueueInput = {
  /** One job per key: enqueuing the same key again changes nothing and returns the existing job. */
  key: string
  /** Default: now. */
  dueAt?: number
  entity?: string
  entityVersion?: number
  payload?: unknown
}

/**
 * Adds a job, unless one with the same key exists. Synchronous: call it inside the domain write that makes the work
 * necessary, so the job and its reason commit together.
 */
export function enqueueJob(storage: Storage, fence: Fence, kind: JobKind, input: EnqueueInput, now = Date.now()): { id: number; created: boolean } {
  return storage.transactionSync(() => {
    const repeatable = kind.repeatable ?? kind.effect !== 'external'
    const created = storage.sql.exec<{ id: number }>(
      `INSERT INTO donations_jobs (kind, dedupe_key, effect, repeatable, entity, entity_version, payload, due_at, max_attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING RETURNING id`,
      kind.name, input.key, kind.effect, repeatable ? 1 : 0, input.entity ?? null, input.entityVersion ?? null,
      JSON.stringify(input.payload ?? {}), input.dueAt ?? now, kind.maxAttempts ?? 5, now, now).toArray()[0]
    if (!created) return { id: storage.sql.exec<{ id: number }>('SELECT id FROM donations_jobs WHERE dedupe_key = ?', input.key).one().id, created: false }
    arm(storage, fence)
    return { id: created.id, created: true }
  })
}

/** Cancels a job that has not started. A leased job keeps running; its result is still recorded. */
export function cancelJob(storage: Storage, fence: Fence, key: string, now = Date.now()): boolean {
  return storage.transactionSync(() => {
    const changed = storage.sql.exec("UPDATE donations_jobs SET state = 'cancelled', finished_at = ?, updated_at = ? WHERE dedupe_key = ? AND state = 'pending'", now, now, key).rowsWritten > 0
    if (changed) arm(storage, fence)
    return changed
  })
}

/** Pauses or resumes `external` and `destructive` work. Resuming points the alarm at what is due. */
export function setDispatchPaused(storage: Storage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>, paused: boolean, userId: number | null, now = Date.now()) {
  storage.transactionSync(() => {
    storage.sql.exec('UPDATE donations_dispatch SET paused = ?, changed_at = ?, changed_by = ? WHERE id = 1', paused ? 1 : 0, now, userId)
    arm(storage, fenceOf(storage.sql, env))
  })
}

type Claimed = Job & { token: string }
type JobRow = { id: number; kind: string; entity: string | null; entity_version: number | null; payload: string; attempts: number }

/**
 * Recovers leases that ran out, then claims up to `batch` due runnable jobs, taking kinds in turn so one kind cannot
 * starve the others, and sets the wake-up for their lease end. `more`: due jobs were left for the next wake-up.
 */
export function claimJobs(storage: Storage, fence: Fence, limits: JobLimits = JOB_LIMITS, now = Date.now()): { jobs: Claimed[]; more: boolean } {
  return storage.transactionSync(() => {
    const sql = storage.sql
    // A repeatable job goes back to the queue (or fails once it used its attempts); any other may have had its
    // effect, so it waits for a person.
    sql.exec(`UPDATE donations_jobs SET
        state = CASE WHEN repeatable = 0 THEN 'unknown' WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END,
        last_error = CASE WHEN repeatable = 0 THEN 'Hasilnya tidak tercatat sebelum batas waktu. Periksa sebelum mengulang.'
          WHEN attempts >= max_attempts THEN 'Terhenti berulang kali sebelum selesai.' ELSE last_error END,
        finished_at = CASE WHEN repeatable = 0 OR attempts >= max_attempts THEN ? ELSE NULL END,
        due_at = ?, lease_token = NULL, lease_until = NULL, updated_at = ?
      WHERE state = 'leased' AND lease_until <= ?`, now, now, now, now)
    const effects = runnable(fence)
    const due = sql.exec<JobRow>(
      `SELECT id, kind, entity, entity_version, payload, attempts FROM (
         SELECT *, row_number() OVER (PARTITION BY kind ORDER BY due_at, id) AS turn FROM donations_jobs
         WHERE state = 'pending' AND due_at <= ? AND effect IN (${placeholders(effects)}))
       ORDER BY turn, due_at, id LIMIT ?`, now, ...effects, limits.batch + 1).toArray()
    const jobs = due.slice(0, limits.batch).map((row): Claimed => {
      const token = crypto.randomUUID()
      sql.exec("UPDATE donations_jobs SET state = 'leased', lease_token = ?, lease_until = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
        token, now + limits.leaseMs, now, row.id)
      return { id: row.id, kind: row.kind, entity: row.entity, entityVersion: row.entity_version, payload: JSON.parse(row.payload), attempts: row.attempts + 1, token }
    })
    arm(storage, fence)
    return { jobs, more: due.length > limits.batch }
  })
}

/** Exponential backoff with ±20% jitter. `attempts` counts the run that just failed. */
export function backoff(attempts: number, limits: JobLimits = JOB_LIMITS, random = Math.random): number {
  const base = Math.min(limits.backoffBaseMs * 2 ** Math.max(0, attempts - 1), limits.backoffMaxMs)
  return Math.round(base * (0.8 + random() * 0.4))
}

/** Records a run's result, if `token` still holds the lease. False when the lease was lost: the result is dropped. */
export function finishJob(storage: Storage, fence: Fence, id: number, token: string, result: JobResult, limits: JobLimits = JOB_LIMITS, now = Date.now()): boolean {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const row = sql.exec<{ attempts: number; max_attempts: number }>("SELECT attempts, max_attempts FROM donations_jobs WHERE id = ? AND state = 'leased' AND lease_token = ?", id, token).toArray()[0]
    if (!row) return false
    const set = (state: JobState, fields: { error?: string | null; ref?: string | null; dueAt?: number }) => sql.exec(
      `UPDATE donations_jobs SET state = ?, last_error = ?, provider_ref = coalesce(?, provider_ref), due_at = coalesce(?, due_at),
         finished_at = ?, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?`,
      state, fields.error ?? null, fields.ref ?? null, fields.dueAt ?? null, state === 'pending' ? null : now, now, id)
    if ('done' in result) set('succeeded', { ref: result.ref })
    else if ('unknown' in result) set('unknown', { error: result.unknown, ref: result.ref })
    else if ('fail' in result) set('failed', { error: result.fail })
    else if (row.attempts >= row.max_attempts) set('failed', { error: result.retry })
    else set('pending', { error: result.retry, dueAt: now + (result.after ?? backoff(row.attempts, limits)) })
    arm(storage, fence)
    return true
  })
}

/** Puts a claimed job that never started back in the queue, without counting the attempt. */
export function releaseJob(storage: Storage, fence: Fence, id: number, token: string, now = Date.now()): boolean {
  return storage.transactionSync(() => {
    const changed = storage.sql.exec("UPDATE donations_jobs SET state = 'pending', attempts = attempts - 1, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ? AND state = 'leased' AND lease_token = ?",
      now, id, token).rowsWritten > 0
    if (changed) arm(storage, fence)
    return changed
  })
}

/** Runs one job with its time limit. A throw or a timeout is a retry for repeatable work, otherwise `unknown`. */
async function execute(ctx: RpcContext, kinds: ReadonlyMap<string, JobKind>, job: Claimed, limits: JobLimits): Promise<JobResult> {
  const kind = kinds.get(job.kind)
  if (!kind) return { fail: `Jenis tugas tidak dikenal: ${job.kind}.` }
  const unclear = (error: string): JobResult => (kind.repeatable ?? kind.effect !== 'external') ? { retry: error } : { unknown: error }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>(resolve => { timer = setTimeout(() => { controller.abort(); resolve('timeout') }, limits.timeoutMs) })
  try {
    const result = await Promise.race([kind.run(job, { env: ctx.env, sql: ctx.sql, write: ctx.write, storage: ctx.storage, signal: controller.signal }), timeout])
    return result === 'timeout' ? unclear('Waktu habis sebelum ada jawaban.') : result
  } catch (error) {
    if (!isBusy(error)) console.error('donations job failed', job.kind, job.id, error instanceof Error ? error.message : error)
    return unclear(isBusy(error) ? 'Database sedang dibackup.' : 'Gagal dijalankan.')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The alarm: claims a batch, runs it `concurrency` at a time outside the lock, and records each result. A backup
 * holding the lock at wake-up moves the alarm `busyRetryMs` later (the alarm is not in the backed-up SQL). A result
 * that cannot be recorded (the lock again) is left to the lease's end.
 */
export async function runJobs(ctx: RpcContext, kinds: readonly JobKind[], limits: JobLimits = JOB_LIMITS, clock: () => number = Date.now) {
  const { storage, env } = ctx
  const started = clock()
  const fence = () => fenceOf(storage.sql, env)
  let claimed: { jobs: Claimed[]; more: boolean }
  try {
    claimed = await ctx.write(() => claimJobs(storage, fence(), limits, clock()))
  } catch (error) {
    if (!isBusy(error)) throw error
    await storage.setAlarm(clock() + limits.busyRetryMs)
    return
  }
  const byName = new Map(kinds.map(kind => [kind.name, kind]))
  const queue = [...claimed.jobs]
  const record = async (step: () => unknown) => {
    try { await ctx.write(step) } catch (error) { if (!isBusy(error)) throw error }
  }
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const current = job
      if (clock() - started >= limits.windowMs) { await record(() => releaseJob(storage, fence(), current.id, current.token, clock())); continue }
      const result = await execute(ctx, byName, current, limits)
      await record(() => finishJob(storage, fence(), current.id, current.token, result, limits, clock()))
    }
  }
  // Jobs left due (a full batch, released ones) keep the alarm in the past, so it fires again right after this one.
  await Promise.all(Array.from({ length: Math.min(limits.concurrency, queue.length) }, worker))
}

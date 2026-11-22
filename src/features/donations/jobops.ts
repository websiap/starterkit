// The job operator's view over the phase-0 job core (PLAN phase 5 item 1): the queue as a list, the review of
// `unknown` and `failed` work, and the manual re-run — with the duplicate-risk warning the PLAN asks for. An
// `unknown` job is one whose run may already have had an effect (its lease ran out, its result was never
// recorded), so re-running it must be an acknowledged decision, never a casual click. Administrators only.
import { adminActor } from './accounts'
import { arm, fenceOf, setDispatchPaused, type JobState } from './jobs'
import { jobActionInput, type DomainError, type JobOpsView, type JobRow } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

const SELECT = `SELECT id, kind, effect, dedupe_key, state, attempts, max_attempts, due_at, lease_until, last_error,
  provider_ref, created_at, updated_at, finished_at FROM donations_jobs`

const toRow = (row: {
  id: number; kind: string; effect: string; dedupe_key: string; state: string; attempts: number; max_attempts: number
  due_at: number; lease_until: number | null; last_error: string | null; provider_ref: string | null
  created_at: number; updated_at: number; finished_at: number | null
}): JobRow => ({
  id: row.id, kind: row.kind, effect: row.effect as JobRow['effect'], dedupeKey: row.dedupe_key,
  state: row.state as JobState, attempts: row.attempts, maxAttempts: row.max_attempts, dueAt: row.due_at,
  leaseUntil: row.lease_until, lastError: row.last_error, providerRef: row.provider_ref,
  createdAt: row.created_at, updatedAt: row.updated_at, finishedAt: row.finished_at,
})

/** The dispatch fence plus the queue. `state` filters; `open` means the work still ahead (pending, leased). */
export function jobOpsView(sql: SqlStorage, userId: number, state: 'open' | JobState | 'settled'): JobOpsView | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  const dispatch = sql.exec<{ paused: number }>('SELECT paused FROM donations_dispatch WHERE id = 1').one()
  const where = state === 'open' ? "state IN ('pending', 'leased')"
    : state === 'settled' ? "state IN ('succeeded', 'cancelled', 'failed')" : 'state = ?'
  const rows = (state === 'open' || state === 'settled'
    ? sql.exec<Parameters<typeof toRow>[0]>(`${SELECT} WHERE ${where} ORDER BY updated_at DESC LIMIT 200`).toArray()
    : sql.exec<Parameters<typeof toRow>[0]>(`${SELECT} WHERE state = ? ORDER BY updated_at DESC LIMIT 200`, state).toArray())
    .map(toRow)
  const counts = sql.exec<{ state: string; n: number }>('SELECT state, count(*) AS n FROM donations_jobs GROUP BY state').toArray()
  const byState: Record<JobState, number> = { pending: 0, leased: 0, succeeded: 0, failed: 0, unknown: 0, cancelled: 0 }
  for (const row of counts) byState[row.state as JobState] = row.n
  return { paused: dispatch.paused === 1, jobs: rows, counts: byState }
}

/** Puts a `failed` or `unknown` job back in the queue. A `failed` one never ran its effect to completion, so a
 *  plain retry is safe; an `unknown` one may have — the caller must acknowledge that risk explicitly (`ack`).
 *  A job still leased or already done is refused. */
export function retryJob(storage: Storage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>, userId: number, id: number, value: unknown): JobOpsView | DomainError {
  const input = jobActionInput(value)
  if (!input || input.action !== 'retry') return { error: 'Input tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const job = sql.exec<{ state: string; kind: string; dedupe_key: string }>(
      'SELECT state, kind, dedupe_key FROM donations_jobs WHERE id = ?', id).toArray()[0]
    if (!job) return { error: 'Pekerjaan tidak ditemukan.', status: 404 }
    if (job.state !== 'failed' && job.state !== 'unknown') {
      return { error: 'Hanya pekerjaan gagal atau unknown yang bisa dijalankan ulang.', status: 409 }
    }
    if (job.state === 'unknown' && !input.ack) {
      return { error: 'Pekerjaan unknown mungkin sudah berdampak. Centang konfirmasi risiko duplikat untuk melanjutkan.', status: 409 }
    }
    const now = Date.now()
    sql.exec(`UPDATE donations_jobs SET state = 'pending', attempts = 0, due_at = ?, lease_token = NULL, lease_until = NULL,
      updated_at = ? WHERE id = ?`, now, now, id)
    sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, ?, ?, ?, ?, ?)',
      now, actor.userId, actor.name, 'job.retried', `job:${job.kind}`, job.dedupe_key.slice(0, 120))
    arm(storage, fenceOf(sql, env))
    return jobOpsView(sql, userId, 'open') as JobOpsView
  })
}

/** Cancels a job that has not started (still pending). A leased job keeps running; its result is recorded. */
export function cancelJobById(storage: Storage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>, userId: number, id: number): JobOpsView | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const job = sql.exec<{ state: string; kind: string; dedupe_key: string }>(
      'SELECT state, kind, dedupe_key FROM donations_jobs WHERE id = ?', id).toArray()[0]
    if (!job) return { error: 'Pekerjaan tidak ditemukan.', status: 404 }
    if (job.state !== 'pending') return { error: 'Hanya pekerjaan yang belum berjalan bisa dibatalkan.', status: 409 }
    const now = Date.now()
    sql.exec(`UPDATE donations_jobs SET state = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ? AND state = 'pending'`, now, now, id)
    sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, ?, ?, ?, ?, ?)',
      now, actor.userId, actor.name, 'job.cancelled', `job:${job.kind}`, job.dedupe_key.slice(0, 120))
    arm(storage, fenceOf(sql, env))
    return jobOpsView(sql, userId, 'open') as JobOpsView
  })
}

/** Pauses or resumes the whole dispatch (the fence): paused, only internal work runs. */
export function setDispatch(storage: Storage, env: Pick<Cloudflare.Env, 'DONATIONS_EFFECTS_ENABLED'>, userId: number, paused: unknown): JobOpsView | DomainError {
  if (paused !== true && paused !== false) return { error: 'Input tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const now = Date.now()
    sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, ?, ?, ?, ?, ?)',
      now, actor.userId, actor.name, paused ? 'dispatch.paused' : 'dispatch.resumed', 'dispatch', '')
    setDispatchPaused(storage, env, paused, userId, now)
    return jobOpsView(sql, userId, 'open') as JobOpsView
  })
}

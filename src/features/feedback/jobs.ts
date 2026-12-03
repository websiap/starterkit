// Background work through `fb_jobs` (docs/feedback/SPEC.md, "Background work"), the `usecase/ruangtim` approach: writes
// add or remove jobs in the same block as their change; `afterWrite` points the Durable Object's alarm at the earliest
// one; the alarm runs due jobs one step at a time under the write lock (`ctx.write`). Phase 3 has one kind: a snoozed
// conversation wakes up. Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'
import { changed } from './live'

export const JOB_KINDS = ['snooze_wake'] as const
export type JobKind = (typeof JOB_KINDS)[number]

type JobRow = { id: number; product_id: number | null; kind: JobKind; run_at: number; payload: string; attempts: number }

/** Sets the job of `kind` about conversation `ref` to run at `runAt`, replacing an earlier one; null removes it. */
export function setConversationJob(sql: SqlStorage, kind: JobKind, productId: number, conversationId: number, runAt: number | null) {
  sql.exec("DELETE FROM fb_jobs WHERE kind = ? AND json_extract(payload, '$.conversation') = ?", kind, conversationId)
  if (runAt !== null) {
    sql.exec('INSERT INTO fb_jobs (product_id, kind, run_at, payload) VALUES (?, ?, ?, ?)', productId, kind, runAt, JSON.stringify({ conversation: conversationId }))
  }
}

/** Removes every job about a conversation (it was deleted). */
export const dropConversationJobs = (sql: SqlStorage, conversationId: number) =>
  sql.exec("DELETE FROM fb_jobs WHERE json_extract(payload, '$.conversation') = ?", conversationId)

const nextJobAt = (sql: SqlStorage): number | null => sql.exec<{ at: number | null }>('SELECT min(run_at) AS at FROM fb_jobs').one().at

// The alarm time this object last set, per storage (tests run several objects in one isolate): saves a storage call
// on every write when nothing moved.
const alarms = new WeakMap<DurableObjectStorage, number | null>()

/** Points the alarm at the earliest job, or clears it. */
export function scheduleAlarm(storage: DurableObjectStorage) {
  const next = nextJobAt(storage.sql)
  if (alarms.has(storage) && alarms.get(storage) === next) return
  alarms.set(storage, next)
  if (next === null) void storage.deleteAlarm()
  else void storage.setAlarm(Math.max(next, Date.now()))
}

/** A snoozed conversation whose time came goes back to Perlu dibalas. */
function wake(sql: SqlStorage, job: JobRow, now: number) {
  const { conversation } = JSON.parse(job.payload) as { conversation: number }
  const changedRows = sql.exec(`UPDATE fb_conversations SET status = 'open', snooze_until = NULL, last_seq = last_seq + 1
    WHERE id = ? AND status = 'snoozed' AND snooze_until <= ? RETURNING id`, conversation, now).toArray().length
  if (changedRows) changed(sql, conversation)
}

const BATCH = 50

/**
 * The alarm: runs due jobs, each in its own locked step; a failing job retries after a minute, three times. The due
 * jobs are read under the lock too, so the alarm always waits for a running backup.
 */
export async function runAlarm(ctx: RpcContext) {
  alarms.delete(ctx.storage)
  const now = Date.now()
  const due = await ctx.write(() => ctx.sql.exec<JobRow>('SELECT id, product_id, kind, run_at, payload, attempts FROM fb_jobs WHERE run_at <= ? ORDER BY run_at, id LIMIT ?', now, BATCH).toArray())
  for (const job of due) {
    await ctx.write(() => ctx.storage.transactionSync(() => {
      if (!ctx.sql.exec('SELECT 1 FROM fb_jobs WHERE id = ?', job.id).toArray().length) return
      try {
        if (job.kind === 'snooze_wake') wake(ctx.sql, job, now)
        ctx.sql.exec('DELETE FROM fb_jobs WHERE id = ?', job.id)
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 500)
        if (job.attempts >= 3) ctx.sql.exec('DELETE FROM fb_jobs WHERE id = ?', job.id)
        else ctx.sql.exec('UPDATE fb_jobs SET attempts = attempts + 1, last_error = ?, run_at = ? WHERE id = ?', message, now + 60_000, job.id)
      }
    }))
  }
  scheduleAlarm(ctx.storage)
}

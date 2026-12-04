// Background work through `fb_jobs` (docs/feedback/SPEC.md, "Background work"), the `usecase/ruangtim` approach: writes
// add or remove jobs in the same block as their change; `afterWrite` points the Durable Object's alarm at the earliest
// one; the alarm runs due jobs one step at a time under the write lock (`ctx.write`). Kinds: a snoozed conversation
// wakes up (`inbox.ts`), an AI run that never ended fails (`turns.ts`), a website is read one page per step
// (`web.ts`, which fetches between its locked steps), the semantic index catches up with the chunks (`semantic.ts`,
// which calls Workers AI and Vectorize between its locked steps). Runs inside the Durable Object.
import type { RpcContext } from '@/server/plugin'

export const JOB_KINDS = ['snooze_wake', 'run_timeout', 'web_crawl', 'vector_sync'] as const
export type JobKind = (typeof JOB_KINDS)[number]

type JobRow = { id: number; product_id: number | null; kind: JobKind; run_at: number; payload: string; attempts: number }

/** What a conversation's job is about: the conversation, and the run of a `run_timeout`. */
export type JobPayload = { conversation: number; run?: number }
/** Runs one due conversation job inside its locked step. Throwing retries it later. */
export type JobHandler = (sql: SqlStorage, payload: JobPayload, now: number) => void
/**
 * Runs one due job that calls the network: it takes the lock for each of its writes with `ctx.write` and keeps its job
 * itself (moves it later or removes it). Throwing retries it later.
 */
export type StepsHandler<Payload> = { steps: (ctx: RpcContext, payload: Payload) => Promise<void> }
type Handlers = { snooze_wake: JobHandler; run_timeout: JobHandler; web_crawl: StepsHandler<{ site: number }>; vector_sync: StepsHandler<Record<string, never>> }

/** Sets the job of `kind` about conversation `ref` to run at `runAt`, replacing an earlier one; null removes it. */
export function setConversationJob(sql: SqlStorage, kind: JobKind, productId: number, conversationId: number, runAt: number | null, extra: Omit<JobPayload, 'conversation'> = {}) {
  sql.exec("DELETE FROM fb_jobs WHERE kind = ? AND json_extract(payload, '$.conversation') = ?", kind, conversationId)
  if (runAt !== null) {
    sql.exec('INSERT INTO fb_jobs (product_id, kind, run_at, payload) VALUES (?, ?, ?, ?)', productId, kind, runAt, JSON.stringify({ conversation: conversationId, ...extra }))
  }
}

/** Sets the `web_crawl` job of a website to run at `runAt`, replacing an earlier one; null removes it. */
export function setSiteJob(sql: SqlStorage, productId: number, siteId: number, runAt: number | null) {
  sql.exec("DELETE FROM fb_jobs WHERE kind = 'web_crawl' AND json_extract(payload, '$.site') = ?", siteId)
  if (runAt !== null) sql.exec("INSERT INTO fb_jobs (product_id, kind, run_at, payload) VALUES (?, 'web_crawl', ?, ?)", productId, runAt, JSON.stringify({ site: siteId }))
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

const BATCH = 50

/**
 * The alarm: runs due jobs, each in its own locked step; a failing job retries after a minute, three times. The due
 * jobs are read under the lock too, so the alarm always waits for a running backup.
 */
export async function runAlarm(ctx: RpcContext, handlers: Handlers) {
  alarms.delete(ctx.storage)
  const now = Date.now()
  const due = await ctx.write(() => ctx.sql.exec<JobRow>('SELECT id, product_id, kind, run_at, payload, attempts FROM fb_jobs WHERE run_at <= ? ORDER BY run_at, id LIMIT ?', now, BATCH).toArray())
  const retry = (job: JobRow, error: unknown) => {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500)
    if (job.attempts >= 3) ctx.sql.exec('DELETE FROM fb_jobs WHERE id = ?', job.id)
    else ctx.sql.exec('UPDATE fb_jobs SET attempts = attempts + 1, last_error = ?, run_at = ? WHERE id = ?', message, now + 60_000, job.id)
  }
  for (const job of due) {
    const handler = handlers[job.kind]
    const payload = JSON.parse(job.payload)
    if (typeof handler === 'object') {
      await (handler.steps as (ctx: RpcContext, payload: unknown) => Promise<void>)(ctx, payload).catch(error => ctx.write(() => {
        if (ctx.sql.exec('SELECT 1 FROM fb_jobs WHERE id = ?', job.id).toArray().length) retry(job, error)
      }))
      continue
    }
    await ctx.write(() => ctx.storage.transactionSync(() => {
      if (!ctx.sql.exec('SELECT 1 FROM fb_jobs WHERE id = ?', job.id).toArray().length) return
      try {
        handler(ctx.sql, payload as JobPayload, now)
        ctx.sql.exec('DELETE FROM fb_jobs WHERE id = ?', job.id)
      } catch (error) {
        retry(job, error)
      }
    }))
  }
  scheduleAlarm(ctx.storage)
}

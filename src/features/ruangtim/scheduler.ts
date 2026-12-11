// The plugin's alarm (SPEC "Scheduler"): takes due jobs in batches of 50 and runs each in its own step under the
// backup write lock (`ctx.write`), in one transaction; a job stores its next run in that same step. R2 work (copying a
// recurring card's attachments, purging deleted files) happens between steps, outside the lock. A failure retries
// after 1, 5, then 30 minutes, then records the error and skips to the next scheduled run. Never runs inside a
// `write(...)` method. Runs inside the Durable Object.
import { activityDays } from './activity'
import { deliverDue } from '@/features/mail/server'
import type { RpcContext } from '@/server/plugin'
import { clockNow } from './clock'
import { COMM_LIMITS } from './contract-comm'
import type { FileCopy } from './cards'
import { runCheckinRound } from './checkins'
import { runEventReminder, scheduleEventReminder } from './events'
import { alarmFired, dueJobs, jobById, jobsReady, recordFailure, scheduleAlarm, setJob, type JobRow } from './jobs'
import { timeZoneOf } from './members'
import { schedulePostClose } from './posts'
import { changed, flush, forget, pendingMark } from './realtime'
import { nextCheckinAt } from './recurrence'
import { runCardRecurrence, skipCardRecurrence } from './recurring'
import { nextDueReminder, runDueReminders } from './reminders'

const BATCH = 50
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Deleted files stay in R2 this long (an "Urungkan" or a mistaken delete can still be fixed by hand). */
export const FILE_PURGE_DAYS = 7
/** Notifications are kept this long (SPEC "Shared"). */
export const NOTIFICATION_DAYS = 90
const PURGE_BATCH = 100

type Outcome = { next: number | null; files?: FileCopy[] }

/** One job's work, inside its step's transaction. */
function handle(sql: SqlStorage, job: JobRow, now: number): Outcome {
  switch (job.kind) {
    case 'card_recurrence': return runCardRecurrence(sql, job.ref_id, job.run_at, now)
    case 'checkin_round': return { next: runCheckinRound(sql, job.ref_id, job.run_at, now) }
    case 'event_reminder': return { next: runEventReminder(sql, job.ref_id, now) }
    case 'post_close': return { next: closePost(sql, job.ref_id, now) }
    case 'due_reminder': return { next: runDueReminders(sql, now) }
    case 'retention_sweep': return { next: sweep(sql, now) }
    case 'file_purge': return { next: now + DAY } // handled by purgeFiles; a stray row just waits a day
  }
}

/** Where a job goes after its last retry failed: its next scheduled run (or nowhere). */
function skipTo(sql: SqlStorage, job: JobRow, now: number): number | null {
  switch (job.kind) {
    case 'card_recurrence': return skipCardRecurrence(sql, job.ref_id, now)
    case 'checkin_round': {
      const row = sql.exec<{ days: string; time: string; paused: number; archived_at: number | null }>('SELECT days, time, paused, archived_at FROM rt_checkins WHERE id = ?', job.ref_id).toArray()[0]
      if (!row || row.paused || row.archived_at !== null) return null
      const next = nextCheckinAt(JSON.parse(row.days) as number[], row.time, now, timeZoneOf(sql))
      sql.exec('UPDATE rt_checkins SET next_round_at = ? WHERE id = ?', next, job.ref_id)
      return next
    }
    case 'event_reminder': {
      sql.exec('UPDATE rt_events SET reminded_until = max(reminded_until, ?) WHERE id = ?', now, job.ref_id)
      return null // scheduleEventReminder below sets the next one
    }
    case 'post_close': return null
    default: return now + HOUR
  }
}

/** The `post_close` job: an announcement whose closing time came is finished (it already counts as such; this records it). */
function closePost(sql: SqlStorage, postId: number, now: number): null {
  const post = sql.exec<{ room_id: number; closes_at: number | null }>('SELECT room_id, closes_at FROM rt_posts WHERE id = ? AND closed_at IS NULL', postId).toArray()[0]
  if (post?.closes_at != null && post.closes_at <= now) {
    sql.exec('UPDATE rt_posts SET closed_at = ? WHERE id = ?', post.closes_at, postId)
    changed(sql, { t: 'room', roomId: post.room_id, what: 'posts', item: { type: 'post', id: postId } })
  }
  return null
}

/** The `retention_sweep` job: old notifications, document versions, and activity rows. Daily. */
function sweep(sql: SqlStorage, now: number): number {
  sql.exec('DELETE FROM rt_notifications WHERE created_at < ?', now - NOTIFICATION_DAYS * DAY)
  sql.exec('DELETE FROM rt_activity WHERE created_at < ?', now - activityDays(sql) * DAY)
  sql.exec('DELETE FROM rt_doc_versions WHERE saved_at < ?', now - COMM_LIMITS.versionDays * DAY)
  return now + DAY
}

/**
 * Makes sure the job table holds every recurring thing: on a new database (or one restored from a backup, which leaves
 * rt_jobs empty), rebuilds it from the tables it summarizes. Cheap when intact (one indexed lookup).
 */
export function ensureJobs(sql: SqlStorage, now = clockNow()) {
  if (jobsReady(sql)) return
  setJob(sql, 'retention_sweep', 0, now + HOUR)
  setJob(sql, 'file_purge', 0, now + HOUR)
  const due = nextDueReminder(sql)
  if (due !== null) setJob(sql, 'due_reminder', 0, due)
  for (const row of sql.exec<{ id: number; next_run_at: number }>('SELECT id, next_run_at FROM rt_recurrences WHERE active = 1 AND next_run_at IS NOT NULL').toArray()) {
    setJob(sql, 'card_recurrence', row.id, row.next_run_at)
  }
  for (const row of sql.exec<{ id: number; next_round_at: number }>('SELECT id, next_round_at FROM rt_checkins WHERE paused = 0 AND archived_at IS NULL AND next_round_at IS NOT NULL').toArray()) {
    setJob(sql, 'checkin_round', row.id, row.next_round_at)
  }
  for (const row of sql.exec<{ id: number }>('SELECT id FROM rt_events WHERE archived_at IS NULL').toArray()) scheduleEventReminder(sql, row.id, now)
  for (const row of sql.exec<{ id: number }>('SELECT id FROM rt_posts WHERE closes_at IS NOT NULL AND closed_at IS NULL').toArray()) schedulePostClose(sql, row.id)
}

/** One step under the lock, in one transaction; the sockets hear what it changed (nothing when it threw). */
async function step<T>(ctx: RpcContext, work: () => T): Promise<T> {
  return ctx.write(() => {
    const mark = pendingMark(ctx.sql)
    try {
      const result = ctx.storage.transactionSync(work)
      flush(ctx.state, ctx.sql)
      return result
    } catch (error) {
      forget(ctx.sql, mark)
      throw error
    }
  })
}

/** Copies R2 objects (a recurring card's attachments). A missing source is skipped. */
async function copyObjects(env: Cloudflare.Env, files: FileCopy[]) {
  for (const file of files) {
    const object = await env.FILES.get(file.from)
    if (object) await env.FILES.put(file.to, object.body, { httpMetadata: object.httpMetadata })
  }
}

/** The `file_purge` job: R2 objects of files deleted more than a week ago, then their rows. */
async function purgeFiles(ctx: RpcContext, now: number) {
  const rows = ctx.sql.exec<{ id: number; key: string }>('SELECT id, key FROM rt_files WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY id LIMIT ?',
    now - FILE_PURGE_DAYS * DAY, PURGE_BATCH).toArray()
  if (rows.length) await ctx.env.FILES.delete(rows.map(row => row.key))
  await step(ctx, () => {
    if (rows.length) ctx.sql.exec(`DELETE FROM rt_files WHERE id IN (${rows.map(() => '?').join(', ')}) AND deleted_at IS NOT NULL`, ...rows.map(row => row.id))
    // A full batch: more are waiting.
    setJob(ctx.sql, 'file_purge', 0, rows.length === PURGE_BATCH ? now : now + DAY)
  })
}

/** Runs one due job: its work in a step, R2 work after, a failure recorded in a step of its own. */
async function runJob(ctx: RpcContext, id: number, now: number) {
  try {
    // Reading needs no lock; the purge takes it for its own step after the R2 call.
    if (jobById(ctx.sql, id)?.kind === 'file_purge') {
      await purgeFiles(ctx, now)
      return
    }
    const outcome = await step(ctx, () => {
      // Read again under the lock: a write since the batch was taken may have moved or removed it.
      const job = jobById(ctx.sql, id)
      if (!job || job.run_at > now) return null
      const result = handle(ctx.sql, job, now)
      if (result.next === null) ctx.sql.exec('DELETE FROM rt_jobs WHERE id = ?', id)
      else ctx.sql.exec('UPDATE rt_jobs SET run_at = ?, attempts = 0, last_error = NULL WHERE id = ?', Math.max(result.next, now + 1), id)
      return result
    })
    if (outcome?.files?.length) await copyObjects(ctx.env, outcome.files)
  } catch (error) {
    console.error('ruangtim job failed', id, error)
    await step(ctx, () => {
      const job = jobById(ctx.sql, id)
      if (!job) return
      recordFailure(ctx.sql, job, error, job.attempts < 3 ? null : skipTo(ctx.sql, job, now), now)
      if (job.kind === 'event_reminder' && job.attempts >= 3) scheduleEventReminder(ctx.sql, job.ref_id, now)
    })
  }
}

/** The alarm: due jobs in batches until none is left (or a batch made no progress), then the next alarm. */
export async function runAlarm(ctx: RpcContext) {
  alarmFired(ctx.storage)
  await step(ctx, () => ensureJobs(ctx.sql))
  const now = clockNow()
  for (let round = 0; round < 20; round++) {
    const due = dueJobs(ctx.sql, now, BATCH)
    if (!due.length) break
    for (const job of due) await runJob(ctx, job.id, now)
    if (due.length < BATCH) break
  }
  // Mail queued by invitations (and anything else using the mail plugin): the plugin owns the alarm, so it delivers.
  try { await deliverDue(ctx) } catch (error) { console.error('Mail delivery failed:', error) }
  scheduleAlarm(ctx.storage)
}

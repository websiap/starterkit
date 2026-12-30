// The Durable Object's one alarm: due jobs (schedules, bulk starts, webhook deliveries, Telegram messages, replaced
// files), reminders, and the mail outbox.
// It takes the write lock per step and never holds it across the network. jobs.ts says when it fires next.

import { deliverDue, nextMailDue, type Transport } from '@/features/mail/server'
import type { RpcContext } from '@/server/plugin'
import { failBatch, runBatch } from './batch'
import { alarmFired, dueJobs, jobById, retryLater, scheduleAlarm, type JobRow } from './jobs'
import { flush } from './realtime'
import { nextReminderAt, sendReminders } from './reminders'
import { runSchedule, skipSchedule } from './schedules'
import { sendTelegrams } from './telegram'
import { pruneDeliveries, sendDeliveries, type Fetcher } from './webhooks'

/** Steps, webhook deliveries, and Telegram messages of one alarm; it comes back at once when more is due. The Free Plan
 * allows 50 outside requests per run, and the mail outbox needs some too. */
const STEPS = 40
const DELIVERIES = 25
const CHATS = 15
/** Notices read for those messages: several for one person go out as one message. */
const NOTICES = 200
/** Uploads whose replaced files are deleted in one alarm. */
const FILES = 20
const PAUSE = 60_000

/** One step under the lock, in one transaction; open pages hear what it changed. */
const step = <T>(ctx: RpcContext, work: () => T): Promise<T> =>
  ctx.write(() => {
    const result = ctx.storage.transactionSync(work)
    flush(ctx.state, ctx.sql, false)
    return result
  })

/** One job's work; returns when it runs next, or null when it is done. */
const handle = (sql: SqlStorage, job: JobRow, now: number) => (job.kind === 'schedule' ? runSchedule(sql, job, now) : runBatch(sql, job, now))

function moveJob(sql: SqlStorage, id: number, next: number | null): void {
  if (next === null) sql.exec('DELETE FROM ak_jobs WHERE id = ?', id)
  else sql.exec('UPDATE ak_jobs SET run_at = ?, attempts = 0, last_error = NULL WHERE id = ?', next, id)
}

async function runJob(ctx: RpcContext, id: number, now: number): Promise<void> {
  try {
    await step(ctx, () => {
      // Read under the lock: a write since the list was made may have moved or removed the job.
      const job = jobById(ctx.sql, id)
      if (job && job.run_at <= now) moveJob(ctx.sql, id, handle(ctx.sql, job, now))
    })
  } catch (error) {
    console.error('AlurKerja job failed', id, error)
    const message = error instanceof Error ? error.message : String(error)
    await step(ctx, () => {
      const job = jobById(ctx.sql, id)
      if (!job || retryLater(ctx.sql, job, message, now)) return
      if (job.kind === 'schedule') {
        moveJob(ctx.sql, id, skipSchedule(ctx.sql, job, message, now))
      } else {
        failBatch(ctx.sql, job, now)
        moveJob(ctx.sql, id, null)
      }
    })
  }
}

/** Deletes the R2 objects of replaced files (files.ts). One that cannot be deleted stays, and is named in the Worker's log. */
async function deleteObjects(ctx: RpcContext, now: number): Promise<void> {
  for (const job of dueJobs(ctx.sql, now, ['file_delete'], FILES)) {
    const { keys } = JSON.parse(job.payload_json) as { keys: string[] }
    let failure: string | null = null
    try {
      await ctx.env.FILES.delete(keys)
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
    }
    await ctx.write(() => ctx.storage.transactionSync(() => {
      if (failure !== null && retryLater(ctx.sql, job, failure, now)) return
      if (failure !== null) console.error('AlurKerja: replaced files stay in R2', keys, failure)
      moveJob(ctx.sql, job.id, null)
    }))
  }
}

/** The alarm. Tests pass `via` instead of the network. */
export async function runAlarm(ctx: RpcContext, via: { fetcher?: Fetcher; transport?: Transport; clock?: () => number } = {}): Promise<void> {
  const { fetcher = (url, init) => fetch(url, init), clock = Date.now } = via
  alarmFired(ctx.storage)
  let earliest = 0
  try {
    for (let i = 0; i < STEPS; i++) {
      const job = dueJobs(ctx.sql, clock(), ['schedule', 'run_batch'], 1)[0]
      if (!job) break
      await runJob(ctx, job.id, clock())
    }
    if ((nextReminderAt(ctx.sql) ?? Infinity) <= clock()) await step(ctx, () => sendReminders(ctx.sql, clock()))
    await sendDeliveries(ctx, dueJobs(ctx.sql, clock(), ['webhook'], DELIVERIES), fetcher, clock)
    await sendTelegrams(ctx, dueJobs(ctx.sql, clock(), ['telegram'], NOTICES), CHATS, fetcher, clock)
    await deleteObjects(ctx, clock())
    // This step also tells open pages about a chat that was unlinked above.
    await step(ctx, () => pruneDeliveries(ctx.sql, clock()))
    if ((nextMailDue(ctx.sql) ?? Infinity) <= clock()) await deliverDue(ctx, via.transport, clock)
  } catch (error) {
    // Whatever failed is still due: wait a little instead of firing again at once.
    console.error('AlurKerja alarm failed', error)
    earliest = clock() + PAUSE
  }
  scheduleAlarm(ctx.storage, Math.max(clock(), earliest))
}

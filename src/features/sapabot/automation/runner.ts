// Durable Object `alarm` dispatcher: claims due `sb_jobs` under ctx.write, runs network stages outside lock,
// finishes jobs under ctx.write, and re-enqueues recurring maintenance schedules.
import type { RpcContext } from '@/server/plugin'
import { database } from '@/server/db'
import { deliverDue, nextMailDue } from '@/features/mail/server'
import { getSetting } from '@/features/settings/read'
import {
  claimDueJobs,
  enqueueJob,
  finishJob,
  FOLLOWUP_INTERVAL_MS,
  nextDailyRunAt,
  WATCHDOG_INTERVAL_MS,
  type JobRow,
} from '../jobs'
import { analyzePendingConversations } from './insights'
import { autoApplyCopilot, runFlywheel } from './flywheel'
import { runFollowups } from './followup'
import { PURGE_BATCH, PURGE_PER_NIGHT } from './db'
import { checkBotHealth } from './watchdog'
import { syncIfEnabled } from '../kb/semantic'

async function runOneJob(ctx: RpcContext, job: JobRow): Promise<void> {
  const { env } = ctx
  if (job.kind === 'mail_delivery') {
    await deliverDue(ctx)
    return
  }
  if (job.kind === 'watchdog_check') {
    await checkBotHealth(env)
    return
  }
  if (job.kind === 'followup_sweep') {
    await runFollowups(env)
    return
  }
  if (job.kind === 'nightly_maintenance') {
    const db = database(env)
    for (let deleted = 0; deleted < PURGE_PER_NIGHT; deleted += PURGE_BATCH) {
      if ((await db.sapabotPurgeOldMessages(PURGE_BATCH)) < PURGE_BATCH) break
    }
    await db.sapabotForgetOldJobs()
    await db.sapabotForgetOldWaIds()
    await syncIfEnabled(env)
    // These three ask the owner's paid AI, or apply what it proposed: only when the owner chose so. The claims keep the
    // buttons from doing the same work at the same time.
    if (!getSetting(ctx.sql, 'sapabot.nightlyAnalysis')) return
    await db.sapabotClaimAiRun('analysis')
    await analyzePendingConversations(env, { limit: 30 }).catch(err => console.error('[nightly/insights]', err))
    await db.sapabotEndAiRun('analysis')
    await db.sapabotClaimAiRun('improvement')
    await runFlywheel(env).catch(err => console.error('[nightly/flywheel]', err))
    await db.sapabotEndAiRun('improvement')
    await autoApplyCopilot(env).catch(err => console.error('[nightly/copilot]', err))
    await syncIfEnabled(env)
  }
}

/** Plans the next run of a recurring job, also after one that failed for good: a bad night must not end the schedule. */
function scheduleNext(ctx: RpcContext, job: JobRow) {
  const now = Date.now()
  if (job.kind === 'watchdog_check') {
    enqueueJob(ctx.storage, { kind: 'watchdog_check', entity: 'recurring', runAt: now + WATCHDOG_INTERVAL_MS }, now)
  } else if (job.kind === 'followup_sweep') {
    enqueueJob(ctx.storage, { kind: 'followup_sweep', entity: 'recurring', runAt: now + FOLLOWUP_INTERVAL_MS }, now)
  } else if (job.kind === 'nightly_maintenance') {
    const hourWib = getSetting(ctx.sql, 'sapabot.nightlyHourWib')
    enqueueJob(ctx.storage, { kind: 'nightly_maintenance', entity: 'recurring', runAt: nextDailyRunAt(hourWib, now) }, now)
  } else if (job.kind === 'mail_delivery') {
    // A mail that the server did not take is tried again when it is due.
    const due = nextMailDue(ctx.sql)
    if (due !== null) enqueueJob(ctx.storage, { kind: 'mail_delivery', entity: 'retry', runAt: due }, now)
  }
}

export async function runAlarm(ctx: RpcContext): Promise<void> {
  const now = Date.now()
  const due = await ctx.write(() => claimDueJobs(ctx.storage, now, 5))
  for (const job of due) {
    try {
      await runOneJob(ctx, job)
      await ctx.write(() => {
        finishJob(ctx.storage, job, { ok: true })
        scheduleNext(ctx, job)
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await ctx.write(() => {
        finishJob(ctx.storage, job, { ok: false, error: msg })
        if (job.attempts >= job.max_attempts && job.entity === 'recurring') scheduleNext(ctx, job)
      })
    }
  }
}

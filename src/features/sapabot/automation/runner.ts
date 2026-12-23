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
import { checkBotHealth } from './watchdog'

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
    await database(env).sapabotPurgeOldMessages()
    await analyzePendingConversations(env, { limit: 30 }).catch(err => console.error('[nightly/insights]', err))
    await runFlywheel(env).catch(err => console.error('[nightly/flywheel]', err))
    await autoApplyCopilot(env).catch(err => console.error('[nightly/copilot]', err))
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
        // Re-schedule recurring jobs cleanly
        const doneAt = Date.now()
        if (job.kind === 'watchdog_check') {
          enqueueJob(ctx.storage, { kind: 'watchdog_check', entity: 'recurring', runAt: doneAt + WATCHDOG_INTERVAL_MS }, doneAt)
        } else if (job.kind === 'followup_sweep') {
          enqueueJob(ctx.storage, { kind: 'followup_sweep', entity: 'recurring', runAt: doneAt + FOLLOWUP_INTERVAL_MS }, doneAt)
        } else if (job.kind === 'nightly_maintenance') {
          const hourWib = getSetting(ctx.sql, 'sapabot.nightlyHourWib')
          enqueueJob(
            ctx.storage,
            { kind: 'nightly_maintenance', entity: 'recurring', runAt: nextDailyRunAt(hourWib, doneAt) },
            doneAt,
          )
        } else if (job.kind === 'mail_delivery') {
          // A mail that the server did not take is tried again when it is due.
          const due = nextMailDue(ctx.sql)
          if (due !== null) enqueueJob(ctx.storage, { kind: 'mail_delivery', entity: 'retry', runAt: due }, doneAt)
        }
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await ctx.write(() => finishJob(ctx.storage, job, { ok: false, error: msg }))
    }
  }
}

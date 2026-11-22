import type { RpcContext } from '@/server/plugin'
import { deleteObjects } from './files'
import { purgeTrash, retentionSeconds } from './server'

// The daily purge of the trash (docs/mailbox/SPEC.md "Trash purge"): the `alarm` hook.

const DAY_MS = 24 * 60 * 60 * 1000

/** Books the first run when none is set. Scheduling does not write tables, so `init` may do it. */
export function bookAlarm(ctx: RpcContext) {
  void ctx.state.storage.getAlarm().then(at => at === null ? ctx.state.storage.setAlarm(Date.now() + DAY_MS) : undefined)
}

/**
 * Deletes trashed mail older than the retention, one batch per write, and each batch's R2 files after its rows. An
 * error is logged, not rethrown (the runtime would retry at once); the next run is booked either way.
 */
export async function alarm(ctx: RpcContext) {
  try {
    for (;;) {
      const { keys, more } = await ctx.write(() => purgeTrash(ctx.sql, Math.floor(Date.now() / 1000) - retentionSeconds(ctx.sql)))
      await deleteObjects(ctx.env.MAIL, keys)
      if (!more) break
    }
  } catch (error) {
    console.error('mailbox: trash purge failed', error)
  } finally {
    await ctx.state.storage.setAlarm(Date.now() + DAY_MS)
  }
}

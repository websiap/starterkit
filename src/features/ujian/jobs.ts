// The Durable Object's one alarm: submits attempts nobody submitted in time (SPEC 8), and once a night removes files
// that nothing mentions (SPEC 3).
import type { RpcContext } from '@/server/plugin'
import { dueOf, nextDue, submitOverdue } from './attempts'
import { giveBack, takeUnused } from './files'
import { flush } from './live'

// When the alarm is set for, kept in memory so 300 starts write it once. Lost on a restart, then simply set again.
const planned = new WeakMap<SqlStorage, number>()

const HOUR = 3600_000, NIGHT = 20 * HOUR // 03.00 WIB
/** The next night, while there are files to look at. Worked out from the clock, so there is nothing to remember. */
const nextNight = (sql: SqlStorage, now: number) => sql.exec('SELECT 1 FROM ujian_files LIMIT 1').toArray().length ? Math.floor((now - NIGHT) / (24 * HOUR)) * 24 * HOUR + NIGHT + 24 * HOUR : null
const isNight = (now: number) => (now - NIGHT) % (24 * HOUR) < HOUR

/** Sets the alarm when somebody's time ends before it. Call after a write that starts an attempt (`started`) or moves deadlines. */
export function plan({ sql, storage }: Pick<RpcContext, 'sql' | 'storage'>, started?: number) {
  const known = started !== undefined && planned.has(sql), night = known ? null : nextNight(sql, Date.now()), next = known ? dueOf(sql, started) : nextDue(sql)
  const due = next !== null && night !== null ? Math.min(next, night) : next ?? night
  if (due === null || (planned.get(sql) ?? Infinity) <= due) return
  planned.set(sql, due)
  void storage.setAlarm(due)
}

export async function alarm(ctx: RpcContext) {
  planned.delete(ctx.sql)
  // In small steps, so a waiting participant's save goes in between.
  while (await ctx.write(() => ctx.storage.transactionSync(() => submitOverdue(ctx.sql))) === 50) flush(ctx)
  flush(ctx)
  if (isNight(Date.now())) await sweep(ctx)
  await ctx.write(() => {
    ctx.sql.exec('DELETE FROM ujian_logins WHERE expires_at <= ?', Date.now())
    ctx.sql.exec('DELETE FROM ujian_login_failures WHERE reset_at <= ?', Date.now())
    plan(ctx)
  })
}

/** The records go first, in one write, so a question saved meanwhile cannot mention a file that is about to go. */
export async function sweep(ctx: Pick<RpcContext, 'sql' | 'storage' | 'write'> & { env: { FILES?: R2Bucket } }, now = Date.now()) {
  const bucket = ctx.env.FILES
  if (!bucket) return
  const files = await ctx.write(() => ctx.storage.transactionSync(() => takeUnused(ctx.sql, now)))
  for (let i = 0; i < files.length; i += 1000) {
    const part = files.slice(i, i + 1000)
    try { await bucket.delete(part.map(file => file.key)) } catch (error) {
      console.error('file sweep failed', error)
      await ctx.write(() => giveBack(ctx.sql, part)) // tomorrow again
    }
  }
}

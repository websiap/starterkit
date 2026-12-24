// The Durable Object's one alarm: submits attempts nobody submitted in time (SPEC 8).
import type { RpcContext } from '@/server/plugin'
import { dueOf, nextDue, submitOverdue } from './attempts'

// When the alarm is set for, kept in memory so 300 starts write it once. Lost on a restart, then simply set again.
const planned = new WeakMap<SqlStorage, number>()

/** Sets the alarm when somebody's time ends before it. Call after a write that starts an attempt (`started`) or moves deadlines. */
export function plan({ sql, storage }: Pick<RpcContext, 'sql' | 'storage'>, started?: number) {
  const due = started !== undefined && planned.has(sql) ? dueOf(sql, started) : nextDue(sql)
  if (due === null || (planned.get(sql) ?? Infinity) <= due) return
  planned.set(sql, due)
  void storage.setAlarm(due)
}

export async function alarm(ctx: RpcContext) {
  planned.delete(ctx.sql)
  // In small steps, so a waiting participant's save goes in between.
  while (await ctx.write(() => ctx.storage.transactionSync(() => submitOverdue(ctx.sql))) === 50);
  await ctx.write(() => {
    ctx.sql.exec('DELETE FROM ujian_logins WHERE expires_at <= ?', Date.now())
    ctx.sql.exec('DELETE FROM ujian_login_failures WHERE reset_at <= ?', Date.now())
    plan(ctx)
  })
}

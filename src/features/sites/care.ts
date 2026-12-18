import type { RpcContext } from '@/server/plugin'
import { cleanupText, parseCleanupResult, parseMaintenance, SITE_MESSAGES, type Actor, type CleanupInput, type CleanupResult, type Maintenance } from './contract'
import { liveCall, logLive, UNKNOWN_HINTS } from './live'

// Perawatan (SPEC section 10): maintenance mode and cleanup, each a signed command the person waits for (live.ts).

const MAINTENANCE_TIMEOUT_MS = 20_000
/** A count reads the site's database, which can take a while on a large one. */
const COUNT_TIMEOUT_MS = 30_000
/** The connector stops a run at about 20 seconds and says it is not complete; the rest is for a slow database and the answer. */
const CLEANUP_TIMEOUT_MS = 60_000

/**
 * Mode pemeliharaan: turns the site's maintenance mode on or off with the words visitors see. The stored snapshot takes the
 * connector's answer, so the page shows the new state at once; a site whose answer is lost is told by the next sync. Returns the
 * switch as the site keeps it.
 */
export async function setMaintenance(ctx: RpcContext, actor: Actor, id: number, input: Maintenance): Promise<Maintenance | { error: string } | null> {
  const live = await liveCall(ctx, actor, id, 'maintenance', input, MAINTENANCE_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  const { site, result } = live
  const answer = result.ok ? parseMaintenance(result.body) : null
  const error = !result.ok ? result.error : answer ? null : SITE_MESSAGES.badState
  return ctx.write(() => {
    logLive(ctx.sql, actor, site, input.on ? 'Nyalakan mode pemeliharaan' : 'Matikan mode pemeliharaan', result, error, input.on ? input.title : '', UNKNOWN_HINTS.state)
    if (!answer) return { error: error ?? SITE_MESSAGES.badState }
    ctx.sql.exec("UPDATE sit_snapshots SET data = json_set(data, '$.maintenance', json(?)) WHERE site_id = ?", JSON.stringify(answer), site.id)
    return answer
  })
}

/**
 * Bersihkan: counts what a cleanup would delete, or (`run`) deletes it. A count is not logged and changes nothing. A run is logged with
 * what it deleted, and is never repeated: a run the site did not answer is `tidak diketahui`, and counting again shows what is left. A run
 * that stopped at the connector's time budget says it is not complete.
 */
export async function cleanSite(ctx: RpcContext, actor: Actor, id: number, input: CleanupInput, run: boolean): Promise<CleanupResult | { error: string } | null> {
  const live = await liveCall(ctx, actor, id, 'cleanup', { op: run ? 'run' : 'count', ...input }, run ? CLEANUP_TIMEOUT_MS : COUNT_TIMEOUT_MS)
  if (!live || 'error' in live) return live
  const { site, result } = live
  const answer = result.ok ? parseCleanupResult(result.body) : null
  const error = !result.ok ? result.error : answer ? null : SITE_MESSAGES.badState
  if (!run) return answer ?? { error: error ?? SITE_MESSAGES.badState }
  return ctx.write(() => {
    logLive(ctx.sql, actor, site, 'Bersihkan situs', result, error, answer ? cleanupText(answer, input) : '', UNKNOWN_HINTS.count, answer && !answer.complete ? SITE_MESSAGES.cleanupIncomplete : '')
    return answer ?? { error: error ?? SITE_MESSAGES.badState }
  })
}

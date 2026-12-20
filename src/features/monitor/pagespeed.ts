// Performance (SPEC section 11): Google PageSpeed Insights runs, mobile and desktop, on demand (the site page's button) or
// weekly for the sites whose switch is on (the alarm, one site per alarm). Runs inside the Db Durable Object.
//
// The API key is the admin's own, a secret setting: it goes only into the request to Google, never into a stored
// result, an error, a log, or an answer (TC-35). Results are kept 400 days for the client reports.
import type { RpcContext } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import { scheduleAlarm } from '@/features/sites/jobs'
import { canManage } from '@/features/sites/store'
import { getSecret } from '@/features/settings/server'
import { PERF_MESSAGES, PERF_STRATEGIES, parsePagespeed, type PerfMetrics, type PerfResult, type PerfStrategy, type PerformancePanel } from './contract'

export const PAGESPEED = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed'
export const PERF_LIMITS = {
  timeoutMs: 60_000,
  weekMs: 7 * 86_400_000,
  /** Sites checked per alarm: two requests each, and each may take most of a minute. */
  perAlarm: 1,
} as const

const iso = (ms: number) => new Date(ms).toISOString()
const MINUTE = 60_000
/** A site's first weekly check after the switch is turned on: within the week, spread by its id. */
const firstWeeklyAt = (siteId: number, now: number) => iso(now + (1 + (siteId * 97) % (7 * 1440)) * MINUTE)

/** The saved key, or null when there is none or it cannot be decrypted (SETTINGS_KEY changed). */
async function pagespeedKey(ctx: RpcContext): Promise<string | null> {
  try {
    return (await getSecret(ctx.storage, ctx.env, 'monitor.pagespeedKey'))?.trim() || null
  } catch {
    return null
  }
}
const keySaved = (sql: SqlStorage) => sql.exec("SELECT 1 FROM settings WHERE key = 'monitor.pagespeedKey'").toArray().length > 0

type Outcome = { metrics: PerfMetrics } | { error: string }

/** One run. Never throws; an error is in words, without the key (it is cut out of anything Google says, to be sure). */
export async function runPagespeed(url: string, strategy: PerfStrategy, key: string): Promise<Outcome> {
  const address = `${PAGESPEED}?${new URLSearchParams({ url, strategy, category: 'performance', key })}`
  let response: Response
  try {
    response = await fetch(address, { signal: AbortSignal.timeout(PERF_LIMITS.timeoutMs), redirect: 'error' })
  } catch (error) {
    return { error: error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? PERF_MESSAGES.timeout : PERF_MESSAGES.unreachable }
  }
  const body = await response.json().catch(() => null) as { error?: { message?: unknown; status?: unknown } } | null
  if (!response.ok) {
    const message = typeof body?.error?.message === 'string' ? body.error.message.split(key).join('…') : ''
    const status = typeof body?.error?.status === 'string' ? body.error.status : ''
    if (response.status === 429 || status === 'RESOURCE_EXHAUSTED') return { error: PERF_MESSAGES.quota }
    if (response.status === 403 || /api key|api_key|PERMISSION_DENIED/i.test(`${message} ${status}`)) return { error: PERF_MESSAGES.keyRejected }
    return { error: message ? `PageSpeed gagal memeriksa situs: ${message.slice(0, 300)}` : `PageSpeed menjawab HTTP ${response.status}.` }
  }
  const metrics = parsePagespeed(body)
  return metrics ? { metrics } : { error: PERF_MESSAGES.badAnswer }
}

/** Runs both strategies at once. */
const runBoth = (url: string, key: string) => Promise.all(PERF_STRATEGIES.map(async strategy => [strategy, await runPagespeed(url, strategy, key)] as const))

function storeRuns(sql: SqlStorage, siteId: number, runs: readonly (readonly [PerfStrategy, Outcome])[], now: number) {
  // The site may have been removed while Google worked.
  if (!sql.exec('SELECT 1 FROM sit_sites WHERE id = ?', siteId).toArray().length) return
  for (const [strategy, outcome] of runs) {
    const m = 'metrics' in outcome ? outcome.metrics : null
    sql.exec(`INSERT INTO mon_performance (site_id, strategy, at, score, fcp_ms, lcp_ms, tbt_ms, cls, si_ms, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      siteId, strategy, iso(now), m?.score ?? null, m?.fcp_ms ?? null, m?.lcp_ms ?? null, m?.tbt_ms ?? null, m?.cls ?? null, m?.si_ms ?? null,
      'error' in outcome ? outcome.error : null)
  }
}

/** The site page's Performa card: the switch and the latest run of each strategy. */
export function performancePanel(sql: SqlStorage, siteId: number): PerformancePanel {
  const row = sql.exec<{ perf_weekly: number; perf_at: string | null }>('SELECT perf_weekly, perf_at FROM mon_checks WHERE site_id = ?', siteId).toArray()[0]
  const latest = (strategy: PerfStrategy) => sql.exec<PerfResult>(`SELECT strategy, at, score, fcp_ms, lcp_ms, tbt_ms, cls, si_ms, error FROM mon_performance
    WHERE site_id = ? AND strategy = ? ORDER BY at DESC, id DESC LIMIT 1`, siteId, strategy).toArray()[0] ?? null
  const weekly = !!row?.perf_weekly
  return { weekly, next_at: weekly ? row?.perf_at ?? null : null, key_set: keySaved(sql), mobile: latest('mobile'), desktop: latest('desktop') }
}

/**
 * Periksa sekarang: both strategies, the answer awaited (up to a minute). Null for a site the actor may not see;
 * `{ error }` without a key (TC-35) or an address. A failed run is stored too, so the card says why.
 */
export async function runPerformanceNow(ctx: RpcContext, actor: Actor, siteId: number): Promise<PerformancePanel | { error: string } | null> {
  const site = await ctx.write(() => canManage(actor)
    ? ctx.sql.exec<{ url: string | null }>('SELECT url FROM sit_sites WHERE id = ?', siteId).toArray()[0] ?? null
    : null)
  if (!site) return null
  if (!site.url) return { error: PERF_MESSAGES.noAddress }
  const key = await pagespeedKey(ctx)
  if (!key) return { error: PERF_MESSAGES.noKey }
  const runs = await runBoth(site.url, key)
  return ctx.write(() => {
    storeRuns(ctx.sql, siteId, runs, Date.now())
    return performancePanel(ctx.sql, siteId)
  })
}

/** The weekly switch. Turning it on sets the first check within the week; turning it off clears it. */
export function setWeekly(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, siteId: number, weekly: boolean, now = Date.now()): PerformancePanel | { error: string } | null {
  if (!canManage(actor)) return null
  if (!sql.exec('SELECT 1 FROM mon_checks WHERE site_id = ?', siteId).toArray().length) {
    // Every site with an address has its row (monitor's `addSites`); one without has nothing to measure yet.
    if (!sql.exec('SELECT 1 FROM sit_sites WHERE id = ?', siteId).toArray().length) return null
    return weekly ? { error: PERF_MESSAGES.noAddress } : performancePanel(sql, siteId)
  }
  sql.exec(`UPDATE mon_checks SET perf_at = CASE WHEN ?1 = 0 THEN NULL WHEN perf_weekly = 1 AND perf_at IS NOT NULL THEN perf_at ELSE ?2 END,
    perf_weekly = ?1 WHERE site_id = ?3`, weekly ? 1 : 0, firstWeeklyAt(siteId, now), siteId)
  scheduleAlarm(sql, storage)
  return performancePanel(sql, siteId)
}

/**
 * The alarm's part: the weekly checks due, one site per alarm. The next one is a week later whatever happens: it is
 * not retried. Without a usable key nothing is asked and the check waits a day, so the alarm does not come back for it
 * every minute. Never throws.
 */
export async function refreshPerformance(ctx: RpcContext, now = Date.now()): Promise<number> {
  try {
    const due = await ctx.write(() => ctx.sql.exec<{ site_id: number; url: string; perf_at: string }>(`SELECT m.site_id, s.url, m.perf_at
      FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
      WHERE m.perf_weekly = 1 AND m.perf_at <= ? AND s.status != 'paused' AND s.url IS NOT NULL
      ORDER BY m.perf_at LIMIT ?`, iso(now), PERF_LIMITS.perAlarm).toArray())
    if (!due.length) return 0
    const key = await pagespeedKey(ctx)
    if (!key) {
      await ctx.write(() => {
        for (const row of due) ctx.sql.exec('UPDATE mon_checks SET perf_at = ? WHERE site_id = ?', iso(now + 86_400_000), row.site_id)
      })
      return 0
    }
    let used = 0
    for (const row of due) {
      await ctx.write(() => {
        // Keeps the site's place in the week, even after a late alarm.
        let next = Date.parse(row.perf_at) + PERF_LIMITS.weekMs
        while (next <= now) next += PERF_LIMITS.weekMs
        ctx.sql.exec('UPDATE mon_checks SET perf_at = ? WHERE site_id = ? AND perf_weekly = 1', iso(next), row.site_id)
      })
      const runs = await runBoth(row.url, key)
      used += runs.length
      await ctx.write(() => storeRuns(ctx.sql, row.site_id, runs, Date.now()))
    }
    return used
  } catch (error) {
    console.error('monitor: PageSpeed checks failed', error instanceof Error ? error.name : 'unexpected error')
    return 0
  }
}

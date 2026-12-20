// Monitoring (SPEC section 9): uptime checks, incidents, daily totals, and the daily sync. Runs inside the Durable
// Object, from the alarm the sites plugin owns (`runAlarm` in sites/server.ts calls `runMonitor` before the queue).
//
// Budget (SPEC section 13): a check writes two rows (the site's `mon_checks` row and today's `mon_daily` row). Checks
// fall on whole minutes, so the sites due in the same minute share one alarm: at most about 1,440 alarms a day.
import type { RpcContext } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import { enqueueJob, pendingJob, scheduleAlarm } from '@/features/sites/jobs'
import { checkHome, type HomeCheck } from '@/features/sites/remote'
import { raiseAlert } from '@/features/alerts/server'
import { performancePanel, refreshPerformance } from './pagespeed'
import { refreshVulns } from './vulns'
import { DEFAULT_INTERVAL, summarize, type CheckInterval, type DayTotals, type Incident, type MonitorInput, type MonitorPanel } from './contract'

export const MONITOR_LIMITS = {
  /** Uptime checks per alarm, out of its 40 requests: the job queue keeps the rest. Sites left over go next alarm. */
  checksPerAlarm: 20,
  /** Checks running at once (a Worker keeps six connections open). */
  parallel: 6,
  timeoutMs: 30_000,
  /** A failed check is repeated about a minute later; a second failure opens an incident. */
  retryMs: 60_000,
  dayMs: 86_400_000,
} as const
/** Kept for the client reports of 0.4, which cover past months. */
export const MONITOR_RETENTION_DAYS = { daily: 400, incidents: 400, performance: 400, fixed: 400 } as const

const MINUTE = 60_000
const iso = (ms: number) => new Date(ms).toISOString()
const canManage = (actor: Actor | null) => actor?.role === 'admin'

/** The next whole minute at or after `ms`: checks due in the same minute share one alarm. */
const minuteAtOrAfter = (ms: number) => Math.ceil(ms / MINUTE) * MINUTE
/** A site's first daily sync: a day from now, spread over the day by its id. */
const firstSyncAt = (siteId: number, now: number) => iso(now + MONITOR_LIMITS.dayMs + ((siteId * 97) % 1440) * MINUTE)

type CheckRow = { site_id: number; url: string; keyword: string; interval: CheckInterval; fails: number; incident_id: number | null }

/**
 * The alarm's monitoring part: daily syncs queued, then the uptime checks due, then vulnerability lookups due.
 * Returns how many requests it made, so the job queue that follows keeps to the alarm's budget.
 */
export async function runMonitor(ctx: RpcContext, now = Date.now()): Promise<number> {
  const due = await ctx.write(() => {
    addSites(ctx.sql, now)
    pruneMonitor(ctx.sql, now)
    queueDailySyncs(ctx.sql, ctx.storage, now)
    return dueChecks(ctx.sql, now)
  })
  const queue = [...due]
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const check = await checkHome(row.url, { timeoutMs: MONITOR_LIMITS.timeoutMs, keyword: row.keyword })
      await ctx.write(() => recordCheck(ctx.sql, row, check, Date.now()))
    }
  }
  await Promise.all(Array.from({ length: Math.min(MONITOR_LIMITS.parallel, due.length) }, worker))
  return due.length + await refreshVulns(ctx) + await refreshPerformance(ctx)
}

/** Sites with an address get their row, first check one interval from now. Existing sites got theirs in the migration. */
function addSites(sql: SqlStorage, now: number) {
  const fresh = sql.exec<{ id: number }>(`SELECT id FROM sit_sites s WHERE url IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM mon_checks m WHERE m.site_id = s.id)`).toArray()
  for (const { id } of fresh) {
    sql.exec('INSERT INTO mon_checks (site_id, interval, next_at, sync_at) VALUES (?, ?, ?, ?)',
      id, DEFAULT_INTERVAL, iso(minuteAtOrAfter(now + DEFAULT_INTERVAL * MINUTE)), firstSyncAt(id, now))
  }
}

function pruneMonitor(sql: SqlStorage, now: number) {
  const day = (days: number) => iso(now - days * MONITOR_LIMITS.dayMs)
  sql.exec('DELETE FROM mon_daily WHERE day < ?', day(MONITOR_RETENTION_DAYS.daily).slice(0, 10))
  sql.exec('DELETE FROM mon_incidents WHERE ended_at < ?', day(MONITOR_RETENTION_DAYS.incidents))
  sql.exec('DELETE FROM mon_performance WHERE at < ?', day(MONITOR_RETENTION_DAYS.performance))
  sql.exec('DELETE FROM mon_fixed WHERE fixed_at < ?', day(MONITOR_RETENTION_DAYS.fixed))
}

/**
 * The daily sync (SPEC section 9): a site whose `sync_at` has passed gets a sync job, unless one is waiting, and its
 * next one a day later. A paused site, or one not enrolled, is skipped and keeps its time.
 */
function queueDailySyncs(sql: SqlStorage, storage: DurableObjectStorage, now: number) {
  const due = sql.exec<{ site_id: number; sync_at: string }>(`SELECT m.site_id, m.sync_at FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
    WHERE m.sync_at <= ? AND s.status != 'paused' AND s.ajax_url IS NOT NULL`, iso(now)).toArray()
  for (const row of due) {
    if (!pendingJob(sql, row.site_id, 'sync')) enqueueJob(sql, storage, { siteId: row.site_id, kind: 'sync' })
    // Keeps the site's place in the day, even after an alarm that came late.
    let next = Date.parse(row.sync_at) + MONITOR_LIMITS.dayMs
    while (next <= now) next += MONITOR_LIMITS.dayMs
    sql.exec('UPDATE mon_checks SET sync_at = ? WHERE site_id = ?', iso(next), row.site_id)
  }
}

/** The checks due now, oldest first, up to the alarm's share. A paused site or one with checks off is not checked (TC-21). */
function dueChecks(sql: SqlStorage, now: number): CheckRow[] {
  return sql.exec<CheckRow>(`SELECT m.site_id, s.url, m.keyword, m.interval, m.fails, m.incident_id FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
    WHERE m.interval > 0 AND m.next_at <= ? AND s.status != 'paused' AND s.url IS NOT NULL
    ORDER BY m.next_at, m.site_id LIMIT ?`, iso(now), MONITOR_LIMITS.checksPerAlarm).toArray()
}

/**
 * One check's result (TC-20): a failure is checked again about a minute later; the second failure in a row opens an
 * incident and raises a "down" alert; a success closes it and raises "up". Today's totals count every check. Nothing
 * is recorded if the site was removed or its settings changed meanwhile (the change set a new time).
 */
export function recordCheck(sql: SqlStorage, row: CheckRow, check: HomeCheck, now: number) {
  const site = sql.exec<{ id: number; name: string; url: string | null }>(`SELECT s.id, s.name, s.url FROM mon_checks m JOIN sit_sites s ON s.id = m.site_id
    WHERE m.site_id = ? AND m.interval = ? AND m.keyword = ?`, row.site_id, row.interval, row.keyword).toArray()[0]
  if (!site) return
  const fails = check.ok ? 0 : row.fails + 1
  let incident = row.incident_id
  if (!check.ok && fails >= 2 && incident === null) {
    const problem = `Beranda ${check.problem}.`
    incident = sql.exec<{ id: number }>('INSERT INTO mon_incidents (site_id, started_at, problem) VALUES (?, ?, ?) RETURNING id',
      row.site_id, iso(now), problem).one().id
    raiseAlert(sql, { kind: 'down', site, detail: problem }, now)
  }
  if (check.ok && incident !== null) {
    const started = sql.exec<{ started_at: string }>('UPDATE mon_incidents SET ended_at = ? WHERE id = ? RETURNING started_at', iso(now), incident).toArray()[0]
    if (started) raiseAlert(sql, { kind: 'up', site, detail: `Turun selama ${duration(now - Date.parse(started.started_at))}.` }, now)
    incident = null
  }
  const next = check.ok || fails >= 2 ? minuteAtOrAfter(now + row.interval * MINUTE - MINUTE / 2) : minuteAtOrAfter(now + MONITOR_LIMITS.retryMs)
  sql.exec('UPDATE mon_checks SET last_at = ?, last_ok = ?, last_ms = ?, problem = ?, fails = ?, incident_id = ?, next_at = ? WHERE site_id = ?',
    iso(now), check.ok ? 1 : 0, check.ms, check.ok ? null : check.problem, fails, incident, iso(next), row.site_id)
  sql.exec(`INSERT INTO mon_daily (site_id, day, checks, failures, total_ms) VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(site_id, day) DO UPDATE SET checks = checks + 1, failures = failures + excluded.failures, total_ms = total_ms + excluded.total_ms`,
  row.site_id, iso(now).slice(0, 10), check.ok ? 0 : 1, check.ok ? check.ms : 0)
}

/** "12 menit", "3 jam 5 menit", "2 hari 4 jam". */
export function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE))
  if (minutes < 60) return `${minutes} menit`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
  return hours % 24 ? `${Math.floor(hours / 24)} hari ${hours % 24} jam` : `${Math.floor(hours / 24)} hari`
}

type PanelRow = { interval: CheckInterval; keyword: string; last_at: string | null; last_ok: number | null; last_ms: number | null; problem: string | null }

/** The site page's Pemantauan tab. Null for a site the actor may not see. */
export function getPanel(sql: SqlStorage, actor: Actor, siteId: number, now = Date.now()): MonitorPanel | null {
  if (!canManage(actor)) return null
  const site = sql.exec<{ status: string; url: string | null }>('SELECT status, url FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (!site) return null
  const row = sql.exec<PanelRow>('SELECT interval, keyword, last_at, last_ok, last_ms, problem FROM mon_checks WHERE site_id = ?', siteId).toArray()[0]
  const since = (days: number) => iso(now - (days - 1) * MONITOR_LIMITS.dayMs).slice(0, 10)
  const days = sql.exec<DayTotals>('SELECT day, checks, failures, total_ms FROM mon_daily WHERE site_id = ? AND day >= ?', siteId, since(30)).toArray()
  const incidents = sql.exec<Incident>(`SELECT id, started_at, ended_at, problem FROM mon_incidents WHERE site_id = ?
    ORDER BY started_at DESC LIMIT 20`, siteId).toArray()
  const interval = row?.interval ?? DEFAULT_INTERVAL
  const week = summarize(days, since(7))
  return {
    interval,
    keyword: row?.keyword ?? '',
    watched: interval > 0 && site.status !== 'paused' && !!site.url,
    last: row?.last_at ? { at: row.last_at, ok: !!row.last_ok, ms: row.last_ms ?? 0, problem: row.problem } : null,
    down_since: incidents.find(incident => !incident.ended_at)?.started_at ?? null,
    uptime: { d7: week.uptime, d30: summarize(days, since(30)).uptime },
    avg_ms: week.avg_ms,
    incidents,
    performance: performancePanel(sql, siteId),
  }
}

/** Saves a site's check interval and keyword; a change is checked within a minute. Null for a site the actor may not see. */
export function setMonitor(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor, siteId: number, input: MonitorInput, now = Date.now()): MonitorPanel | null {
  if (!canManage(actor)) return null
  const site = sql.exec<{ id: number }>('SELECT id FROM sit_sites WHERE id = ?', siteId).toArray()[0]
  if (!site) return null
  sql.exec(`INSERT INTO mon_checks (site_id, interval, keyword, next_at, sync_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(site_id) DO UPDATE SET next_at = CASE WHEN interval != excluded.interval OR keyword != excluded.keyword THEN excluded.next_at ELSE next_at END,
      interval = excluded.interval, keyword = excluded.keyword, fails = CASE WHEN excluded.interval = 0 THEN 0 ELSE fails END`,
  siteId, input.interval, input.keyword, iso(minuteAtOrAfter(now)), firstSyncAt(siteId, now))
  if (input.interval === 0) closeIncident(sql, siteId, now)
  scheduleAlarm(sql, storage)
  return getPanel(sql, actor, siteId, now)
}

/** Checks turned off: an open incident ends now, since nothing would close it. */
function closeIncident(sql: SqlStorage, siteId: number, now: number) {
  sql.exec('UPDATE mon_incidents SET ended_at = ? WHERE site_id = ? AND ended_at IS NULL', iso(now), siteId)
  sql.exec('UPDATE mon_checks SET incident_id = NULL WHERE site_id = ?', siteId)
}

// Monitoring (SPEC section 9): shared by the Worker, the Durable Object, and the site page. Pure.

/** Minutes between uptime checks a site may choose; 0 turns them off. */
export const CHECK_INTERVALS = [5, 15, 30, 60, 0] as const
export type CheckInterval = typeof CHECK_INTERVALS[number]
export const DEFAULT_INTERVAL: CheckInterval = 5
export const KEYWORD_MAX = 100

export const MONITOR_MESSAGES = {
  badInterval: 'Pilih jarak pemeriksaan yang tersedia.',
  badKeyword: `Kata kunci paling banyak ${KEYWORD_MAX} karakter.`,
} as const

export type MonitorInput = { interval: CheckInterval; keyword: string }

/** The site page's settings form: `{ interval, keyword }`, the keyword trimmed. */
export function parseMonitorInput(body: Record<string, unknown> | null): MonitorInput | { error: string } {
  const interval = CHECK_INTERVALS.find(value => value === body?.interval)
  if (interval === undefined) return { error: MONITOR_MESSAGES.badInterval }
  const keyword = typeof body?.keyword === 'string' ? body.keyword.trim() : body?.keyword === undefined ? '' : null
  if (keyword === null || keyword.length > KEYWORD_MAX) return { error: MONITOR_MESSAGES.badKeyword }
  return { interval, keyword }
}

export type Incident = { id: number; started_at: string; ended_at: string | null; problem: string }
/** One day's totals of a site (UTC day): `total_ms` sums the response times of the checks that passed. */
export type DayTotals = { day: string; checks: number; failures: number; total_ms: number }

export type MonitorPanel = {
  interval: CheckInterval
  keyword: string
  /** Checked at all: the site has an address and is not paused. */
  watched: boolean
  last: { at: string; ok: boolean; ms: number; problem: string | null } | null
  /** When the open incident began; null while the site is up. */
  down_since: string | null
  /** Share of passed checks, 0 to 100, over 7 and 30 days (today included); null without checks. */
  uptime: { d7: number | null; d30: number | null }
  /** Average response time of the passed checks of the last 7 days. */
  avg_ms: number | null
  incidents: Incident[]
}

/** Uptime and average response time from daily totals, over the days on or after `since` (YYYY-MM-DD). */
export function summarize(days: DayTotals[], since: string): { uptime: number | null; avg_ms: number | null } {
  let checks = 0, failures = 0, total = 0
  for (const day of days) {
    if (day.day < since) continue
    checks += day.checks
    failures += day.failures
    total += day.total_ms
  }
  const passed = checks - failures
  return { uptime: checks ? (passed / checks) * 100 : null, avg_ms: passed ? Math.round(total / passed) : null }
}

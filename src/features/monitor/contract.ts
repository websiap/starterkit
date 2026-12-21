// Monitoring (SPEC section 9): shared by the Worker, the Durable Object, and the site page. Pure.
import { compareVersions } from '@/features/sites/contract'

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
  performance: PerformancePanel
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

// Performance (SPEC section 11): Google PageSpeed Insights, mobile and desktop, on demand or weekly per site. The admin's
// own API key is a secret setting (`monitor.pagespeedKey`), never returned.

export const PERF_STRATEGIES = ['mobile', 'desktop'] as const
export type PerfStrategy = typeof PERF_STRATEGIES[number]
export const PERF_LABEL: Record<PerfStrategy, string> = { mobile: 'Seluler', desktop: 'Desktop' }

/** What one PageSpeed run measured (lab data): the score 0 to 100 and the main metrics, in ms except CLS. */
export type PerfMetrics = { score: number | null; fcp_ms: number | null; lcp_ms: number | null; tbt_ms: number | null; cls: number | null; si_ms: number | null }
/** One run as stored: its metrics, or why it failed (`error`, the metrics then null). */
export type PerfResult = PerfMetrics & { strategy: PerfStrategy; at: string; error: string | null }
export type PerformancePanel = {
  /** Checked every week (the site's own switch, off by default) and when the next check is due. */
  weekly: boolean
  next_at: string | null
  /** Whether an API key is saved (never the key). */
  key_set: boolean
  mobile: PerfResult | null
  desktop: PerfResult | null
}

export const PERF_MESSAGES = {
  noKey: 'Isi API key PageSpeed di Pengaturan.',
  noAddress: 'Situs belum terhubung, jadi alamatnya belum diketahui.',
  keyRejected: 'Google menolak API key PageSpeed. Periksa key-nya di Pengaturan, dan pastikan PageSpeed Insights API aktif di project Google Cloud-nya.',
  quota: 'Kuota PageSpeed habis. Coba lagi nanti.',
  timeout: 'PageSpeed tidak menjawab dalam 60 detik. Coba lagi.',
  unreachable: 'PageSpeed tidak bisa dihubungi. Coba lagi.',
  badAnswer: 'Jawaban PageSpeed tidak lengkap. Coba lagi.',
  badWeekly: 'Kirim weekly berupa true atau false.',
} as const

const AUDITS = { fcp_ms: 'first-contentful-paint', lcp_ms: 'largest-contentful-paint', tbt_ms: 'total-blocking-time', si_ms: 'speed-index' } as const

/** The metrics in a PageSpeed answer (`lighthouseResult`), or null when it has no performance score. Pure. */
export function parsePagespeed(answer: unknown): PerfMetrics | null {
  const result = (answer as { lighthouseResult?: { categories?: { performance?: { score?: unknown } }; audits?: Record<string, { numericValue?: unknown }> } } | null)?.lighthouseResult
  const score = result?.categories?.performance?.score
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  const value = (id: string) => {
    const number = result?.audits?.[id]?.numericValue
    return typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : null
  }
  const ms = (id: string) => { const number = value(id); return number === null ? null : Math.round(number) }
  const cls = value('cumulative-layout-shift')
  return {
    score: Math.round(Math.min(1, Math.max(0, score)) * 100),
    fcp_ms: ms(AUDITS.fcp_ms), lcp_ms: ms(AUDITS.lcp_ms), tbt_ms: ms(AUDITS.tbt_ms), si_ms: ms(AUDITS.si_ms),
    cls: cls === null ? null : Math.round(cls * 1000) / 1000,
  }
}

/** Google's colours for a score: 90 and up good, 50 to 89 needs work, below 50 poor. */
export const scoreLevel = (score: number) => score >= 90 ? 'good' : score >= 50 ? 'average' : 'poor'

// Vulnerabilities (SPEC section 9): WPVulnerability's answers, kept per component, compared with installed versions.

export type VulnKind = 'plugin' | 'theme' | 'core'
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'none'
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'none']
export const SEVERITY_LABEL: Record<Severity, string> = { critical: 'Kritis', high: 'Tinggi', medium: 'Sedang', low: 'Rendah', none: 'Tanpa skor' }

/** One vulnerability as Jagawp keeps it: its range of affected versions and what to show. */
export type Vuln = {
  id: string
  title: string
  min: string | null; min_op: 'ge' | 'gt' | null
  max: string | null; max_op: 'lt' | 'le' | null
  unfixed: boolean
  severity: Severity
  score: number | null
  cve: string[]
  link: string | null
}


/** Whether `version` falls in the vulnerability's range. No range at all means every version (core answers). */
export function affects(vuln: Pick<Vuln, 'min' | 'min_op' | 'max' | 'max_op'>, version: string): boolean {
  if (vuln.min) {
    const c = compareVersions(version, vuln.min)
    if (vuln.min_op === 'gt' ? c <= 0 : c < 0) return false
  }
  if (vuln.max) {
    const c = compareVersions(version, vuln.max)
    if (vuln.max_op === 'le' ? c > 0 : c >= 0) return false
  }
  return true
}

/** The first version without it: the upper bound of an "older than" range; null when unfixed or not stated. */
export const fixedIn = (vuln: Pick<Vuln, 'max' | 'max_op' | 'unfixed'>) => !vuln.unfixed && vuln.max_op === 'lt' ? vuln.max : null

const decode = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
const str = (value: unknown, max = 300) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
const SEVERITY: Record<string, Severity> = { c: 'critical', critical: 'critical', h: 'high', high: 'high', m: 'medium', medium: 'medium', l: 'low', low: 'low', n: 'none', none: 'none' }

/** One entry of a WPVulnerability answer, or null when it has no id. */
function parseVuln(value: unknown): Vuln | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const id = str(v.uuid, 100)
  if (!id) return null
  const op = (v.operator && typeof v.operator === 'object' ? v.operator : {}) as Record<string, unknown>
  const sources = Array.isArray(v.source) ? v.source.filter((s): s is Record<string, unknown> => !!s && typeof s === 'object') : []
  const impact = (v.impact && typeof v.impact === 'object' && !Array.isArray(v.impact) ? v.impact : {}) as Record<string, Record<string, unknown> | undefined>
  const cvss = impact.cvss3 ?? impact.cvss
  const score = Number(cvss?.score)
  // A source's own title ("Contact Form 7 <= 5.3.1 - Arbitrary File Upload") says more than a bare CVE id.
  const titled = sources.map(s => str(s.name)).find(name => name && !/^CVE-\d+-\d+$/.test(name))
  return {
    id,
    title: decode(titled ?? str(v.name) ?? id),
    min: str(op.min_version, 60), min_op: op.min_operator === 'gt' ? 'gt' : op.min_version ? 'ge' : null,
    max: str(op.max_version, 60), max_op: op.max_operator === 'le' ? 'le' : op.max_version ? 'lt' : null,
    unfixed: String(op.unfixed) === '1',
    severity: SEVERITY[String(cvss?.severity ?? '').toLowerCase()] ?? 'none',
    score: Number.isFinite(score) && score > 0 ? score : null,
    cve: sources.map(s => str(s.id, 40)).filter((id): id is string => !!id && /^CVE-\d+-\d+$/.test(id)),
    link: sources.map(s => str(s.link, 500)).find(link => !!link && link.startsWith('https://')) ?? null,
  }
}

/**
 * A WPVulnerability answer: `known` false when the database has no such plugin or theme ("Tidak ada data"), else
 * its vulnerabilities. Null when the answer is not one (an error, or another shape).
 */
export function parseVulnAnswer(kind: VulnKind, value: unknown): { known: boolean; vulns: Vuln[] } | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.error !== 0 || !v.data || typeof v.data !== 'object') return null
  const data = v.data as Record<string, unknown>
  const list = data.vulnerability === null || data.vulnerability === undefined ? [] : Array.isArray(data.vulnerability) ? data.vulnerability : null
  if (!list) return null
  // A core version always counts as known; a plugin or theme the database never saw has no name.
  const known = kind === 'core' || typeof data.name === 'string'
  return { known, vulns: list.map(parseVuln).filter((vuln): vuln is Vuln => !!vuln) }
}

/** The Kerentanan page: each vulnerable component with its vulnerabilities and the sites that have it. */
export type VulnSite = { id: number; name: string; version: string; update: string | null; file: string; active: boolean }
export type VulnComponent = { kind: VulnKind; slug: string; name: string; severity: Severity; vulns: (Vuln & { fixed: string | null })[]; sites: VulnSite[] }
export type VulnOverview = {
  components: VulnComponent[]
  /** Installed components the database does not know: "Tidak ada data", never safe. */
  unknown: { kind: VulnKind; slug: string; name: string; sites: number }[]
  /** Components not looked up yet, or whose last lookup failed with nothing kept. */
  pending: number
  checked_at: string | null
}

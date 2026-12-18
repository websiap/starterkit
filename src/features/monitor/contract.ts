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

const SPECIAL: Record<string, number> = { dev: 0, alpha: 1, a: 1, beta: 2, b: 2, rc: 3, pl: 1000000, p: 1000000 }
/** A version's parts: a number becomes 10 or more; a label ranks below it as in PHP's version_compare (pl above). */
function parts(version: string): number[] {
  return version.trim().toLowerCase().replace(/([a-z])(\d)|(\d)([a-z])/g, '$1$3.$2$4').split(/[.\-_+]/).filter(Boolean)
    .map(part => /^\d+$/.test(part) ? Number(part) + 10 : (SPECIAL[part] ?? -1))
}

/**
 * Compares two WordPress versions: negative, zero, or positive. A missing part counts as zero ("1.0" = "1.0.0"); a
 * pre-release label comes before the release ("1.0-beta" < "1.0"). Numbers above 10 are versions, below are labels.
 */
export function compareVersions(a: string, b: string): number {
  const x = parts(a), y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? 10, q = y[i] ?? 10
    if (p !== q) return p - q
  }
  return 0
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
export type VulnSite = { id: number; name: string; version: string; update: string | null; file: string }
export type VulnComponent = { kind: VulnKind; slug: string; name: string; severity: Severity; vulns: (Vuln & { fixed: string | null })[]; sites: VulnSite[] }
export type VulnOverview = {
  components: VulnComponent[]
  /** Installed components the database does not know: "Tidak ada data", never safe. */
  unknown: { kind: VulnKind; slug: string; name: string; sites: number }[]
  /** Components not looked up yet, or whose last lookup failed with nothing kept. */
  pending: number
  checked_at: string | null
}

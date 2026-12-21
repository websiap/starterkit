// Vulnerabilities (SPEC section 9): runs inside the Db Durable Object, from the sites plugin's alarm.
//
// - `mon_components`: what each site has installed, rewritten from every stored snapshot (`storeComponents`).
// - `mon_vulns`: WPVulnerability's answer per component (plugin or theme slug, or core version), asked again after 24
//   hours. Only the slug or version is sent. A failed lookup keeps the last answer and tries again an hour later.
// - `mon_findings`: which vulnerabilities each site has now. A refreshed answer that adds a finding raises one "vuln"
//   alert per site, listing them. A component's first lookup and a new snapshot (a site connected, a plugin installed)
//   change the findings quietly: what they show is on the Kerentanan page, and announcing it would repeat old news.
import type { RpcContext } from '@/server/plugin'
import type { Actor, Snapshot } from '@/features/sites/contract'
import { raiseAlert } from '@/features/alerts/server'
import {
  affects, fixedIn, parseVulnAnswer, SEVERITY_ORDER,
  type Severity, type Vuln, type VulnComponent, type VulnKind, type VulnOverview, type VulnSite,
} from './contract'

export const VULN_LIMITS = {
  /** Lookups per alarm, out of its 40 requests. */
  perAlarm: 8,
  parallel: 4,
  timeoutMs: 15_000,
  refreshMs: 24 * 3_600_000,
  retryMs: 3_600_000,
} as const
export const WPVULNERABILITY = 'https://www.wpvulnerability.net'

const iso = (ms: number) => new Date(ms).toISOString()

/**
 * After a snapshot is stored: the site's components replace its previous list, a lookup is due now for any component
 * never looked up, and its findings are worked out again (an update may have closed some).
 */
export function storeComponents(sql: SqlStorage, site: { id: number; name: string; url: string | null }, snapshot: Snapshot, now = Date.now()) {
  // The names before, for a finding closed because its component is gone (`recordFixed`).
  const names = new Map(sql.exec<{ kind: string; slug: string; name: string }>('SELECT kind, slug, name FROM mon_components WHERE site_id = ?', site.id)
    .toArray().map(row => [`${row.kind}\n${row.slug}`, row.name]))
  sql.exec('DELETE FROM mon_components WHERE site_id = ?', site.id)
  type Row = [VulnKind, string, string, string, string | null, string, boolean]
  const rows: Row[] = [
    ...snapshot.plugins.filter(c => c.slug).map(c => ['plugin', c.slug, c.name, c.version, c.update, c.file, c.active] as Row),
    ...snapshot.themes.filter(c => c.slug).map(c => ['theme', c.slug, c.name, c.version, c.update, c.file, c.active] as Row),
    ['core', snapshot.wp, 'WordPress', snapshot.wp, snapshot.core, 'wordpress', true],
  ]
  for (const [kind, slug, name, version, update, file, active] of rows) {
    sql.exec('INSERT OR IGNORE INTO mon_components (site_id, kind, slug, name, version, update_to, file, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      site.id, kind, slug, name, version, update, file, active ? 1 : 0)
    sql.exec('INSERT OR IGNORE INTO mon_vulns (kind, slug, next_at) VALUES (?, ?, ?)', kind, slug, iso(now))
  }
  evaluateSite(sql, site, true, now, names)
}

type CacheRow = { kind: VulnKind; slug: string; fetched_at: string | null }

/** The alarm's part: due lookups, a few at a time. Returns how many requests it made. Never throws. */
export async function refreshVulns(ctx: RpcContext, now = Date.now()): Promise<number> {
  try {
    const due = await ctx.write(() => {
      // A component no site has any more is dropped when it comes due, instead of being looked up.
      ctx.sql.exec(`DELETE FROM mon_vulns WHERE next_at <= ? AND NOT EXISTS
        (SELECT 1 FROM mon_components c WHERE c.kind = mon_vulns.kind AND c.slug = mon_vulns.slug)`, iso(now))
      return ctx.sql.exec<CacheRow>('SELECT kind, slug, fetched_at FROM mon_vulns WHERE next_at <= ? ORDER BY next_at LIMIT ?',
        iso(now), VULN_LIMITS.perAlarm).toArray()
    })
    const queue = [...due]
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const answer = await lookUp(row)
        await ctx.write(() => storeAnswer(ctx.sql, row, answer, Date.now()))
      }
    }
    await Promise.all(Array.from({ length: Math.min(VULN_LIMITS.parallel, due.length) }, worker))
    return due.length
  } catch (error) {
    console.error('monitor: vulnerability lookups failed', error instanceof Error ? error.message : 'unexpected error')
    return 0
  }
}

type Answer = { known: boolean; vulns: Vuln[] } | { error: string }

async function lookUp(row: CacheRow): Promise<Answer> {
  try {
    const response = await fetch(`${WPVULNERABILITY}/${row.kind}/${encodeURIComponent(row.slug)}/`, {
      headers: { accept: 'application/json', 'user-agent': 'Jagawp/0.2' },
      signal: AbortSignal.timeout(VULN_LIMITS.timeoutMs),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { error: `WPVulnerability menjawab HTTP ${response.status}.` }
    }
    return parseVulnAnswer(row.kind, await response.json().catch(() => null)) ?? { error: 'Jawaban WPVulnerability tidak dikenali.' }
  } catch {
    return { error: 'WPVulnerability tidak bisa dihubungi.' }
  }
}

/** Keeps an answer and works out the findings of every site with that component. */
function storeAnswer(sql: SqlStorage, row: CacheRow, answer: Answer, now: number) {
  if ('error' in answer) {
    sql.exec('UPDATE mon_vulns SET error = ?, next_at = ? WHERE kind = ? AND slug = ?', answer.error, iso(now + VULN_LIMITS.retryMs), row.kind, row.slug)
    return
  }
  sql.exec('UPDATE mon_vulns SET known = ?, data = ?, fetched_at = ?, error = NULL, next_at = ? WHERE kind = ? AND slug = ?',
    answer.known ? 1 : 0, JSON.stringify(answer.vulns), iso(now), iso(now + VULN_LIMITS.refreshMs), row.kind, row.slug)
  const sites = sql.exec<{ id: number; name: string; url: string | null }>(`SELECT DISTINCT s.id, s.name, s.url FROM mon_components c
    JOIN sit_sites s ON s.id = c.site_id WHERE c.kind = ? AND c.slug = ?`, row.kind, row.slug).toArray()
  // The first lookup only fills in what was already there.
  for (const site of sites) evaluateSite(sql, site, row.fetched_at === null, now)
}

type Finding = { kind: VulnKind; slug: string; name: string; version: string; vuln: Vuln }

/** The site's vulnerabilities now: its components against the answers kept. */
function findingsOf(sql: SqlStorage, siteId: number): Finding[] {
  const rows = sql.exec<{ kind: VulnKind; slug: string; name: string; version: string; data: string }>(`SELECT c.kind, c.slug, c.name, c.version, v.data
    FROM mon_components c JOIN mon_vulns v ON v.kind = c.kind AND v.slug = c.slug WHERE c.site_id = ? AND v.known = 1`, siteId).toArray()
  return rows.flatMap(row => (JSON.parse(row.data) as Vuln[])
    // A core answer is already for that version.
    .filter(vuln => row.kind === 'core' || affects(vuln, row.version))
    .map(vuln => ({ kind: row.kind, slug: row.slug, name: row.name, version: row.version, vuln })))
}

/** Brings the site's `mon_findings` up to date. New findings raise one alert for the site, listing them, unless `quiet`. */
function evaluateSite(sql: SqlStorage, site: { id: number; name: string; url: string | null }, quiet: boolean, now: number, names = new Map<string, string>()) {
  const current = findingsOf(sql, site.id)
  const key = (f: { kind: string; slug: string; vuln_id: string }) => `${f.kind}\n${f.slug}\n${f.vuln_id}`
  const before = new Set(sql.exec<{ kind: string; slug: string; vuln_id: string }>('SELECT kind, slug, vuln_id FROM mon_findings WHERE site_id = ?', site.id).toArray().map(key))
  const present = new Set(current.map(f => key({ kind: f.kind, slug: f.slug, vuln_id: f.vuln.id })))
  for (const old of before) {
    if (present.has(old)) continue
    const [kind, slug, id] = old.split('\n')
    recordFixed(sql, site.id, kind!, slug!, id!, now, names.get(`${kind}\n${slug}`))
    sql.exec('DELETE FROM mon_findings WHERE site_id = ? AND kind = ? AND slug = ? AND vuln_id = ?', site.id, kind, slug, id)
  }
  const fresh = current.filter(f => !before.has(key({ kind: f.kind, slug: f.slug, vuln_id: f.vuln.id })))
  for (const f of fresh) {
    sql.exec('INSERT OR IGNORE INTO mon_findings (site_id, kind, slug, vuln_id, found_at) VALUES (?, ?, ?, ?, ?)', site.id, f.kind, f.slug, f.vuln.id, iso(now))
  }
  if (quiet || !fresh.length) return
  const lines = fresh.slice(0, 5).map(f => `${f.name} ${f.version}: ${f.vuln.title}${fixedIn(f.vuln) ? ` (diperbaiki di ${fixedIn(f.vuln)})` : ''}`)
  if (fresh.length > 5) lines.push(`dan ${fresh.length - 5} lainnya.`)
  raiseAlert(sql, { kind: 'vuln', site, detail: lines.join('\n') }, now)
}

/**
 * A finding that no longer applies (the component was updated or removed, or the vulnerability's range changed) is
 * kept as fixed, for the client reports (SPEC section 11). Its name and title are read before they can go.
 */
function recordFixed(sql: SqlStorage, siteId: number, kind: string, slug: string, vulnId: string, now: number, oldName?: string) {
  const finding = sql.exec<{ found_at: string }>('SELECT found_at FROM mon_findings WHERE site_id = ? AND kind = ? AND slug = ? AND vuln_id = ?',
    siteId, kind, slug, vulnId).toArray()[0]
  if (!finding) return
  const name = kind === 'core' ? `WordPress ${slug}` : oldName
    ?? sql.exec<{ name: string }>('SELECT name FROM mon_components WHERE site_id = ? AND kind = ? AND slug = ?', siteId, kind, slug).toArray()[0]?.name ?? slug
  const data = sql.exec<{ data: string }>('SELECT data FROM mon_vulns WHERE kind = ? AND slug = ?', kind, slug).toArray()[0]?.data
  const title = data ? (JSON.parse(data) as Vuln[]).find(vuln => vuln.id === vulnId)?.title : undefined
  sql.exec('INSERT INTO mon_fixed (site_id, kind, slug, name, vuln_id, title, found_at, fixed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    siteId, kind, slug, name, vulnId, title ?? vulnId, finding.found_at, iso(now))
}

const worst = (vulns: Vuln[]): Severity => SEVERITY_ORDER.find(s => vulns.some(v => v.severity === s)) ?? 'none'

/** The Kerentanan page. Reads the findings, not the snapshots: one row per finding and per installed component. */
export function vulnOverview(sql: SqlStorage, actor: Actor | null): VulnOverview | null {
  if (actor?.role !== 'admin') return null
  const rows = sql.exec<{ site_id: number; site_name: string; kind: VulnKind; slug: string; name: string; version: string; update_to: string | null; file: string; active: number; data: string; vuln_id: string }>(
    `SELECT f.site_id, s.name AS site_name, f.kind, f.slug, c.name, c.version, c.update_to, c.file, c.active, v.data, f.vuln_id
    FROM mon_findings f JOIN sit_sites s ON s.id = f.site_id
      JOIN mon_components c ON c.site_id = f.site_id AND c.kind = f.kind AND c.slug = f.slug
      JOIN mon_vulns v ON v.kind = f.kind AND v.slug = f.slug`).toArray()
  // Core versions differ per site, but they are one component on the page: WordPress.
  const groups = new Map<string, { kind: VulnKind; slug: string; name: string; vulns: Map<string, Vuln>; sites: Map<number, VulnSite> }>()
  for (const row of rows) {
    const id = row.kind === 'core' ? 'core' : `${row.kind}\n${row.slug}`
    const group = groups.get(id) ?? { kind: row.kind, slug: row.kind === 'core' ? 'wordpress' : row.slug, name: row.name, vulns: new Map(), sites: new Map() }
    const vuln = (JSON.parse(row.data) as Vuln[]).find(v => v.id === row.vuln_id)
    if (vuln) group.vulns.set(vuln.id, vuln)
    group.sites.set(row.site_id, { id: row.site_id, name: row.site_name, version: row.version, update: row.update_to, file: row.file, active: row.active === 1 })
    groups.set(id, group)
  }
  const components: VulnComponent[] = [...groups.values()].map(group => {
    const vulns = [...group.vulns.values()]
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || (b.score ?? 0) - (a.score ?? 0))
    return { kind: group.kind, slug: group.slug, name: group.name, severity: worst(vulns), vulns: vulns.map(v => ({ ...v, fixed: fixedIn(v) })),
      sites: [...group.sites.values()].sort((a, b) => a.name.localeCompare(b.name)) }
  }).sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.sites.length - a.sites.length || a.name.localeCompare(b.name))
  const unknown = sql.exec<{ kind: VulnKind; slug: string; name: string; sites: number }>(`SELECT c.kind, c.slug, min(c.name) AS name, count(DISTINCT c.site_id) AS sites
    FROM mon_components c JOIN mon_vulns v ON v.kind = c.kind AND v.slug = c.slug WHERE v.known = 0 GROUP BY c.kind, c.slug ORDER BY name`).toArray()
  const { pending, checked_at } = sql.exec<{ pending: number; checked_at: string | null }>(`SELECT
    (SELECT count(*) FROM mon_vulns WHERE known IS NULL) AS pending, (SELECT max(fetched_at) FROM mon_vulns) AS checked_at`).one()
  return { components, unknown, pending, checked_at }
}

// Reading the statistics. Runs inside the Db Durable Object. Days already summed up come from pintaslink_daily and
// pintaslink_breakdown, later ones from the raw visits, so a late alarm never makes a number wrong.
import { addDays, dayOf, DAY_MS, DIMENSIONS, isDay, OTHER, STATS_DEFAULT_DAYS, STATS_MAX_DAYS, type DayStats, type Dimension, type Share, type Stats } from './contract'
import { rolledUp, zoneOf } from './visits'

/** Values shown per breakdown; the rest are summed as OTHER. */
export const SHOWN_VALUES = 10
const TOP_LINKS = 10

/** The period asked for, or the last 30 days when it is missing or malformed. At most a year, never past today. */
export function statsRange(from: string | null, to: string | null, today: string): { from: string; to: string } {
  const end = isDay(to) && to <= today ? to : today
  const start = isDay(from) && from <= end ? from : addDays(end, 1 - STATS_DEFAULT_DAYS)
  const longest = addDays(end, 1 - STATS_MAX_DAYS)
  return { from: start < longest ? longest : start, to: end }
}

/** The largest first; what does not fit goes under OTHER, which is always last. */
function topShares(shares: Share[]): Share[] {
  const named = shares.filter(share => share.value !== OTHER).sort((a, b) => b.visits - a.visits || a.value.localeCompare(b.value))
  const rest = [...named.slice(SHOWN_VALUES), ...shares.filter(share => share.value === OTHER)].reduce((sum, share) => sum + share.visits, 0)
  return rest ? [...named.slice(0, SHOWN_VALUES), { value: OTHER, visits: rest }] : named
}

/** Statistics of one link, or of all links with `linkId` null. Null when the link does not exist. */
export function readStats(sql: SqlStorage, linkId: number | null, fromInput: string | null, toInput: string | null, now: number): Stats | null {
  if (linkId !== null && !sql.exec('SELECT 1 FROM pintaslink_links WHERE id = ? AND deleted_at IS NULL', linkId).toArray().length) return null
  const today = dayOf(now, zoneOf(sql))
  const { from, to } = statsRange(fromInput, toInput, today)
  const { last_id } = rolledUp(sql)
  const only = linkId === null ? '' : 'AND link_id = ?'
  const range = linkId === null ? [from, to] : [from, to, linkId]

  const found = new Map<string, DayStats>()
  for (const row of sql.exec<DayStats>(`SELECT day, sum(clicks) AS clicks, sum(scans) AS scans, sum(visitors) AS visitors FROM pintaslink_daily WHERE day BETWEEN ? AND ? ${only} GROUP BY day`, ...range)) found.set(row.day, { ...row })
  for (const { day, visitors } of sql.exec<{ day: string; visitors: number }>(`SELECT day, count(*) AS visitors FROM (
      SELECT DISTINCT link_id, day, visitor FROM pintaslink_visits WHERE id > ? AND day BETWEEN ? AND ? ${only}) GROUP BY day`, last_id, ...range)) {
    const entry = found.get(day)
    if (entry) entry.visitors += visitors
  }
  const length = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1
  const days = Array.from({ length }, (_, i) => addDays(from, i)).map(day => found.get(day) ?? { day, clicks: 0, scans: 0, visitors: 0 })
  const totals = days.reduce((sum, day) => ({ clicks: sum.clicks + day.clicks, scans: sum.scans + day.scans, visitors: sum.visitors + day.visitors }), { clicks: 0, scans: 0, visitors: 0 })

  const shares = Object.fromEntries(DIMENSIONS.map(dimension => [dimension, new Map<string, number>()])) as Record<Dimension, Map<string, number>>
  const add = (dimension: Dimension, { value, visits }: Share) => shares[dimension].set(value, (shares[dimension].get(value) ?? 0) + visits)
  for (const row of sql.exec<Share & { dimension: Dimension }>(`SELECT dimension, value, sum(visits) AS visits FROM pintaslink_breakdown WHERE day BETWEEN ? AND ? ${only} GROUP BY dimension, value`, ...range)) add(row.dimension, row)
  for (const dimension of DIMENSIONS) {
    for (const row of sql.exec<Share>(`SELECT ${dimension} AS value, count(*) AS visits FROM pintaslink_visits WHERE id > ? AND day BETWEEN ? AND ? ${only} GROUP BY ${dimension}`, last_id, ...range)) add(dimension, row)
  }
  const breakdown = Object.fromEntries(DIMENSIONS.map(dimension => [dimension, topShares([...shares[dimension]].map(([value, visits]) => ({ value, visits })))])) as Record<Dimension, Share[]>

  const top = linkId === null ? sql.exec<Stats['top'][number]>(`SELECT l.id, l.code, l.title, sum(d.clicks + d.scans) AS visits
    FROM pintaslink_daily d JOIN pintaslink_links l ON l.id = d.link_id WHERE d.day BETWEEN ? AND ? GROUP BY l.id ORDER BY visits DESC, l.id LIMIT ${TOP_LINKS}`, from, to).toArray() : []
  return { from, to, today, totals, days, breakdown, top }
}

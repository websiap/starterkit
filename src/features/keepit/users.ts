// A user's app settings and statistics. Runs inside the Durable Object.
import { activeAccount, clearAttemptKeys, reserveAttemptKeys, verifyPassword } from '@/features/auth/server'
import { DEFAULT_SETTINGS, type BookmarkSource, type UserSettings, type UserStats } from './contract'
import type { Failure } from './failure'
import { attemptKeys, TOO_MANY } from './keys'

export function getSettings(sql: SqlStorage, userId: number): UserSettings {
  const row = sql.exec<{ data: string }>('SELECT data FROM kp_user_settings WHERE user_id = ?', userId).toArray()[0]
  return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.data) as Partial<UserSettings> : {}) }
}

export function updateSettings(sql: SqlStorage, userId: number, changes: Partial<UserSettings>): null {
  if (Object.keys(changes).length) {
    sql.exec('INSERT INTO kp_user_settings (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data',
      userId, JSON.stringify({ ...getSettings(sql, userId), ...changes }))
  }
  return null
}

/**
 * Deletes the caller's own account and, by cascade, everything it has. Attempts count with those of the login. The
 * message is not tRPC's own `UNAUTHORIZED`, which would sign the app out.
 */
export async function deleteAccount(storage: DurableObjectStorage, pepper: string, userId: number, password: string, clientKey: string): Promise<null | Failure> {
  const { sql } = storage
  const before = activeAccount(sql, userId)
  if (!before) return { error: 'UNAUTHORIZED' }
  if (before.user.role === 'admin') return { error: 'FORBIDDEN', message: 'An admin account cannot be deleted from the app.' }
  const attempts = attemptKeys(clientKey, before.user.username)
  if (storage.transactionSync(() => reserveAttemptKeys(sql, attempts.limits))) return TOO_MANY
  const { ok } = await verifyPassword(password, before.passwordHash, pepper)
  // Read again: the account may have changed while the password was checked.
  const account = activeAccount(sql, userId)
  if (!ok || account?.passwordHash !== before.passwordHash) return { error: 'UNAUTHORIZED', message: 'Wrong password.' }
  if (account.user.role === 'admin') return { error: 'FORBIDDEN', message: 'An admin account cannot be deleted from the app.' }
  clearAttemptKeys(sql, attempts.keys)
  sql.exec('DELETE FROM users WHERE id = ?', userId)
  return null
}

const DAY = 24 * 60 * 60 * 1000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The most frequent first, at most `max`. */
const top = <K>(counts: Map<K, number>, max = Infinity) => [...counts].sort((a, b) => b[1] - a[1]).slice(0, max)
const add = <K>(counts: Map<K, number>, key: K) => counts.set(key, (counts.get(key) ?? 0) + 1)

function countStats(sql: SqlStorage, userId: number): UserStats {
  const count = (query: string) => sql.exec<{ n: number }>(query, userId).one().n
  // `getDay` and `getHours` of the user's time zone.
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: getSettings(sql, userId).timezone, hour: 'numeric', weekday: 'short', hourCycle: 'h23' })
  const now = Date.now()
  const byType = { link: 0, text: 0, asset: 0 }
  const domains = new Map<string, number>()
  const sources = new Map<BookmarkSource | null, number>()
  const hours = Array.from({ length: 24 }, () => 0)
  const days = Array.from({ length: 7 }, () => 0)
  let [total, favourites, archived, week, month, year] = [0, 0, 0, 0, 0, 0]
  for (const row of sql.exec<{ type: keyof typeof byType; archived: number; favourited: number; source: BookmarkSource | null; created_at: string; url_key: string | null }>(
    'SELECT b.type, b.archived, b.favourited, b.source, b.created_at, l.url_key FROM kp_bookmarks b LEFT JOIN kp_links l ON l.bookmark_id = b.id WHERE b.user_id = ?', userId)) {
    total++
    byType[row.type]++
    favourites += row.favourited
    archived += row.archived
    add(sources, row.source)
    if (row.url_key) add(domains, new URL(row.url_key).hostname.replace(/^www\./, ''))
    const created = new Date(row.created_at)
    const age = now - created.getTime()
    if (age <= 7 * DAY) week++
    if (age <= 30 * DAY) month++
    if (age <= 365 * DAY) year++
    const parts = clock.formatToParts(created)
    const part = (type: string) => parts.find(found => found.type === type)!.value
    hours[Number(part('hour'))]!++
    days[WEEKDAYS.indexOf(part('weekday'))]!++
  }
  const files = sql.exec<{ type: string; count: number; totalSize: number }>(
    'SELECT content_type AS type, count(*) AS count, sum(size) AS totalSize FROM kp_assets WHERE user_id = ? GROUP BY content_type ORDER BY totalSize DESC', userId).toArray()
  return {
    numBookmarks: total, numFavorites: favourites, numArchived: archived,
    numTags: count('SELECT count(*) AS n FROM kp_tags WHERE user_id = ?'),
    numLists: count('SELECT count(*) AS n FROM kp_lists WHERE user_id = ?'),
    numHighlights: count('SELECT count(*) AS n FROM kp_highlights WHERE user_id = ?'),
    bookmarksByType: byType,
    topDomains: top(domains, 10).map(([domain, count]) => ({ domain, count })),
    totalAssetSize: files.reduce((sum, file) => sum + file.totalSize, 0), assetsByType: files,
    bookmarkingActivity: {
      thisWeek: week, thisMonth: month, thisYear: year,
      byHour: hours.map((count, hour) => ({ hour, count })), byDayOfWeek: days.map((count, day) => ({ day, count })),
    },
    tagUsage: sql.exec<{ name: string; count: number }>(`SELECT t.name, count(*) AS count FROM kp_tags t JOIN kp_bookmark_tags bt ON bt.tag_id = t.id
      WHERE t.user_id = ? GROUP BY t.id ORDER BY count DESC, t.name LIMIT 10`, userId).toArray(),
    bookmarksBySource: top(sources).map(([source, count]) => ({ source, count })),
  }
}

// Counting reads every bookmark of the user, and the app asks each time its Lists tab opens. Kept until a write
// (`forgetStats`, called by the plugin's afterWrite), and for ten minutes at most: "this week" moves on by itself.
const cache = new WeakMap<SqlStorage, Map<number, { at: number; stats: UserStats }>>()

export function getStats(sql: SqlStorage, userId: number): UserStats {
  const users = cache.get(sql) ?? new Map<number, { at: number; stats: UserStats }>()
  cache.set(sql, users)
  const kept = users.get(userId)
  if (kept && Date.now() - kept.at < 10 * 60 * 1000) return kept.stats
  const stats = countStats(sql, userId)
  users.set(userId, { at: Date.now(), stats })
  return stats
}

export const forgetStats = (sql: SqlStorage) => { cache.delete(sql) }

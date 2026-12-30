// Results that are the same for everyone, kept in the Durable Object's memory until something is written (the approach of
// `usecase/feedback`, cache.ts). Keyed by SqlStorage, so a fresh test database never sees another's.
const MAX_ENTRIES = 500
const caches = new WeakMap<SqlStorage, Map<string, unknown>>()

export function cached<T>(sql: SqlStorage, key: string, load: () => T): T {
  let entries = caches.get(sql)
  if (!entries) caches.set(sql, entries = new Map())
  if (entries.has(key)) return entries.get(key) as T
  const value = load()
  if (entries.size >= MAX_ENTRIES) entries.clear()
  entries.set(key, value)
  return value
}

// Writes that change nothing the public pages show. Any other write, of any plugin (settings, a renamed or deleted
// account), clears the cache.
const PRIVATE_WRITES = new Set([
  'login', 'logout', 'changePassword', 'authGoogleStart', 'authGoogleConsume', 'authRecoveryAdmins', 'authRecover', 'recoverAdmin', 'createUser', 'register',
  'urunjawabReport', 'urunjawabReadNotifications',
])
export function clearCache(sql: SqlStorage, method: string): void {
  if (!PRIVATE_WRITES.has(method)) caches.delete(sql)
  // The kept sitemap may still hold the address made from an erased title.
  if (method === 'urunjawabRemoveVersion' || method === 'urunjawabErasePost') kept.delete(sql)
}

const HOUR = 60 * 60 * 1000
const kept = new WeakMap<SqlStorage, Map<string, { until: number; value: unknown }>>()
/**
 * A result that reads a whole table, kept through writes: an hour for every 5,000 rows, so its cost per day stays the
 * same however large the community grows. Under 1,000 rows it is read every time.
 */
export function keptBySize<T>(sql: SqlStorage, key: string, load: () => T, rowsOf: (value: T) => number): T {
  let entries = kept.get(sql)
  if (!entries) kept.set(sql, entries = new Map())
  const entry = entries.get(key)
  if (entry && Date.now() < entry.until) return entry.value as T
  const value = load(), rows = rowsOf(value)
  if (rows >= 1000) entries.set(key, { until: Date.now() + rows / 5000 * HOUR, value })
  return value
}

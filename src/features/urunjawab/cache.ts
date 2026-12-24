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
}

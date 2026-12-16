// The storefront's read-mostly data, cached in the Durable Object's memory per database (WeakMap: fresh test databases
// never leak) and invalidated by every write that may change it (plugin `afterWrite`). Copied from shopkit's cache.ts.
import type { Storefront } from './contract'

/** Browsers and shared caches may keep a storefront page a minute, and serve it stale while refetching. */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'

const MAX_ENTRIES = 50
const caches = new WeakMap<SqlStorage, Map<string, Storefront | null>>()

export function cached(sql: SqlStorage, slug: string, load: () => Storefront | null): Storefront | null {
  let pages = caches.get(sql)
  if (!pages) caches.set(sql, (pages = new Map()))
  if (pages.has(slug)) return pages.get(slug)!
  const value = load()
  if (pages.size >= MAX_ENTRIES) pages.clear()
  pages.set(slug, value)
  return value
}

export const invalidateStorefront = (sql: SqlStorage) => { caches.delete(sql) }

// Writes that never change the storefront: sessions and password changes. Every other write invalidates (cheap: the
// next visit reads the few rows again).
const NON_STOREFRONT_WRITES = new Set(['login', 'logout', 'register', 'changePassword', 'recoverAdmin', 'authRecover', 'authRecoveryAdmins'])
export const invalidatesStorefront = (method: string) => !NON_STOREFRONT_WRITES.has(method)

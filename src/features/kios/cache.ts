// The storefront's read-mostly data, cached in the Durable Object's memory per database (WeakMap: fresh test databases
// never leak) and invalidated by every write that may change it (plugin `afterWrite`). Copied from shopkit's cache.ts.
/** Browsers and shared caches may keep a storefront page a minute, and serve it stale while refetching. */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'

/** How long a page with that header may be shown: `max-age` and then the stale time. */
const PAGE_LIFE = 360_000

/** The header of a page whose price changes at `change`: it never outlives that moment (SPEC 17). */
export function cacheControlUntil(change: number | null, now: number): string {
  if (change === null || change - now >= PAGE_LIFE) return PUBLIC_CACHE_CONTROL
  return `public, max-age=${Math.min(60, Math.max(0, Math.floor((change - now) / 1000)))}`
}

const MAX_ENTRIES = 50
const caches = new WeakMap<SqlStorage, Map<string, unknown>>()

/** `key`: a tab's slug ('' for the home page), `p:<code>` for a product page, or `r:<id>` for its reviews (slugs never hold a colon). */
export function cached<T>(sql: SqlStorage, key: string, load: () => T): T {
  let pages = caches.get(sql)
  if (!pages) caches.set(sql, (pages = new Map()))
  if (pages.has(key)) return pages.get(key) as T
  const value = load()
  if (pages.size >= MAX_ENTRIES) pages.clear()
  pages.set(key, value)
  return value
}

export const invalidateStorefront = (sql: SqlStorage) => { caches.delete(sql) }

// Writes that never change the storefront: sessions (staff and buyers), password changes, voucher checks (attempts only), and the view and click counts. Every other write invalidates (cheap: the
// next visit reads the few rows again).
const NON_STOREFRONT_WRITES = new Set(['login', 'logout', 'register', 'changePassword', 'recoverAdmin', 'authRecover', 'authRecoveryAdmins',
  'kiosBuyerRequestCode', 'kiosBuyerSignIn', 'kiosBuyerSignOut', 'kiosCheckVoucher', 'kiosRecordHit'])
export const invalidatesStorefront = (method: string) => !NON_STOREFRONT_WRITES.has(method)

// The storefront's read-mostly data, cached in the Durable Object's memory per database (WeakMap: fresh test databases
// never leak) and invalidated by every write that may change it (plugin `afterWrite`). Copied from shopkit's cache.ts.
/** Browsers and shared caches may keep a storefront page a minute, and serve it stale while refetching. */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'

const MAX_ENTRIES = 50
const caches = new WeakMap<SqlStorage, Map<string, unknown>>()

/** `key`: a tab's slug ('' for the home page), or `p:<code>` for a product page (slugs never hold a colon). */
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

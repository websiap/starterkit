// Filters: the places where a plugin or the project may change a value the starter computes, without editing the
// starter. Each filter is declared here with its value type and context. A plugin sets `filters` in its plugin.ts;
// the project in src/project/filters.ts (`export default { ... } satisfies FilterFns`). They run in plugin order,
// the project's last, each receiving the value the previous one returned.
//
// Add a filter here, on `main`, when a project needs to change something the starter decides; keep the default
// equal to the old behaviour. Never add one speculatively.
import type { AuthUser } from '@/features/auth/contract'

/** A stored-hash format login accepts besides the starter's (accounts imported from another system). */
export type PasswordVerifier = {
  /** Whether `stored` is a hash in this format. */
  matches: (stored: string) => boolean
  /** Whether `password` matches `stored`. Called only when `matches` is true. */
  verify: (password: string, stored: string) => Promise<boolean>
}

export interface FilterMap {
  /** Extra hash formats for login and password checks. A matching hash is replaced by the starter's after the next login. Default: none. */
  'auth.passwordVerifiers': { value: PasswordVerifier[]; args: [] }
  /**
   * Whether a password typed at login, or as the current password when changing it, is plausible enough to check.
   * Default: what a new password needs (ProjectConfig `passwordMinLength`, 12 by default, to 128 characters). It is
   * always a string of at most 128 characters. New passwords still need that.
   */
  'auth.loginPasswordValid': { value: boolean; args: [password: string] }
  /** Where a signed-in user lands after login or when opening /login. Default: `/app`. */
  'auth.homeAfterLogin': { value: string; args: [user: AuthUser] }
  /**
   * Extra response headers of the SPA pages: /app, /admin, the account screens, and every other spaPage() page, by path.
   * Not of server-rendered pages, redirects, or the API. `Cache-Control` stays `no-store`. Default: none.
   */
  'spa.headers': { value: Record<string, string>; args: [path: string] }
}

export type FilterName = keyof FilterMap
export type FilterFn<K extends FilterName> = (value: FilterMap[K]['value'], ...args: FilterMap[K]['args']) => FilterMap[K]['value']
export type FilterFns = { [K in FilterName]?: FilterFn<K> }

let chain: readonly FilterFns[] = []

/** Sets the filters of this build, in order. Called once by src/server/plugins.ts; tests may call it and restore it. */
export function setFilters(list: readonly FilterFns[]): readonly FilterFns[] {
  const previous = chain
  chain = list
  return previous
}

/** Runs `value` through every filter registered under `name`. */
export function applyFilter<K extends FilterName>(name: K, value: FilterMap[K]['value'], ...args: FilterMap[K]['args']): FilterMap[K]['value'] {
  for (const filters of chain) {
    const filter = filters[name] as FilterFn<K> | undefined
    if (filter) value = filter(value, ...args)
  }
  return value
}

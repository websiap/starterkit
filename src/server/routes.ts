// Server routes come from the plugins: `src/features/<name>/routes/api/**/*.ts` answers under /api, and
// `src/features/<name>/routes/public/**/*.tsx` is a server-rendered page at the same path without `/public`.
// `index` is the folder's own path and `[param]` a path parameter. A disabled plugin's routes are not registered.
// `routes/public/[...path].tsx` is a fallback, asked before the 404 page (fallbackRoutes). An API route file that
// exports `access = 'public'` needs no session (not under /api/admin); one that exports `upload = { maxSize }` takes
// multipart/form-data writes up to that size. A public route file that exports `publicSettings = false` skips the
// per-request `publicSettings()` Durable Object RPC.
import type { Context, Handler } from 'hono'
import type { Env, FallbackRoute, ServerRoute } from './types'

export type RouteEntry = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; handler: Handler<Env>; file: string; public: boolean
  /** Set when the file exports `upload`: its writes take multipart/form-data up to `maxSize` bytes. */
  upload: { maxSize: number } | null
  /** False when a public route explicitly exports `publicSettings = false` to skip loading public settings. */
  publicSettings: boolean
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
const FILE = /^\/src\/features\/([^/]+)\/routes\/(api|public)\/(.+)\.tsx?$/
const FALLBACK = /^\/src\/features\/([^/]+)\/routes\/public\/\[\.\.\.\w+\]\.tsx$/
// Paths the MCP plugin serves itself (src/index.tsx mounts them before any route): no other plugin may answer them.
const MCP_PREFIXES = ['/mcp', '/.well-known']
const MCP_EXACT = ['/oauth', '/oauth/authorize', '/oauth/register', '/oauth/token', '/oauth/revoke']
const isMcpPath = (path: string) =>
  MCP_EXACT.includes(path) || MCP_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`))
const isCatchAll = (file: string) => /\[\.\.\.\w+\]/.test(file)

/** `routes/api/notes/[id].ts` → `/api/notes/:id`; `routes/public/index.tsx` → `/`. */
export function routePath(area: 'api' | 'public', rest: string) {
  const path = `/${rest}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, ':$1')
  return area === 'api' ? `/api${path}` : path || '/'
}

/**
 * The routes of the given plugins, keyed by file as `import.meta.glob` returns them. Static segments come before
 * parameters (comparePaths), so `/api/notes/new` is never taken by `/api/notes/:id`, at any depth. `replace` is ProjectConfig `replace`: a path
 * listed there comes only from the plugin it names. Throws when a route sits in a folder that is not a plugin, or when
 * two files answer the same method and path. Pure, for tests.
 */
export function serverRoutes(modules: Record<string, ServerRoute>, pluginNames: Set<string>, activeNames: Set<string>,
  replace: Record<string, string> = {}): RouteEntry[] {
  for (const [path, plugin] of Object.entries(replace)) {
    if (!pluginNames.has(plugin)) throw new Error(`ProjectConfig replace: ${path} names ${plugin}, which is not a plugin.`)
  }
  const entries: RouteEntry[] = []
  const seen = new Map<string, string>()
  for (const [file, handlers] of Object.entries(modules)) {
    const match = FILE.exec(file)
    if (!match) throw new Error(`${file}: not a route file (routes/api/**/*.ts or routes/public/**/*.tsx).`)
    const [, plugin, area, rest] = match as unknown as [string, string, 'api' | 'public', string]
    if (!pluginNames.has(plugin)) throw new Error(`${file}: src/features/${plugin} has routes but no plugin.ts.`)
    if (isCatchAll(file)) {
      if (!FALLBACK.test(file)) throw new Error(`${file}: a catch-all route is only routes/public/[...path].tsx (a fallback).`)
      continue
    }
    if (!activeNames.has(plugin)) continue
    const path = routePath(area, rest)
    if (replace[path] !== undefined && replace[path] !== plugin) continue
    if (plugin !== 'mcp' && activeNames.has('mcp') && isMcpPath(path)) {
      throw new Error(`${file}: ${path} is reserved for the MCP server (${[...MCP_PREFIXES, ...MCP_EXACT].join(', ')}). Disable the mcp plugin in src/project/config.ts to use it.`)
    }
    if (handlers.access !== undefined) {
      if (handlers.access !== 'public' || area !== 'api') throw new Error(`${file}: \`access\` is only 'public', on an API route.`)
      if (path === '/api/admin' || path.startsWith('/api/admin/')) throw new Error(`${file}: an /api/admin route cannot be public.`)
    }
    if (handlers.upload !== undefined) {
      const size = handlers.upload?.maxSize
      if (area !== 'api' || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
        throw new Error(`${file}: \`upload\` is { maxSize: <bytes> }, on an API route.`)
      }
    }
    if (handlers.publicSettings !== undefined) {
      if (area !== 'public' || typeof handlers.publicSettings !== 'boolean') {
        throw new Error(`${file}: \`publicSettings\` is a boolean, on a public route.`)
      }
    }
    for (const method of METHODS) {
      const handler = handlers[method]
      if (!handler) continue
      const key = `${method} ${path}`
      const other = seen.get(key)
      if (other) throw new Error(`${key} is answered by both ${other} and ${file}. Disable one of the plugins.`)
      seen.set(key, file)
      entries.push({ method, path, handler, file, public: handlers.access === 'public', upload: handlers.upload ?? null, publicSettings: handlers.publicSettings !== false })
    }
  }
  return entries.sort((a, b) => comparePaths(a.path, b.path))
}

/**
 * Registration order: segment by segment, a static segment before a parameter, so `/a/:id/b/new` comes before
 * `/a/:id/b/:other` (comparing whole paths would not: both have a parameter). Then by name; a prefix first.
 */
export function comparePaths(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i]!
    const y = right[i]!
    if (x === y) continue
    const param = Number(x.startsWith(':')) - Number(y.startsWith(':'))
    return param || x.localeCompare(y)
  }
  return left.length - right.length
}

const pattern = (path: string) => new RegExp('^' + path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/]+') + '$')

/**
 * The route that answers `method` and `path`, or undefined. `entries` is serverRoutes' order (static paths first),
 * the order Hono tries them in, so a public `/api/links/:id` never opens a private `/api/links/new`. Pure, for tests.
 */
export function routeAt(entries: readonly RouteEntry[]): (method: string, path: string) => RouteEntry | undefined {
  const compiled = entries.map(entry => ({ entry, regex: pattern(entry.path) }))
  return (method, path) => compiled.find(({ entry, regex }) => entry.method === method && regex.test(path))?.entry
}

/** Whether the route that answers `method` and `path` is public (`access = 'public'`). Pure, for tests. */
export function publicRoute(entries: readonly RouteEntry[]): (method: string, path: string) => boolean {
  const at = routeAt(entries)
  return (method, path) => at(method, path)?.public ?? false
}

/**
 * The fallbacks (`routes/public/[...path].tsx`) of the enabled plugins, in plugin order (`activeNames` is ordered).
 * Each must export `GET`. Pure, for tests.
 */
export function fallbackRoutes(modules: Record<string, Partial<FallbackRoute>>, activeNames: readonly string[]): FallbackRoute['GET'][] {
  const byPlugin = new Map<string, FallbackRoute['GET']>()
  for (const [file, module] of Object.entries(modules)) {
    const plugin = FALLBACK.exec(file)?.[1]
    if (!plugin) continue
    if (!module.GET) throw new Error(`${file}: a fallback exports GET.`)
    if (byPlugin.has(plugin)) throw new Error(`${file}: plugin ${plugin} has two fallbacks.`)
    byPlugin.set(plugin, module.GET)
  }
  return activeNames.flatMap(name => byPlugin.get(name) ?? [])
}

/**
 * The page of the first fallback that knows the path; `null` when none does. HEAD is answered like GET, as Hono does for
 * routes (it leaves the body out): a crawler that checks a page with HEAD must not be told it is missing.
 */
export async function fallbackResponse(fallbacks: readonly FallbackRoute['GET'][], c: Context<Env>): Promise<Response | null> {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return null
  for (const fallback of fallbacks) {
    const response = await fallback(c)
    if (response) return response
  }
  return null
}

// Server routes come from the plugins: `src/features/<name>/routes/api/**/*.ts` answers under /api, and
// `src/features/<name>/routes/public/**/*.tsx` is a server-rendered page at the same path without `/public`.
// `index` is the folder's own path and `[param]` a path parameter. A disabled plugin's routes are not registered.
// `routes/public/[...path].tsx` is a fallback, asked before the 404 page (fallbackRoutes).
import type { Handler } from 'hono'
import type { Env, FallbackRoute, ServerRoute } from './types'

export type RouteEntry = { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string; handler: Handler<Env>; file: string }

const METHODS = ['GET', 'POST', 'PUT', 'DELETE'] as const
const FILE = /^\/src\/features\/([^/]+)\/routes\/(api|public)\/(.+)\.tsx?$/
const FALLBACK = /^\/src\/features\/([^/]+)\/routes\/public\/\[\.\.\.\w+\]\.tsx$/
const isCatchAll = (file: string) => /\[\.\.\.\w+\]/.test(file)

/** `routes/api/notes/[id].ts` → `/api/notes/:id`; `routes/public/index.tsx` → `/`. */
export function routePath(area: 'api' | 'public', rest: string) {
  const path = `/${rest}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, ':$1')
  return area === 'api' ? `/api${path}` : path || '/'
}

/**
 * The routes of the given plugins, keyed by file as `import.meta.glob` returns them. Static paths come before
 * parameter paths so `/api/notes/new` is never taken by `/api/notes/:id`. Throws when a route sits in a folder
 * that is not a plugin, or when two files answer the same method and path. Pure, for tests.
 */
export function serverRoutes(modules: Record<string, ServerRoute>, pluginNames: Set<string>, activeNames: Set<string>): RouteEntry[] {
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
    for (const method of METHODS) {
      const handler = handlers[method]
      if (!handler) continue
      const key = `${method} ${path}`
      const other = seen.get(key)
      if (other) throw new Error(`${key} is answered by both ${other} and ${file}. Disable one of the plugins.`)
      seen.set(key, file)
      entries.push({ method, path, handler, file })
    }
  }
  return entries.sort((a, b) => Number(a.path.includes(':')) - Number(b.path.includes(':')) || a.path.localeCompare(b.path))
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

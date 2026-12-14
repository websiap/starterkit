// `serverApi.rootPaths`: top-level paths a plugin serves from its serverApi prefix, for clients that call fixed paths
// at the root of a server (a Bitwarden client calls /api/sync and /identity/connect/token on the URL it is given).
// The Worker rewrites such a request's path before routing (withRootPaths in src/index.tsx).

/** A route as rootPathRewriter needs it: its path and the file it came from (which names its plugin). */
type RouteLike = { path: string; file: string }
/** An enabled plugin's serverApi, with the plugin's name. */
export type RootPathApi = { plugin: string; prefix: string; rootPaths: readonly string[] }

const pluginOf = (file: string) => /^\/src\/features\/([^/]+)\//.exec(file)?.[1]
const segments = (path: string) => path.split('/').filter(Boolean)
const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')

/**
 * The path a request is served at: `/<claim>/rest`, with `claim` in a plugin's `rootPaths` (one segment, `identity`,
 * or two, `api/sync`), becomes `<prefix>/<claim>/rest`. A path whose first two segments another plugin uses (a route of its own or its serverApi
 * prefix sits there, as `/api/notes` for `/api/notes/:id`) stays with it, and so does a path under the plugin's own
 * prefix. Returns null to leave the request alone. Pure, for tests.
 */
export function rootPathRewriter(apis: readonly RootPathApi[], routes: readonly RouteLike[]): (path: string) => string | null {
  const claims = apis.flatMap(api => api.rootPaths.map(claim => ({ parts: segments(claim), api })))
  if (!claims.length) return () => null
  // First two segments of every other plugin's route and prefix, per claiming plugin.
  const usedBy = (plugin: string) => [
    ...routes.filter(route => pluginOf(route.file) !== plugin).map(route => segments(route.path).slice(0, 2)),
    ...apis.filter(api => api.plugin !== plugin).map(api => segments(api.prefix).slice(0, 2)),
  ]
  const used = new Map(claims.map(({ api }) => [api.plugin, usedBy(api.plugin)]))
  return (path) => {
    const [first, second] = segments(path)
    const claim = claims.find(({ parts: [a, b] }) => a === first && (b === undefined || b === second))
    if (!claim || apis.some(api => under(path, api.prefix))) return null
    // `/api` alone is taken by any route under it; `/api/x...` by a route at `/api/x...`, `/api/:param...`, or `/api`.
    const taken = used.get(claim.api.plugin)!.some(([a, b]) => a === first
      && (second === undefined || b === undefined ? second === undefined : b.startsWith(':') || b === second))
    return taken ? null : claim.api.prefix + path
  }
}

/** Wraps a Worker's `fetch` so a request at a claimed root path reaches the router at its rewritten path. */
export function withRootPaths<F extends (request: Request, ...rest: any[]) => Response | Promise<Response>>(fetch: F, rewrite: (path: string) => string | null): F {
  return ((request: Request, ...rest: unknown[]) => {
    const url = new URL(request.url)
    const path = rewrite(url.pathname)
    if (path === null) return fetch(request, ...rest)
    url.pathname = path
    return fetch(new Request(url, request), ...rest)
  }) as F
}

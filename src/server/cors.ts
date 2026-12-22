import { cors } from 'hono/cors'
import type { MiddlewareHandler } from 'hono'
import type { Env } from './types'
import type { Plugin } from './plugin'

type ServerApi = NonNullable<Plugin['serverApi']>

export function serverApiMatcher(apis: readonly ServerApi[]) {
  return (path: string) => apis.find(({ prefix }) => path === prefix || path.startsWith(prefix + '/'))
}

const DEFAULT_HEADERS = ['Content-Type', 'Authorization', 'X-Private-Api-Key']
const corsFor = (allowHeaders: readonly string[]) => cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: [...DEFAULT_HEADERS, ...allowHeaders],
})
const defaultCors = corsFor([])
const byApi = new WeakMap<ServerApi, MiddlewareHandler>()

/** The CORS middleware of a serverApi: the default headers, plus its `cors.allowHeaders`. */
function corsOf(api: ServerApi): MiddlewareHandler {
  if (typeof api.cors !== 'object') return defaultCors
  let handler = byApi.get(api)
  if (!handler) byApi.set(api, handler = corsFor(api.cors.allowHeaders))
  return handler
}

/**
 * Middleware for `serverApi` prefixes that opt into `cors` (`true`, or `{ allowHeaders }` for extra request headers):
 * answers `OPTIONS` preflight and attaches CORS headers to every response under those prefixes (including
 * 401/404/500/503 responses).
 */
export function serverApiCors(serverApiOf: (path: string) => ServerApi | undefined): MiddlewareHandler<Env> {
  return async (c, next) => {
    const api = serverApiOf(c.req.path)
    if (!api?.cors) return next()
    const res = await corsOf(api)(c, next)
    if (res) return res
    if (!c.res.headers.has('Access-Control-Allow-Origin')) {
      const headers = new Headers(c.res.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      c.res = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers })
    }
  }
}

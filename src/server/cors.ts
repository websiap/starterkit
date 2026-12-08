import { cors } from 'hono/cors'
import type { MiddlewareHandler } from 'hono'
import type { Env } from './types'
import type { Plugin } from './plugin'

type ServerApi = NonNullable<Plugin['serverApi']>

export function serverApiMatcher(apis: readonly ServerApi[]) {
  return (path: string) => apis.find(({ prefix }) => path === prefix || path.startsWith(prefix + '/'))
}

const honoCors = cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Private-Api-Key'],
})

/**
 * Middleware for `serverApi` prefixes that opt into `cors: true`: answers `OPTIONS` preflight and attaches CORS
 * headers to every response under those prefixes (including 401/404/500/503 responses).
 */
export function serverApiCors(serverApiOf: (path: string) => ServerApi | undefined): MiddlewareHandler<Env> {
  return async (c, next) => {
    if (!serverApiOf(c.req.path)?.cors) return next()
    const res = await honoCors(c, next)
    if (res) return res
    if (!c.res.headers.has('Access-Control-Allow-Origin')) {
      const headers = new Headers(c.res.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      c.res = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers })
    }
  }
}

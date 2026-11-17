import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Probe } from '../../contract'
import { rateLimited } from '../../relay'

// GET /api/probe?host=<worker>.<subdomain>.workers.dev: what that app's GET /api/version answers. The page cannot read
// it itself (the app sends no CORS headers). Only that path, only on workers.dev, never following redirects.
export const access = 'public'

const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/

export const GET: Handler<Env> = async c => {
  const limited = await rateLimited(c)
  if (limited) return limited
  const host = c.req.query('host') ?? ''
  if (!HOST.test(host)) return c.json({ error: 'Alamat aplikasi tidak valid.' }, 400)
  const response = await fetch(`https://${host}/api/version`, { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => null)
  const body = response?.ok ? await response.json<Probe['version']>().catch(() => null) : (await response?.body?.cancel(), null)
  const version = body && typeof body.version === 'string' && Array.isArray(body.migrations) ? body : null
  return c.json({ status: response?.status ?? null, version } satisfies Probe)
}

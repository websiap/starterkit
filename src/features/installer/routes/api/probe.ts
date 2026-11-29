import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Probe } from '../../contract'
import { rateLimited } from '../../relay'

// Reads the version and optionally the public setup flag. No credentials are sent upstream or redirects followed.
const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/

async function readApp<T>(host: string, path: '/api/version' | '/api/auth/me') {
  const response = await fetch(`https://${host}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(8000), cache: 'no-store' }).catch(() => null)
  const body = response?.ok ? await response.json<T>().catch(() => null) : (await response?.body?.cancel(), null)
  return { status: response?.status ?? null, body }
}

export const GET: Handler<Env> = async c => {
  const limited = await rateLimited(c)
  if (limited) return limited
  const host = c.req.query('host') ?? ''
  if (!HOST.test(host)) return c.json({ error: 'Alamat aplikasi tidak valid.' }, 400)
  const [info, auth] = await Promise.all([
    readApp<Probe['version']>(host, '/api/version'),
    c.req.query('setup') === '1' ? readApp<{ setup?: unknown }>(host, '/api/auth/me') : null,
  ])
  const { status, body } = info
  const version = body && typeof body.version === 'string' && Array.isArray(body.migrations) ? body : null
  const setup = auth?.body?.setup
  c.header('Cache-Control', 'no-store')
  return c.json({ status, version, ...(auth ? { setup: typeof setup === 'boolean' ? setup : null } : {}) } satisfies Probe)
}

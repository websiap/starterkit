import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { WORKERS_DEV_HOST } from '../../contract'
import { rateLimited } from '../../relay'
import { probeApp } from '../../verify'

export const GET: Handler<Env> = async c => {
  const limited = await rateLimited(c)
  if (limited) return limited
  const host = c.req.query('host') ?? ''
  if (!WORKERS_DEV_HOST.test(host)) return c.json({ error: 'Alamat aplikasi tidak valid.' }, 400)
  c.header('Cache-Control', 'no-store')
  return c.json(await probeApp(host, c.req.query('setup') === '1'))
}

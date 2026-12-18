import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isFailure } from './contract'

/** The serverApi prefix bypasses browser authentication. Reuse only explicitly delegated session handlers. */
export function scoped(scope: 'read' | 'write', handler: Handler<Env>): Handler<Env> {
  return async (c, next) => {
    const token = /^Bearer\s+(\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1] ?? ''
    const access = await database(c.env).memokitAuthenticate(token)
    if (isFailure(access)) return c.json({ error: access.error }, access.status)
    if (scope === 'write' && access.scope !== 'write') return c.json({ error: 'Kunci API ini hanya memiliki izin baca.' }, 403)
    c.set('user', access.user)
    return handler(c, next)
  }
}

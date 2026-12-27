import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** A route outside `/api/admin/` that only the Pemilik may call: `Hanya Pemilik yang bisa ${action}.` for the Tim CS. */
export const ownerOnly = (action: string, handler: Handler<Env>): Handler<Env> => (c, next) =>
  c.get('user').role === 'admin' ? handler(c, next) : c.json({ error: `Hanya Pemilik yang bisa ${action}.` }, 403)

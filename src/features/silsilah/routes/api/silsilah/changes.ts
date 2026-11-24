import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

const integer = (value: string | undefined) => (value && /^\d{1,15}$/.test(value) ? Number(value) : undefined)

/** The history, newest first: `?cursor=<last id>&user=<account id>&action=create|update|delete|import`. */
export const GET: Handler<Env> = async (c) => {
  const action = c.req.query('action')
  return c.json(await database(c.env).silsilahChanges({
    cursor: integer(c.req.query('cursor')),
    userId: integer(c.req.query('user')),
    action: action && ['create', 'update', 'delete', 'import'].includes(action) ? action : undefined,
  }))
}

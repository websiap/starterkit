import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { positiveId } from '../../../contract'

export const GET: Handler<Env> = async c => c.json({ items: await database(c.env).urunjawabNotifications(c.get('user').id) })
/** Marks everything up to `last_id` as read. */
export const PUT: Handler<Env> = async c => {
  const last = positiveId((await jsonInput(c))?.last_id)
  if (last === null) return c.json({ error: 'Input tidak valid.' }, 400)
  await database(c.env).urunjawabReadNotifications(c.get('user').id, last)
  return c.json({ success: true })
}

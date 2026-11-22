import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The message templates list (administrator only).
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsTaskTemplates(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ templates: result })
}

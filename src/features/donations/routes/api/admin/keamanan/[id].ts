import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// One IP or WhatsApp entry of the allow/block lists (INVENTORY 16.1–16.2). Administrator only.
const idOf = (value: string | undefined) => {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (id === null) return c.json({ error: 'Entri tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsDeleteAccessRule(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

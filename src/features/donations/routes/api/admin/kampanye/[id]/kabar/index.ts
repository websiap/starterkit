import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { updateInput } from '@/features/donations/contract'

// The campaign's updates ("kabar"): the list, and writing a new one.
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const updates = await database(c.env).donationsUpdates(c.get('user').id, id)
  if ('error' in updates) return c.json({ error: updates.error }, updates.status)
  return c.json(updates)
}

export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = updateInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const updates = await database(c.env).donationsSaveUpdate(c.get('user').id, id, null, input)
  if ('error' in updates) return c.json({ error: updates.error }, updates.status)
  return c.json(updates)
}

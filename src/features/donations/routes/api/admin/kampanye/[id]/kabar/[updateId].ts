import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { updateInput } from '@/features/donations/contract'

// One update of the campaign: an edit, or a removal.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const updateId = Number(c.req.param('updateId'))
  const input = updateInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(updateId) || updateId <= 0 || !input) {
    return c.json({ error: 'Input tidak valid.' }, 400)
  }
  const updates = await database(c.env).donationsSaveUpdate(c.get('user').id, id, updateId, input)
  if ('error' in updates) return c.json({ error: updates.error }, updates.status)
  return c.json(updates)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const updateId = Number(c.req.param('updateId'))
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(updateId) || updateId <= 0) {
    return c.json({ error: 'Input tidak valid.' }, 400)
  }
  const updates = await database(c.env).donationsDeleteUpdate(c.get('user').id, id, updateId)
  if ('error' in updates) return c.json({ error: updates.error }, updates.status)
  return c.json(updates)
}

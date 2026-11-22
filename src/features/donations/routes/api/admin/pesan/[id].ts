import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { templateInput } from '@/features/donations/contract'

// The message templates (administrator only): the allowlisted-token texts CS messages are composed from.
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsTaskTemplates(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ templates: result })
}

export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = templateInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input template tidak valid.' }, 400)
  const result = await database(c.env).donationsTaskTemplateUpdate(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ template: result })
}

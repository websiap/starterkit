import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

/** `{ paused: boolean }` — pauses or resumes the whole dispatch. Paused, only internal work runs. */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const paused = (body as Record<string, unknown> | null)?.paused
  if (typeof paused !== 'boolean') return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsDispatchSet(c.get('user').id, paused)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

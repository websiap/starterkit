import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Fills an empty list with the example of the business's niche pack, all switched off. */
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).sapabotAddAutoExamples(c.get('user')?.id ?? null)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}

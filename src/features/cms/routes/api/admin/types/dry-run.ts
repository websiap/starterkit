import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { invalidDefinition } from './index'

// The body is the definition file itself. Writes nothing.
export const POST: Handler<Env> = async (c) => {
  const body: unknown = await c.req.json().catch(() => undefined)
  if (body === undefined) return c.json({ error: 'Berkas bukan JSON yang valid.' }, 400)
  const result = await database(c.env).cmsDryRunContentType(body)
  return 'errors' in result ? invalidDefinition(c, result.errors) : c.json(result)
}

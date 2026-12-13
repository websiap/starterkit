import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseFlowExport } from '@/features/flowkit/templates'

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const parsed = parseFlowExport(await c.req.json().catch(() => null))
  if (!parsed) return c.json({ error: 'Format JSON alur tidak valid.' }, 400)
  const result = await database(c.env).flowkitImportFlow(user.id, parsed)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ flow: result.flow }, 201)
}

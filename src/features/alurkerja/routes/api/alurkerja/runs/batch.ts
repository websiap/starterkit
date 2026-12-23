import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parseBatchInput } from '@/features/alurkerja/contract-automation'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Starts one run per row, in the background. `?preview=1` only checks the rows. */
export const POST: Handler<Env> = async (c) => {
  const input = parseBatchInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const db = database(c.env)
  const result = c.req.query('preview') === '1'
    ? await db.alurkerjaPreviewBatch(c.get('user').id, input.data)
    : await db.alurkerjaStartBatch(c.get('user').id, input.data)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

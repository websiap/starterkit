import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID alur kerja tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaPublishWorkflow(c.get('user').id, id)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

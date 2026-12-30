import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const id = parsePositiveId(c.req.param('id'))
  const taskKey = c.req.param('taskKey')
  if (!id || !taskKey) return c.json({ error: 'Permintaan persetujuan tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaResetApproval(c.get('user').id, id, taskKey)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

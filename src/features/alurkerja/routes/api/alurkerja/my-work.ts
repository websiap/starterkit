import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const workflowId = parsePositiveId(c.req.query('workflowId')) ?? undefined
  const res = await database(c.env).alurkerjaMyWork(c.get('user').id, { workflowId })
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const workflowId = parsePositiveId(c.req.query('workflowId'))
  if (!workflowId) return c.json({ error: 'ID alur kerja tidak valid.' }, 400)
  const result = await database(c.env).alurkerjaGetWorkflowReportFields(user.id, workflowId)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data)
}

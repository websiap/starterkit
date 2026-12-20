import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseWorkflowSaveInput } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const parsed = parseWorkflowSaveInput(body)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const res = await database(c.env).alurkerjaSaveWorkflow(c.get('user').id, parsed.data)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data, 201)
}

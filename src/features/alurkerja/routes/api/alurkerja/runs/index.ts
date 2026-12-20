import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePositiveId, parseStartRunInput, type RunStatus } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => {
  const rawStatus = c.req.query('status')
  const status: RunStatus | undefined =
    rawStatus === 'active' || rawStatus === 'completed' || rawStatus === 'archived' ? rawStatus : undefined
  const workflowId = parsePositiveId(c.req.query('workflowId')) ?? undefined
  const mine = c.req.query('mine') === '1'
  const res = await database(c.env).alurkerjaListRuns(c.get('user').id, { status, workflowId, mine })
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data)
}

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parseStartRunInput(body)
  if (!input) return c.json({ error: 'Data eksekusi tidak valid.' }, 400)
  const res = await database(c.env).alurkerjaStartRun(c.get('user').id, input)
  if (!res.ok) return c.json({ error: res.error }, res.status as ContentfulStatusCode)
  return c.json(res.data, 201)
}

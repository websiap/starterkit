import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const rawFlow = c.req.query('flowId')
  const flowId = rawFlow && Number.isSafeInteger(Number(rawFlow)) && Number(rawFlow) > 0 ? Number(rawFlow) : undefined
  const rawLimit = c.req.query('limit')
  const limit = rawLimit && Number.isSafeInteger(Number(rawLimit)) ? Number(rawLimit) : 50
  const executions = await database(c.env).flowkitListExecutions(user.id, flowId, limit)
  return c.json({ executions })
}

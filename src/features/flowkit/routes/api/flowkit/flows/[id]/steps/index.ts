import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseStepInput } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const flowId = parseId(c.req.param('id'))
  if (!flowId) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  const input = parseStepInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data langkah tidak valid.' }, 400)
  const result = await database(c.env).flowkitAddStep(user.id, flowId, input)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ step: result.step }, 201)
}

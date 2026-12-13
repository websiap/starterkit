import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isPlainObject } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const flowId = parseId(c.req.param('id'))
  if (!flowId) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  const raw = await c.req.json().catch(() => null)
  if (!isPlainObject(raw) || !Array.isArray(raw.stepIds)) {
    return c.json({ error: 'Daftar stepIds tidak valid.' }, 400)
  }
  const stepIds = raw.stepIds.map(Number)
  if (stepIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    return c.json({ error: 'Daftar stepIds tidak valid.' }, 400)
  }
  const result = await database(c.env).flowkitReorderSteps(user.id, flowId, stepIds)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ steps: result.steps })
}

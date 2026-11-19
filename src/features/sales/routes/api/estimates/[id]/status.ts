import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** `{ status }`: marks the estimate draft, sent, accepted, or rejected. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const status = body && typeof body === 'object' && 'status' in body ? (body as { status: unknown }).status : null
  if (typeof status !== 'string') return c.json({ error: 'Status tidak valid.', field: 'status' }, 400)
  return reply(c, await database(c.env).salesSetEstimateStatus(id, status))
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Catatan staf on an order. */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { note?: unknown } | null
  if (typeof body?.note !== 'string') return invalidRequest(c)
  const result = await database(c.env).shopkitSaveStaffNote(c.get('user').id, c.req.param('number') ?? '', body.note.slice(0, 10_000))
  if (!result) return notFound(c, 'Pesanan')
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

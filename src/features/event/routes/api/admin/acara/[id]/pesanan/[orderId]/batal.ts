import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Batalkan: releases the tickets; `{ refund: true }` also records the paid amount as refunded. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const body = await jsonInput(c)
  const result = await database(c.env).eventCancelOrder(id, orderId, c.get('user').username, body?.refund === true)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : staffOrderMissing(c)
}

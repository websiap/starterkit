import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/schoolpay/http'
import { parseId } from '@/features/schoolpay/contract'

/** `?kelas=`: the class's students who may move on and the next year's classes. */
export const GET: Handler<Env> = async (c) => {
  const classId = parseId(c.req.query('kelas'))
  if (classId === null) return c.json({ error: 'Kelas tidak valid.' }, 400)
  return reply(c, await database(c.env).schoolpayPromotionPreview(userId(c), classId))
}

/** `{ fromClassId, studentIds, toClassId }` or `{ fromClassId, studentIds, graduate: true }`. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayPromote(userId(c), input))
}

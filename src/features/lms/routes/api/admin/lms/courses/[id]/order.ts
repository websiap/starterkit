import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseOrder } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** `{ topics: [{ id, lessons: [id, ...] }, ...] }`: the whole order of the course; answers the curriculum. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const order = parseOrder(await body(c))
  if (!order) return c.json({ error: MESSAGES.order }, 400)
  const curriculum = await database(c.env).lmsReorder(id, order)
  if (curriculum === 'mismatch') return c.json({ error: 'Kurikulum sudah berubah. Muat ulang halaman, lalu atur lagi urutannya.' }, 409)
  return curriculum ? c.json(curriculum) : missing(c, 'Kursus')
}

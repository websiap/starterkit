import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, search, userId } from '@/features/schoolpay/http'

/** q, sort, page, size, tahun, kategori, siswa. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayScholarshipList(userId(c), search(c)))

/** `{ studentId, typeId, categoryId, startMonth, endMonth, reducedTariff, basis?, note? }`; retariffs the lines in range. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayScholarshipCreate(userId(c), input), 201)
}

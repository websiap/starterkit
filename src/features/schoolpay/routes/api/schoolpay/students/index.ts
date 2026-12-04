import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, search, userId } from '@/features/schoolpay/http'

/** q, sort, page, size, status, tahun, kelas (an id or `none`), arsip=1, tagihan, semua=1 (every year). */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayStudentList(userId(c), search(c)))

/** `{ nis, name, gender, guardianName, guardianPhone, classId }`. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayStudentCreate(userId(c), input), 201)
}

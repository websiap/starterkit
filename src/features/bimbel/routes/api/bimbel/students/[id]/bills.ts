import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** The student's open bills, oldest first (the pay sheet). */
export const GET: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelBillsOpen(userId(c), param.id)) : badId(c)
}

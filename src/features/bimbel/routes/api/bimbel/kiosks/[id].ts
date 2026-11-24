import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** Revokes a device (`Cabut`): its screen shows a new code at its next check. */
export const DELETE: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelKioskRevoke(userId(c), param.id)) : badId(c)
}

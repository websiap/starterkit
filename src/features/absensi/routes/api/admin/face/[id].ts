import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { database } from '@/server/db'

/** DELETE /api/admin/face/:userId: forget an employee's registered face so they can register again. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : respond(c, await database(c.env).absensiResetFace(id))
}

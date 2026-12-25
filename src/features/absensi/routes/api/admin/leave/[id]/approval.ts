import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, respond } from '@/features/common/http'
import { database } from '@/server/db'

/** DELETE /api/admin/leave/:id/approval takes back an approval: the request becomes rejected and its dates are free again. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? invalidId(c) : respond(c, await database(c.env).absensiCancelLeaveApproval(c.get('user').id, id))
}

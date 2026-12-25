import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isFailure } from '@/features/common/contract'
import { idParam, invalidId, respond } from '@/features/common/http'
import { emptyPhotoTrash } from '@/features/files/server'
import { database } from '@/server/db'

/** DELETE /api/leave/:id: the employee takes back their own request while it is pending. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const result = await database(c.env).absensiWithdrawLeave(c.get('user').id, id)
  if (!isFailure(result)) await emptyPhotoTrash(c.env) // its attachment
  return respond(c, result)
}

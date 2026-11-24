import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** `Ganti rahasia QR`: central admin, for a leaked screen. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelQrSecretRotate(userId(c), param.id)) : badId(c)
}

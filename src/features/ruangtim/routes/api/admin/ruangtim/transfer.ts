import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../contract'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ userId }`: the Super User hands over their role and becomes Administrator. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  const target = positiveId(body?.userId)
  if (!target) return invalid(c, 'Pilih orang yang akan menjadi Super User.')
  return answer(c, await database(c.env).ruangtimTransferOwner(userIdOf(c), target))
}

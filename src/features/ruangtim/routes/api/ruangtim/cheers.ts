import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { cheerInput } from '../../../contract-tasks'
import { answer, invalid, userIdOf } from '../../../http'

/** `{ targetType, targetId, content }`: gives my cheer, or takes it back when I already gave it. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = cheerInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimToggleCheer(userIdOf(c), input))
}

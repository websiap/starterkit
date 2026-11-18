import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { postInput } from '../../../../contract-comm'
import { answer, invalid, userIdOf } from '../../../../http'

/** `{ roomId, title, body?, close?, recipientIds?, secret?, sourceMessageId? }`. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = postInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimCreatePost(userIdOf(c), input), 201)
}

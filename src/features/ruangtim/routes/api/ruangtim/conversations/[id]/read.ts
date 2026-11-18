import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../../contract'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

/** `{ messageId }`: I have read the chat up to this message. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)
  const messageId = positiveId((await jsonInput(c))?.messageId)
  if (!messageId) return invalid(c)
  return answer(c, await database(c.env).ruangtimReadConversation(userIdOf(c), id, messageId))
}

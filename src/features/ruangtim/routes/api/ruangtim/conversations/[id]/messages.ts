import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { positiveId } from '../../../../../contract'
import { messageInput } from '../../../../../contract-comm'
import { answer, idParam, invalid, userIdOf } from '../../../../../http'

const missing = { error: 'Percakapan tidak ditemukan.' }

/** A page of messages, oldest first; `?before=<id>` loads older ones. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const before = c.req.query('before') ? positiveId(c.req.query('before')) : null
  return answer(c, await database(c.env).ruangtimMessages(userIdOf(c), id, before))
}

/** `{ text, replyToId?, mentions? }`. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const input = messageInput(body)
  if ('error' in input) return answer(c, input)
  return answer(c, await database(c.env).ruangtimSendMessage(userIdOf(c), id, input), 201)
}

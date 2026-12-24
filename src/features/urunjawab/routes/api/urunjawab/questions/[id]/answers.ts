import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { MESSAGES, isFail, parseAnswer, positiveId } from '../../../../../contract'
import { passesTurnstile, reply, turnstileFailed } from '../../../../../http'

export const POST: Handler<Env> = async c => {
  const id = positiveId(c.req.param('id'))
  if (id === null) return c.json({ error: MESSAGES.missing }, 404)
  const body = await jsonInput(c)
  const input = parseAnswer(body)
  if (isFail(input)) return reply(c, input)
  if (!await passesTurnstile(c, body?.turnstile)) return turnstileFailed(c)
  return reply(c, await database(c.env).urunjawabAnswer(c.get('user').id, id, input), 201)
}

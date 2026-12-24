import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseQuestion, isFail } from '../../../../contract'
import { passesTurnstile, reply, turnstileFailed } from '../../../../http'

export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c)
  const input = parseQuestion(body)
  if (isFail(input)) return reply(c, input)
  if (!await passesTurnstile(c, body?.turnstile)) return turnstileFailed(c)
  return reply(c, await database(c.env).urunjawabAsk(c.get('user').id, input), 201)
}

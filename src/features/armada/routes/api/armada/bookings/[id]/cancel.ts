import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure, parseNote } from '@/features/armada/contract'
import { badId, idParam, respond } from '@/features/armada/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c), input = parseNote(await jsonInput(c))
  if (id === null) return badId(c)
  return respond(c, isFailure(input) ? input : await database(c.env).armadaCancelBooking(c.get('user').id, id, input.note))
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure, parseBooking } from '@/features/armada/contract'
import { badId, idParam, respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** Changes a booking; its booker stays the same, whatever the body says. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c), input = parseBooking(await jsonInput(c))
  if (id === null) return badId(c)
  return respond(c, isFailure(input) ? input : await database(c.env).armadaChangeBooking(c.get('user').id, id, input))
}

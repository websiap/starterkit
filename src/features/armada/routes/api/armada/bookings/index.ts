import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure, parseBooking } from '@/features/armada/contract'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** The caller's own bookings, one tab at a time (`?tab=approved`). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).armadaListOwnBookings(c.get('user').id, new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const input = parseBooking(await jsonInput(c))
  return respond(c, isFailure(input) ? input : await database(c.env).armadaCreateBooking(c.get('user').id, input), 201)
}

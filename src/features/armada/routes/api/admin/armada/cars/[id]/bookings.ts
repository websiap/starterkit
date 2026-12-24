import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { badId, idParam } from '@/features/armada/http'
import { database } from '@/server/db'

/** The car's bookings that have not ended. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id === null ? badId(c) : c.json({ items: await database(c.env).armadaOpenBookings(c.get('user').id, id) })
}

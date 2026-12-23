import type { Handler } from 'hono'
import { houseCookie, houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const session = await houseSession(c)
  if (session) await database(c.env).bukuwargaHouseLogout(session)
  houseCookie(c, '', 0)
  return c.json({ closed: true })
}

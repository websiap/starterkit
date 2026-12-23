import type { Handler } from 'hono'
import { clientKey, jsonInput } from '@/features/auth/http'
import { isError } from '@/features/bukuwarga/contract'
import { reply } from '@/features/bukuwarga/http'
import { newHouseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const access = 'public'

/** `{ code }`: opens the house's page for 24 hours (SPEC 9.2). */
export const POST: Handler<Env> = async (c) => {
  const code = (await jsonInput(c))?.code
  if (typeof code !== 'string' || code.length > 20) return c.json({ error: 'Kode tidak cocok.' }, 400)
  const session = await newHouseSession(c)
  const result = await database(c.env).bukuwargaHouseLogin(c.req.param('token')!, code, clientKey(c), session.hash)
  if (!isError(result)) session.save()
  return reply(c, result)
}

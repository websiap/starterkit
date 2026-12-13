import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseConnectionInput } from '@/features/flowkit/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const appKey = c.req.query('appKey') || undefined
  const connections = await database(c.env).flowkitListConnections(user.id, appKey)
  return c.json({ connections })
}

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const input = parseConnectionInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Data koneksi tidak valid.' }, 400)
  const connection = await database(c.env).flowkitCreateConnection(user.id, input)
  return c.json({ connection }, 201)
}

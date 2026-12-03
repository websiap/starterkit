import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseServerName } from '@/features/servers/contract'
import { badName, enrollToken } from '@/features/servers/relay-client'

/** Adds a server and answers its one-time install command (shown once; only the token's hash is stored). */
export const POST: Handler<Env> = async c => {
  const name = parseServerName(await jsonInput(c))
  if (!name) return badName(c)
  const token = await enrollToken(c)
  const server = await database(c.env).serversCreate(name, token.hash, token.expiresAt)
  return c.json(token.ticket(server), 201)
}

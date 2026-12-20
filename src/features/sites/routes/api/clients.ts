import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseClientInput, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, clientNotFound } from '@/features/sites/http'

/** Every client, with how many sites each has (the Klien page and the site page's picker). */
export const GET: Handler<Env> = async c => c.json(await database(c.env).sitesClients(actorOf(c)))

/** Tambah klien: a name, an email (may be empty), and notes. */
export const POST: Handler<Env> = async c => {
  const input = parseClientInput(await jsonInput(c))
  if (!input) return c.json({ error: SITE_MESSAGES.badClient }, 400)
  const client = await database(c.env).sitesClientCreate(actorOf(c), input)
  return client ? c.json(client, 201) : clientNotFound(c)
}

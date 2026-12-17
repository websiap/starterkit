import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseSiteName } from '@/features/sites/contract'
import { actorOf, enrollToken, notFound } from '@/features/sites/http'

export const GET: Handler<Env> = async c => c.json(await database(c.env).sitesList(actorOf(c)))

/** Tambah situs: answers the connection code, shown once; only the token's hash is stored. */
export const POST: Handler<Env> = async c => {
  const name = parseSiteName((await jsonInput(c))?.name)
  if (!name) return c.json({ error: 'Isi nama situs (maks. 100 karakter).' }, 400)
  const token = await enrollToken(c)
  const site = await database(c.env).sitesCreate(actorOf(c), name, token.hash, token.expiresAt)
  return site ? c.json(token.ticket(site), 201) : notFound(c)
}

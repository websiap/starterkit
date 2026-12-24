import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'
import { newToken, tokenHash } from '@/features/silsilah/share-token'

/** The links made so far (admin). The tokens themselves are not kept, so they cannot be shown again. */
export const GET: Handler<Env> = async (c) => {
  const shares = await database(c.env).silsilahShares(actorOf(c))
  return respond(c, Array.isArray(shares) ? { shares } : shares)
}

/** `{ label?, days, showLiving? }` makes a link that expires (admin). The answer holds the link's path once. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data tautan tidak valid.' }, 400)
  const token = newToken()
  const result = await database(c.env).silsilahShareCreate(actorOf(c), input.label, input.days, (await tokenHash(token))!, input.showLiving)
  return respond(c, 'error' in result ? result : { share: result, path: `/s/${token}` }, 201)
}

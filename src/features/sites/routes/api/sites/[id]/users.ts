import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseNewUser, parseUsersQuery, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** Pengguna: a page of the site's WordPress users, from the site (`?search=&role=&page=&per_page=`), with the roles it has. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const query = parseUsersQuery(name => c.req.query(name) ?? null)
  if (id === null) return notFound(c)
  if (!query) return c.json({ error: SITE_MESSAGES.badUsersQuery }, 400)
  const result = await database(c.env).sitesWpUsers(actorOf(c), id, query)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

/** Tambah pengguna: `{ login, email, role }`. WordPress emails the new user a link to choose a password; `mailed` says whether it went out. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const input = parseNewUser(await jsonInput(c))
  if (id === null) return notFound(c)
  if (!input) return c.json({ error: SITE_MESSAGES.badNewUser }, 400)
  const result = await database(c.env).sitesWpUserAdd(actorOf(c), id, input)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result, 201)
}

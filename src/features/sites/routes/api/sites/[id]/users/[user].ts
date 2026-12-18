import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRoleInput, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, routeId } from '@/features/sites/http'

/** Ubah peran: `{ role }` is the user's one role from now on. The site refuses to demote its last administrator. */
export const PUT: Handler<Env> = async c => {
  const id = routeId(c), user = routeId(c, 'user')
  const role = parseRoleInput(await jsonInput(c))
  if (id === null || user === null) return notFound(c)
  if (!role) return c.json({ error: SITE_MESSAGES.badUserChange }, 400)
  const result = await database(c.env).sitesWpUserRole(actorOf(c), id, user, role)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

/** Hapus pengguna: `?reassign=<user>` is who takes their posts. The site refuses to delete its last administrator. */
export const DELETE: Handler<Env> = async c => {
  const id = routeId(c), user = routeId(c, 'user')
  const reassign = /^[1-9]\d{0,15}$/.test(c.req.query('reassign') ?? '') ? Number(c.req.query('reassign')) : null
  if (id === null || user === null) return notFound(c)
  if (reassign === null || !Number.isSafeInteger(reassign)) return c.json({ error: SITE_MESSAGES.badReassign }, 400)
  const result = await database(c.env).sitesWpUserDelete(actorOf(c), id, user, reassign)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

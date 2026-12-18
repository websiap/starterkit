import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseManageItem, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/**
 * Plugin & tema: `{ op, kind, file }` (activate, deactivate, or delete a plugin or theme the last sync shows) or
 * `{ op: 'install', kind, slug, activate, name }` (install what wordpress.org hosts under `slug`) queues one job.
 * 202 with the site, busy now; 409 when the site's last snapshot says it cannot be done.
 */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const item = parseManageItem(await jsonInput(c))
  if (id === null) return notFound(c)
  if (!item) return c.json({ error: SITE_MESSAGES.badManage }, 400)
  const result = await database(c.env).sitesManage(actorOf(c), id, item)
  if (!result) return notFound(c)
  return 'id' in result ? c.json(result, 202) : c.json(result, 409)
}

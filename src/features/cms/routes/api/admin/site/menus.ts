import { changesPages } from '@/features/cms/pages/cache'
import { database } from '@/server/db'

// { header, footer }: both menus at once, as the Menu screen saves them.
export const PUT = changesPages(async (c) => {
  const result = await database(c.env).cmsSaveMenus(await c.req.json().catch(() => null))
  return 'error' in result ? c.json({ error: result.error }, 400) : c.json(result.menus)
})

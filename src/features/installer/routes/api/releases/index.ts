import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { Catalog } from '../../../contract'
import { catalog, CATALOG_CACHE_CONTROL } from '../../../releases'

// GET /api/releases: the apps members can install (published by an admin). Public: the landing page lists them too.
export const access = 'public'

export const GET: Handler<Env> = async c => {
  const { apps, tags, notes } = await database(c.env).installerCatalogState(true)
  const body = await catalog(c.env.RELEASES, apps, tags, work => c.executionCtx.waitUntil(work), notes) satisfies Catalog
  c.header('Cache-Control', CATALOG_CACHE_CONTROL)
  return c.json(body)
}

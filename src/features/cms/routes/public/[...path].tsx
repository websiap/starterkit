import type { FallbackRoute } from '@/server/types'
import { database } from '@/server/db'
import { PageDetail } from '@/features/cms/pages/public/PageDetail'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'

/**
 * Data pages before the 404 page: route bindings first (published templates and entries only), then the legacy
 * published pages (`/about/team`) until Phase 3 replaces them.
 */
export const GET: FallbackRoute['GET'] = async (c) => {
  const db = database(c.env)
  const bound = await db.cmsResolvePath(c.req.path)
  if (bound) return c.render(<TemplatePage input={bound} />)
  const page = await db.cmsFindPublishedPage(c.req.path)
  return page ? c.render(<PageDetail page={page} />) : null
}

import type { FallbackRoute } from '@/server/types'
import { database } from '@/server/db'
import { PageDetail } from '@/features/cms/pages/public/PageDetail'

/** A published page at its path (`/about/team`), before the 404 page. */
export const GET: FallbackRoute['GET'] = async (c) => {
  const page = await database(c.env).cmsFindPublishedPage(c.req.path)
  return page ? c.render(<PageDetail page={page} />) : null
}

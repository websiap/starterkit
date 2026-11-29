import type { FallbackRoute } from '@/server/types'
import { database } from '@/server/db'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'

/** Data pages before the 404 page: route bindings, with published templates and entries only (SPEC §5). */
export const GET: FallbackRoute['GET'] = async (c) => {
  const bound = await database(c.env).cmsResolvePath(c.req.path)
  return bound ? c.render(<TemplatePage input={bound} />) : null
}

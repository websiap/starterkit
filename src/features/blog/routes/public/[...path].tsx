import type { FallbackRoute } from '@/server/types'
import { database } from '@/server/db'
import { SLUG, summaryOf } from '@/features/blog/contract'
import { publicCache } from '@/features/blog/public/http'
import { StaticPage } from '@/features/blog/public/views'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `/<slug>`: a visible static page (SPEC §1), asked before the 404 page. Any other path is not this plugin's. */
export const GET: FallbackRoute['GET'] = async (c) => {
  const slug = c.req.path.slice(1)
  if (!SLUG.test(slug)) return null
  const page = await database(c.env).blogPublicPage(slug)
  if (!page) return null
  setPageHead(c, { title: page.title, description: summaryOf('', page.body), canonical: absoluteUrl(c, `/${page.slug}`) })
  publicCache(c)
  return c.render(<StaticPage page={page} />)
}

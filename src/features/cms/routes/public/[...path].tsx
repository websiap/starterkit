import type { Context } from 'hono'
import type { Env, FallbackRoute } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import { PAGE_CACHE, cachedPage, pageGeneration, storePage } from '@/features/cms/pages/cache'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'

const anonymous = (c: Context<Env>, html: string, maxAge: number) =>
  c.html(html, 200, { 'Cache-Control': `public, max-age=${maxAge}`, Vary: 'Cookie' })

/** Data pages before the 404 page: route bindings, with published templates and entries only (SPEC §5). */
export const GET: FallbackRoute['GET'] = async (c) => {
  const render = async () => {
    const bound = await database(c.env).cmsResolvePath(c.req.path)
    return bound ? c.render(<TemplatePage input={bound} />) : null
  }
  // A signed-in visitor (the owner checking a change) always gets the page as it is now (SPEC §7.1).
  if (sessionToken(c) !== null) return render()

  const key = new URL(c.req.url).origin + c.req.path
  // The frame shows the site's name and logo: a settings change makes the kept page unusable.
  const settings = JSON.stringify(c.get('publicSettings'))
  const kept = cachedPage(key, settings)
  if (kept) return anonymous(c, kept.html, kept.maxAge)
  const generation = pageGeneration()
  const page = await render()
  if (!page) return null
  const html = await page.text()
  storePage(key, html, settings, generation)
  return anonymous(c, html, PAGE_CACHE.seconds)
}

import type { Context } from 'hono'
import type { Env, FallbackRoute } from '@/server/types'
import { sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import { PAGE_CACHE, cachedPage, pageGeneration, storePage } from '@/features/cms/pages/cache'
import { setPageHead, setSiteFrame } from '@/features/cms/site/frame'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'
import type { RenderInput } from '@/features/cms/templates/server'

const anonymous = (c: Context<Env>, html: string, maxAge: number) =>
  c.html(html, 200, { 'Cache-Control': `public, max-age=${maxAge}`, Vary: 'Cookie' })

/** Data pages before the 404 page: route bindings, with published templates and entries only (SPEC §5). */
export const GET: FallbackRoute['GET'] = async (c) => {
  // `?halaman=N` picks a page of a list. Nothing else of the query is read, so nothing else makes another cached copy.
  const halaman = c.req.query('halaman')
  if (halaman !== undefined && !/^[1-9]\d{0,3}$/.test(halaman)) return null
  const number = Number(halaman ?? 1)
  const signedIn = sessionToken(c) !== null
  const render = async () => {
    // The RPC stub type flattens this one to `never`: cast to what the server declares.
    const bound = await database(c.env).cmsResolvePath(c.req.path, number) as RenderInput | { redirect: string } | null
    if (!bound) return null
    if ('redirect' in bound) {
      // A short life in the browser: another entry may take the old address.
      c.header('Cache-Control', signedIn ? 'no-store' : `public, max-age=${PAGE_CACHE.seconds}`)
      c.header('Vary', 'Cookie')
      return c.redirect(bound.redirect + (number > 1 ? `?halaman=${number}` : ''), 301)
    }
    setSiteFrame(c, bound.site)
    setPageHead(c, bound.head)
    c.set('pageTitle', bound.title ?? undefined)
    return c.render(<TemplatePage input={bound} />)
  }
  // A signed-in visitor (the owner checking a change) always gets the page as it is now (SPEC §7.1).
  if (signedIn) return render()

  const key = new URL(c.req.url).origin + c.req.path + (number > 1 ? `?halaman=${number}` : '')
  // The frame shows the site's name and logo: a settings change makes the kept page unusable.
  const settings = JSON.stringify(c.get('publicSettings'))
  const kept = cachedPage(key, settings)
  if (kept) return anonymous(c, kept.html, kept.maxAge)
  const generation = pageGeneration()
  const page = await render()
  if (!page || page.status !== 200) return page
  const html = await page.text()
  storePage(key, html, settings, generation)
  return anonymous(c, html, PAGE_CACHE.seconds)
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { START_URL } from '@/app.config'
import { THEME_COLORS, brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import { LANG } from '@/locale'

/** The web app manifest, once an icon exists: without one the site is not installable (404). */
export const GET: Handler<Env> = (c) => {
  const settings = c.get('publicSettings')
  const { icon, shortName } = brandOf(settings)
  if (!icon) return c.notFound()
  const manifest = {
    id: START_URL,
    name: siteTitle(settings),
    short_name: shortName,
    lang: LANG,
    start_url: START_URL,
    scope: '/',
    display: 'standalone',
    theme_color: THEME_COLORS.light,
    background_color: THEME_COLORS.light,
    icons: [
      { src: icon.icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon.icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icon.maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
  return c.body(JSON.stringify(manifest), 200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=300' })
}

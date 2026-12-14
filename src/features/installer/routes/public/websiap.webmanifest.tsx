import type { Handler } from 'hono'
import { START_URL } from '@/app.config'
import { brandOf } from '@/features/brand/brand'
import { siteTitle } from '@/features/site/title'
import type { Env } from '@/server/types'

// An installed shortcut may keep this URL after an admin uploads a replacement icon.
export const GET: Handler<Env> = c => {
  const settings = c.get('publicSettings')
  const { icon, shortName } = brandOf(settings)
  if (icon) return c.redirect('/manifest.webmanifest')
  return c.body(JSON.stringify({
    id: START_URL, start_url: START_URL, scope: '/', display: 'standalone', lang: 'id',
    name: siteTitle(settings), short_name: shortName, theme_color: '#244578', background_color: '#f7f9fd',
    icons: [192, 512].map(size => ({ src: `/brand/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })),
  }), 200, { 'Content-Type': 'application/manifest+json; charset=utf-8' })
}

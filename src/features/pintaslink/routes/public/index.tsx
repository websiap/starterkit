import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** The bare domain: where the owner points it, or the login page. */
export const GET: Handler<Env> = c => {
  c.header('Cache-Control', 'no-store')
  const target = c.get('publicSettings')?.['pintaslink.rootRedirect']
  if (typeof target === 'string' && target) {
    const url = new URL(target)
    // Pointing the front page at itself would loop.
    if (url.host !== new URL(c.req.url).host || url.pathname !== '/') return c.redirect(url.href, 302)
  }
  return c.redirect('/login', 302)
}

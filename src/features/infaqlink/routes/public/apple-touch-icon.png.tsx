import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Browsers ask for this path on pages that name no icon (the admin's). Not a file in public/: which icon depends on the site's age. */
export const GET: Handler<Env> = async c => {
  const brand = await database(c.env).infaqlinkBrand()
  c.header('Cache-Control', 'public, max-age=86400')
  return c.redirect(brand.touchIconUrl, 302)
}

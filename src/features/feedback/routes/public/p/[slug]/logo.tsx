import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isSlug } from '@/features/feedback/contract'

/**
 * A product's logo. Pages link it with its version (`?v=`), which changes with the bytes, so it may be cached for a
 * year. `nosniff`: the type comes from the stored row, checked on upload. An archived product's logo answers 404.
 */
export const GET: Handler<Env> = async (c) => {
  const slug = c.req.param('slug')
  const logo = isSlug(slug) ? await database(c.env).feedbackPublicLogo(slug) : null
  if (!logo) return c.notFound()
  return new Response(logo.bytes, {
    headers: { 'Content-Type': logo.contentType, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  })
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isLogoName } from '../../../contract'
import { logoKey } from '../../../logo'

// The company logo's PNGs (/logo/<name>.png?v=<version>), public: the browser fetches app icons without a session.
// The version in the URL changes with every upload, so a long cache is safe.
export const GET: Handler<Env> = async c => {
  const name = c.req.param('file')?.replace(/\.png$/, '') ?? ''
  const object = isLogoName(name) ? await c.env.FILES.get(logoKey(name)) : null
  if (!object) return c.text('Logo tidak ditemukan.', 404)
  return new Response(object.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } })
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { DEFAULT_LOGO_URL } from '@/features/infaqlink/brand'
export const GET: Handler<Env> = async c => {
  const logo = await database(c.env).infaqlinkBrandLogo()
  if (!logo) return c.redirect(DEFAULT_LOGO_URL, 302)
  return new Response(logo.bytes as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': logo.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } })
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'

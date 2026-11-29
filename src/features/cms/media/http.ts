// Serving media bytes from R2, for the admin route and the public route.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { MediaObject } from './server'

/** The object's bytes, or null when R2 no longer has them (see docs/cms/RECOVERY.md). */
export async function mediaResponse(c: Context<Env>, object: MediaObject, cacheControl: string): Promise<Response | null> {
  const stored = await c.env.MEDIA.get(object.key)
  if (!stored) return null
  return new Response(stored.body, {
    headers: {
      'Content-Type': object.contentType,
      'Content-Length': String(stored.size),
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      ETag: stored.httpEtag,
    },
  })
}

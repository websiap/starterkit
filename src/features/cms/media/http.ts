// Serving media bytes from R2, for the admin route and the public route.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { MediaObject } from './server'

/** Whether an `If-None-Match` header names `etag` (weak comparison, RFC 9110 §13.1.2). */
const noneMatch = (header: string | undefined, etag: string) =>
  !!header && header.split(',').map(tag => tag.trim().replace(/^W\//, '')).some(tag => tag === etag || tag === '*')

/**
 * The object's bytes, or 304 when the request already holds them, or null when R2 no longer has them (see
 * docs/cms/RECOVERY.md). The caller has checked that this request may see the object.
 */
export async function mediaResponse(c: Context<Env>, object: MediaObject, cacheControl: string): Promise<Response | null> {
  const stored = await c.env.MEDIA.get(object.key)
  if (!stored) return null
  if (noneMatch(c.req.header('If-None-Match'), stored.httpEtag)) {
    await stored.body.cancel()
    return new Response(null, { status: 304, headers: { 'Cache-Control': cacheControl, ETag: stored.httpEtag } })
  }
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

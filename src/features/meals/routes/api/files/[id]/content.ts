import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idOf, route } from '@/features/meals/http'
import { database } from '@/server/db'

/** Streams the uploaded file from R2. Uploads are user content, so the response is locked down (no sniffing, no scripts). */
export const GET: Handler<Env> = route(async (c) => {
  const file = await database(c.env).mealsGetFile(c.get('user').id, idOf(c))
  const object = await c.env.FILES.get(file.storageKey)
  if (!object) return c.json({ error: 'Berkas tidak ditemukan.' }, 404)
  return new Response(object.body, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(object.size),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  })
})

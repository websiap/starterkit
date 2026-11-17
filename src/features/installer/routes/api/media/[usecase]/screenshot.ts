import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { USECASE } from '../../../../contract'

// GET /api/media/:usecase/screenshot: the app's screenshot, uploaded by an admin, from the RELEASES bucket. Public
// (the landing page shows it). The URL carries the file name (`?v=`), so a new upload is a new URL.
export const access = 'public'

export const GET: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  const key = USECASE.test(usecase) ? (await database(c.env).installerGetApp(usecase))?.screenshot_key : null
  const object = key ? await c.env.RELEASES.get(key) : null
  if (!object) return c.json({ error: 'Gambar tidak ditemukan.' }, 404)
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

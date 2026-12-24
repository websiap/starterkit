import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { USECASE } from '../../../../../contract'
import { storeImage } from '../../../../../releases'

// POST /api/admin/releases/:usecase/screenshot (multipart): `file`, the app's screenshot for the catalog and the
// landing page, kept in the RELEASES bucket under _media/; or `remove=1` to take it away. (An upload route takes only
// multipart writes, so removing is a POST too.)
export const upload = { maxSize: 3 * 1024 * 1024 }

export const POST: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  if (!USECASE.test(usecase)) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const body = await c.req.parseBody()
  let key: string | null = null
  if (body['remove'] !== '1') {
    const stored = await storeImage(c.env.RELEASES, usecase, body['file'])
    if ('error' in stored) return c.json({ error: stored.error }, 400)
    key = stored.key
  }
  const old = await database(c.env).installerSetScreenshot(usecase, key)
  if (old) await c.env.RELEASES.delete(old)
  return c.json({ saved: true }, key ? 201 : 200)
}

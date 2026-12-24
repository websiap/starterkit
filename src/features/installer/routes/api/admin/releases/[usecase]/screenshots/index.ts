import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseScreenshotInput, USECASE } from '../../../../../../contract'
import { storeImage } from '../../../../../../releases'

// POST /api/admin/releases/:usecase/screenshots (multipart `file`, `caption`, `kind`): adds a picture to the app's page.
export const upload = { maxSize: 3 * 1024 * 1024 }

export const POST: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  if (!USECASE.test(usecase) || usecase.length > 63) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const { file, caption, kind } = await c.req.parseBody()
  const input = parseScreenshotInput({ caption, kind })
  if ('error' in input) return c.json({ error: input.error }, 400)
  const stored = await storeImage(c.env.RELEASES, usecase, file)
  if ('error' in stored) return c.json({ error: stored.error }, 400)
  const added = await database(c.env).installerAddScreenshot(usecase, stored.key, input.data)
  if ('error' in added) {
    await c.env.RELEASES.delete(stored.key)
    return c.json({ error: added.error }, 400)
  }
  return c.json(added, 201)
}

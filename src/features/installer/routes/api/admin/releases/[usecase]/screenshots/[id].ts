import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseScreenshotInput } from '../../../../../../contract'

// PUT /api/admin/releases/:usecase/screenshots/:id: a picture's caption, kind, and place in the order.
export const PUT: Handler<Env> = async c => {
  const input = parseScreenshotInput(await jsonInput(c))
  if ('error' in input) return c.json({ error: input.error }, 400)
  const screenshot = await database(c.env).installerUpdateScreenshot(c.req.param('usecase') ?? '', Number(c.req.param('id')), input.data)
  return screenshot ? c.json({ screenshot }) : c.json({ error: 'Gambar tidak ditemukan.' }, 404)
}

// DELETE /api/admin/releases/:usecase/screenshots/:id: removes the picture and its file.
export const DELETE: Handler<Env> = async c => {
  const key = await database(c.env).installerDeleteScreenshot(c.req.param('usecase') ?? '', Number(c.req.param('id')))
  if (!key) return c.json({ error: 'Gambar tidak ditemukan.' }, 404)
  await c.env.RELEASES.delete(key)
  return c.json({ deleted: true })
}

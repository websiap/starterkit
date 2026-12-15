import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseTagUpdateInput, TAG_SLUG } from '../../../../contract'

// PUT /api/admin/tags/:slug: update a tag's display name, icon, sort order, or pinned filter status.
export const PUT: Handler<Env> = async c => {
  const slug = c.req.param('slug') ?? ''
  if (!TAG_SLUG.test(slug)) return c.json({ error: 'Tag tidak ditemukan.' }, 404)
  const parsed = parseTagUpdateInput(await jsonInput(c))
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const tag = await database(c.env).installerUpdateTag(slug, parsed.data)
  if (!tag) return c.json({ error: 'Tag tidak ditemukan.' }, 404)
  return c.json({ tag })
}

// DELETE /api/admin/tags/:slug: delete a tag and detach it from any apps.
export const DELETE: Handler<Env> = async c => {
  const slug = c.req.param('slug') ?? ''
  if (!TAG_SLUG.test(slug)) return c.json({ error: 'Tag tidak ditemukan.' }, 404)
  const deleted = await database(c.env).installerDeleteTag(slug)
  if (!deleted) return c.json({ error: 'Tag tidak ditemukan.' }, 404)
  return c.json({ deleted: true })
}

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { TYPE_ID } from '@/features/cms/content-types/contract'
import { parseEntryInput } from '@/features/cms/entries/contract'
import { writeResponse } from '@/features/cms/entries/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

const typeNotFound = { error: 'Jenis konten tidak ditemukan.' }

export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const page = TYPE_ID.test(id) ? await database(c.env).cmsListEntries(id, new URL(c.req.url).search) : null
  return page ? c.json(page) : c.json(typeNotFound, 404)
}

// Creates an entry with its first draft: { slug, parent, data }, and publishes it at once with { publish: true }.
export const POST = changesPages(async (c) => {
  const id = c.req.param('id') ?? ''
  if (!TYPE_ID.test(id)) return c.json(typeNotFound, 404)
  const body = await c.req.json().catch(() => null) as { publish?: unknown } | null
  const input = parseEntryInput(body)
  if (!input) return c.json({ error: 'Kirim slug, parent, dan data entri.' }, 400)
  const db = database(c.env)
  const result = body?.publish === true ? await db.cmsCreateAndPublishEntry(id, input, c.get('user').id) : await db.cmsCreateEntry(id, input, c.get('user').id)
  return result ? writeResponse(c, result, 201) : c.json(typeNotFound, 404)
})

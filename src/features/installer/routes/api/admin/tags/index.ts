import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseTagInput } from '../../../../contract'

// GET /api/admin/tags: every tag ordered by sort and name, with app usage count.
export const GET: Handler<Env> = async c => {
  return c.json({ tags: await database(c.env).installerListTags() })
}

// POST /api/admin/tags: create a new tag (`slug` defaults to a slugified `name`).
export const POST: Handler<Env> = async c => {
  const parsed = parseTagInput(await jsonInput(c))
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).installerCreateTag(parsed.data)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result, 201)
}

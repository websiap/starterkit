import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { templateResponse } from '@/features/cms/templates/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsListTemplates())

// The body is the template document. Creates the template with its first draft.
export const POST = changesPages(async (c) => {
  const body: unknown = await c.req.json().catch(() => undefined)
  if (body === undefined) return c.json({ error: 'Berkas bukan JSON yang valid.' }, 400)
  return templateResponse(c, await database(c.env).cmsCreateTemplate(body, c.get('user').id), 201)
})

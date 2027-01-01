import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { fileRouteConflict } from '@/features/cms/templates/routes'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsListBindings())

// { pattern, template }: puts a published template on a public path pattern.
export const POST = changesPages(async (c) => {
  const body = await c.req.json().catch(() => null) as { pattern?: unknown; template?: unknown } | null
  if (!body || typeof body.pattern !== 'string' || typeof body.template !== 'string') return c.json({ error: 'Kirim pattern dan template.' }, 400)
  const shadowed = fileRouteConflict(body.pattern)
  if (shadowed) return c.json({ error: `Path ini sudah dilayani route ${shadowed}, jadi binding tidak akan pernah menjawab.` }, 409)
  const result = await database(c.env).cmsCreateBinding(body.pattern, body.template, c.get('user').id)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result.binding, 201)
})

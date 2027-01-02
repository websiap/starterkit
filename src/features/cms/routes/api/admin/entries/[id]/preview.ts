import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PublicSettings } from '@/features/settings/contract'
import { entryNotFound, idParam } from '@/features/cms/entries/http'
import { setSiteFrame } from '@/features/cms/site/frame'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'
import type { RenderInput } from '@/features/cms/templates/server'
import { database } from '@/server/db'

// The entry's draft as the page visitors would get. Admins only (/api/admin), never cached, never indexed.
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const db = database(c.env)
  const input = id ? await db.cmsPreviewEntry(id) as RenderInput | { error: string } | null : null
  if (!input) return entryNotFound(c)
  if ('error' in input) return c.json({ error: input.error }, 404)
  // The page middleware skips /api: the public frame needs the site settings.
  c.set('publicSettings', await db.publicSettings() as PublicSettings)
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
  c.set('pageTitle', input.title ?? undefined)
  setSiteFrame(c, input.site)
  return c.render(TemplatePage({ input }))
}

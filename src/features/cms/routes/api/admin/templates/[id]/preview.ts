import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PublicSettings } from '@/features/settings/contract'
import { idParam } from '@/features/cms/entries/http'
import { templateId, templateNotFound } from '@/features/cms/templates/http'
import { setSiteFrame } from '@/features/cms/site/frame'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'
import type { RenderInput } from '@/features/cms/templates/server'
import { database } from '@/server/db'

// GET ?entry=ID&revision=N: the template's draft (or revision N) with draft entry values, as a page. Admins only
// (/api/admin), never cached, never indexed.
export const GET: Handler<Env> = async (c) => {
  const id = templateId(c)
  if (!id) return templateNotFound(c)
  const db = database(c.env)
  const input = await db.cmsPreviewTemplate(id, { entry: idParam(c.req.query('entry')) ?? undefined, revision: idParam(c.req.query('revision')) ?? undefined }) as RenderInput | { error: string } | null
  if (!input) return templateNotFound(c)
  if ('error' in input) return c.json({ error: input.error }, 404)
  // The page middleware skips /api: the public frame needs the site settings.
  c.set('publicSettings', await db.publicSettings() as PublicSettings)
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
  c.set('pageTitle', input.title ?? undefined)
  setSiteFrame(c, input.site)
  return c.render(TemplatePage({ input }))
}

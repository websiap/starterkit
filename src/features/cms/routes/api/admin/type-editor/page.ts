import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PublicSettings } from '@/features/settings/contract'
import { BAD_SAVE, formRefusal } from '@/features/cms/content-types/http'
import type { samplePage } from '@/features/cms/content-types/form-server'
import { setSiteFrame } from '@/features/cms/site/frame'
import { stillPage } from '@/features/cms/site/still-page'
import { database } from '@/server/db'

// { definition, view, values }: the standard page of the type as the form has it, with what was typed in its preview.
// It writes nothing. Shown in a sandboxed frame.
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null) as { definition?: unknown; view?: unknown; values?: unknown } | null
  if (!body || (body.view !== 'list' && body.view !== 'detail')) return c.json(BAD_SAVE, 400)
  const values = body.values && typeof body.values === 'object' && !Array.isArray(body.values) ? body.values as Record<string, unknown> : {}
  const input = await database(c.env).cmsDrawType({ definition: body.definition, view: body.view, values }) as unknown as ReturnType<typeof samplePage>
  if ('errors' in input) return formRefusal(c, input)
  c.set('publicSettings', input.settings as PublicSettings)
  c.set('pageTitle', input.title ?? undefined)
  setSiteFrame(c, input.site)
  return stillPage(c, input)
}

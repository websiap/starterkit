import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PublicSettings } from '@/features/settings/contract'
import { setSiteFrame } from '@/features/cms/site/frame'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'
import type { RenderInput } from '@/features/cms/templates/server'
import { database } from '@/server/db'

// { menus?, home? }: the home page as it would look with these, which are not saved. It writes nothing. The screen
// shows the answer in a sandboxed frame, where `<base target="_blank">` keeps its links from going anywhere.
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null) as { menus?: unknown; home?: unknown } | null
  const db = database(c.env)
  const input = await db.cmsSitePreview({ menus: body?.menus, home: body?.home }) as RenderInput | { error: string }
  if ('error' in input) return c.json({ error: input.error }, 400)
  // The page middleware skips /api: the public frame needs the site settings.
  c.set('publicSettings', await db.publicSettings() as PublicSettings)
  c.set('pageTitle', input.title ?? undefined)
  setSiteFrame(c, input.site)
  const html = await (await c.render(TemplatePage({ input }))).text()
  // The frame runs no scripts (the dev server's client, say): leave them out rather than have the browser refuse them.
  const still = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace('<head>', '<head><base target="_blank">')
  return c.html(still, 200, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
}

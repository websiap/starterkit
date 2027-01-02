// A page drawn for a preview frame (Worker side): the same rendering as the site, which runs no script and whose links
// go nowhere inside the frame.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { TemplatePage } from '@/features/cms/templates/TemplatePage'
import type { RenderInput } from '@/features/cms/templates/server'

export async function stillPage(c: Context<Env>, input: RenderInput) {
  const html = await (await c.render(TemplatePage({ input }))).text()
  // The frame runs no scripts (the dev server's client, say): leave them out rather than have the browser refuse them.
  const still = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace('<head>', '<head><base target="_blank">')
  return c.html(still, 200, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
}

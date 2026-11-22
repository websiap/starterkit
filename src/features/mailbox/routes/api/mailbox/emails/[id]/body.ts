import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bodyHeaders, inlineCidImages, openLinksInNewTab } from '@/features/mailbox/body'
import { isId } from '@/features/mailbox/contract'
import { caller, missingEmail } from '@/features/mailbox/http'

/** The stored HTML under the CSP in SPEC "Reading mail safely"; `?images=1` lets remote images load. */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const files = isId(id) ? await database(c.env).mailboxBodyFiles(caller(c), id) : null
  if (!files?.html_key) return missingEmail(c)
  const object = await c.env.MAIL.get(files.html_key)
  if (!object) return missingEmail(c)
  const html = await inlineCidImages(openLinksInNewTab(await object.text()), files.inline, c.env.MAIL)
  return new Response(html, { headers: bodyHeaders(c.req.query('images') === '1') })
}

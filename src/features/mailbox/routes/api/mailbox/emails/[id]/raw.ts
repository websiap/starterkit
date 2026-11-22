import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isId } from '@/features/mailbox/contract'
import { attachmentHeader, caller, missingEmail } from '@/features/mailbox/http'

/** The message as received, as a download (never shown inline). */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const file = isId(id) ? await database(c.env).mailboxRawFile(caller(c), id) : null
  const object = file && await c.env.MAIL.get(file.raw_key)
  if (!object) return missingEmail(c)
  return new Response(object.body, {
    headers: { 'Content-Type': 'message/rfc822', 'Content-Disposition': attachmentHeader(`${id}.eml`), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
  })
}

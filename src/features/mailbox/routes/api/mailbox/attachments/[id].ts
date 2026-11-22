import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isId } from '@/features/mailbox/contract'
import { attachmentHeader, caller, missingEmail } from '@/features/mailbox/http'

/** An attachment as a download. The type is the sender's claim: `attachment` and `nosniff` keep it from being shown inline. */
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id')
  const file = isId(id) ? await database(c.env).mailboxAttachmentFile(caller(c), id) : null
  const object = file && await c.env.MAIL.get(file.r2_key)
  if (!file || !object) return c.json({ error: 'Lampiran tidak ditemukan.' }, 404)
  return new Response(object.body, {
    headers: {
      'Content-Type': file.content_type || 'application/octet-stream',
      'Content-Disposition': attachmentHeader(file.filename),
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  })
}

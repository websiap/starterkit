import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { SharedDocument } from '@/features/sales/public/SharedDocument'

/** The shared estimate for a token: signed out, no cache, no search engines. Unknown, revoked, and stopped tokens answer 404. */
export const GET: Handler<Env> = async (c) => {
  const document = await database(c.env).salesPublicDocument('estimate', c.req.param('token') ?? '')
  if (!document) return c.notFound()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  return c.render(<SharedDocument document={document} />)
}

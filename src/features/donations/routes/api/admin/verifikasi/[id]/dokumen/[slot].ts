import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { privateFileHeaders } from '@/features/donations/files'

// One verification document, shown inline to an administrator. Each opening is logged by the Durable Object.
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const document = await database(c.env).donationsOpenVerificationDocument(c.get('user').id, id, c.req.param('slot') ?? '')
  if ('error' in document) return c.json({ error: document.error }, document.status)
  const object = await c.env.PRIVATE_FILES.get(document.key)
  if (!object) return c.json({ error: 'Berkas tidak ditemukan di penyimpanan.' }, 404)
  return new Response(object.body, { headers: privateFileHeaders(document.type, object.size) })
}

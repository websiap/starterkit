import { getCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { privateFileHeaders } from '@/features/donations/files'
import { INVOICE_COOKIE } from '@/features/donations/invoice'

// One transfer proof's bytes, shown inline to whoever may open the invoice (the exchanged cookie, the donor's own
// session, or an assigned member of staff). Private headers, like every private surface.
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const proofId = Number(c.req.param('proofId'))
  if (!Number.isSafeInteger(proofId) || proofId <= 0) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const auth = await database(c.env).authStatus(sessionToken(c))
  const document = await database(c.env).donationsOpenDonationProof(
    c.req.param('invoice')!, proofId, getCookie(c, INVOICE_COOKIE) ?? null, auth?.user?.id ?? null)
  if ('error' in document) return c.json({ error: document.error }, document.status)
  const object = await c.env.PRIVATE_FILES.get(document.key)
  if (!object) return c.json({ error: 'Berkas tidak ditemukan di penyimpanan.' }, 404)
  return new Response(object.body, { headers: privateFileHeaders(document.type, object.size) })
}

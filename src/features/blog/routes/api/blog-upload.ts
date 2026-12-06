import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { MEDIA_MAX_BYTES, SIZE_ERROR } from '@/features/blog/media/contract'
import { readCapped, storeImage } from '@/features/blog/media/http'

/**
 * `POST /api/blog-upload` (SPEC §5 "Agent image upload"): the image bytes as the raw body, with
 * `Authorization: Bearer <ticket>` from `blog.mediaUploadTicket`. Under the plugin's `serverApi` prefix, so the
 * browser checks do not apply: the ticket is the credential. A declared body over 5 MB is refused before the ticket is
 * used; the ticket is redeemed before anything is stored, and its account must still be an active admin.
 */
export const POST: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const declared = Number(c.req.header('Content-Length') ?? 'NaN')
  if (declared > MEDIA_MAX_BYTES) return c.json({ error: SIZE_ERROR }, 413)
  const ticket = /^Bearer\s+(\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  const entry = ticket ? await database(c.env).blogRedeemUploadTicket(ticket) : null
  if (!entry) return c.json({ error: 'Tiket unggah tidak valid, sudah dipakai, atau kedaluwarsa. Minta tiket baru dengan blog.mediaUploadTicket.' }, 401)
  const bytes = await readCapped(c.req.raw.body)
  if (!bytes) return c.json({ error: SIZE_ERROR }, 413)
  const stored = await storeImage(c.env, bytes, entry.fileName, entry.alt, entry.userId)
  if ('error' in stored) return c.json({ error: stored.error }, stored.status)
  return c.json({ id: stored.item.id, url: stored.item.url }, 201)
}

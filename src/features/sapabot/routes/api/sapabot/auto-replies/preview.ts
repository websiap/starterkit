import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePreview } from '@/features/sapabot/auto/preview'

/** What a customer would get for this message. Stores and sends nothing. */
export const POST: Handler<Env> = async (c) => {
  const input = parsePreview(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Pesan pratinjau tidak valid.' }, 400)
  return c.json(await database(c.env).sapabotPreviewAutoReply(input))
}

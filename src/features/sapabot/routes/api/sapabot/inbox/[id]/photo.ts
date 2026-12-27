import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { telegramPhoto } from '@/features/sapabot/channels/telegram'

/** `?message=<id>`: a photo that the customer sent, straight from Telegram. Nothing is stored, and the token stays here. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const fileId = await db.sapabotPhotoOf(c.req.param('id') ?? '', c.req.query('message') ?? '')
  if (!fileId) return c.json({ error: 'Foto tidak ditemukan.' }, 404)
  const { telegramBotToken } = await db.sapabotChannelConfig()
  try {
    const photo = telegramBotToken ? await telegramPhoto(fileId, telegramBotToken) : null
    if (!photo) return c.json({ error: 'Foto ini sudah tidak bisa dibuka lewat bot.' }, 404)
    return new Response(photo, {
      // Telegram stores every photo as JPEG. Never the type it answers with: the file comes from a customer.
      headers: { 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' },
    })
  } catch {
    return c.json({ error: 'Telegram tidak bisa dihubungi. Coba lagi sebentar.' }, 502)
  }
}

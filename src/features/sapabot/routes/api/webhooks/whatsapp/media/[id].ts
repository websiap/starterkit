import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { serveWhatsAppMedia } from '@/features/sapabot/channels/whatsapp'

export const GET: Handler<Env> = async (c) => {
  const cfg = await database(c.env).sapabotChannelConfig()
  return serveWhatsAppMedia(
    c.req.param('id') ?? '',
    c.req.query('exp') ?? null,
    c.req.query('sig') ?? null,
    cfg,
  )
}

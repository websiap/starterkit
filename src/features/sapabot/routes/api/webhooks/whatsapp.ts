import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { timingSafeEqualStr } from '@/features/sapabot/channels/shared'
import { parseWhatsAppEvents, verifyWhatsAppSignature } from '@/features/sapabot/channels/whatsapp'

export const GET: Handler<Env> = async (c) => {
  const mode = c.req.query('hub.mode')
  const token = c.req.query('hub.verify_token') ?? ''
  const challenge = c.req.query('hub.challenge') ?? ''
  const cfg = await database(c.env).sapabotChannelConfig()
  if (mode === 'subscribe' && cfg.waVerifyToken && timingSafeEqualStr(token, cfg.waVerifyToken)) {
    return c.text(challenge, 200)
  }
  return c.text('forbidden', 403)
}

export const POST: Handler<Env> = async (c) => {
  const raw = await c.req.text()
  const sig = c.req.header('x-hub-signature-256')
  const cfg = await database(c.env).sapabotChannelConfig()
  const valid = await verifyWhatsAppSignature(raw, sig, cfg.waAppSecret)
  if (!valid) return c.text('bad signature', 403)

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return c.text('bad json', 400)
  }

  const origin = new URL(c.req.url).origin
  const events = await parseWhatsAppEvents(body, cfg, origin)
  for (const msg of events) {
    const agent = c.env.AGENT.get(c.env.AGENT.idFromName(`${msg.channel}:${msg.channelUserId}`))
    await agent.ingest(msg)
  }
  return c.text('EVENT_RECEIVED', 200)
}

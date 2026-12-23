import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseGowaEvent, verifyGowaSignature } from '@/features/sapabot/channels/gowa'
import { notifyOwner } from '@/features/sapabot/channels/sender'

export const POST: Handler<Env> = async (c) => {
  const raw = await c.req.text()
  const db = database(c.env)
  const cfg = await db.sapabotChannelConfig()

  const valid = await verifyGowaSignature(raw, c.req.raw.headers, cfg.gowaWebhookSecret)
  if (!valid) return c.text('bad signature', 403)

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return c.text('bad json', 400)
  }

  const requestId = c.req.header('x-webhook-request-id')?.trim()
  const parsed = parseGowaEvent(body, requestId)
  if (parsed.kind === 'ignore') return c.json({ ok: true, ignored: true }, 200)

  if (parsed.kind === 'device_alert') {
    if (requestId && !(await db.sapabotClaimWebhookId(`gowa:${requestId}`))) return c.json({ ok: true, duplicate: true }, 200)
    await notifyOwner(c.env, cfg, {
      subject: `[SapaBot] Peringatan Koneksi GOWA: ${parsed.event}`,
      body: `Device: ${parsed.deviceId ?? '-'}\nAlasan: ${parsed.reason ?? 'Tidak disebutkan'}\nPeriksa server go-whatsapp-web-multidevice Anda dan tautkan ulang bila perlu.`,
    })
    return c.json({ ok: true, alerted: true }, 200)
  }

  const msg = parsed.msg
  const agent = c.env.AGENT.get(c.env.AGENT.idFromName(`${msg.channel}:${msg.channelUserId}`))
  // The agent knows the deliveries of its conversation, and forgets none that failed: GOWA's next try goes through.
  const { duplicate } = await agent.ingest(msg)
  return c.json({ ok: true, ...(duplicate && { duplicate }) }, 200)
}

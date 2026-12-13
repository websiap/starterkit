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

  // Deduplicate GOWA delivery retries using X-Webhook-Request-Id
  const reqId = c.req.header('x-webhook-request-id')?.trim()
  if (reqId) {
    const claimed = await db.sapabotClaimWebhookId(`gowa:${reqId}`)
    if (!claimed) return c.json({ ok: true, duplicate: true }, 200)
  }

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return c.text('bad json', 400)
  }

  const parsed = parseGowaEvent(body)
  if (parsed.kind === 'ignore') return c.json({ ok: true, ignored: true }, 200)

  if (parsed.kind === 'device_alert') {
    await notifyOwner(c.env, cfg, {
      subject: `[SapaBot] Peringatan Koneksi GOWA: ${parsed.event}`,
      body: `Device: ${parsed.deviceId ?? '-'}\nAlasan: ${parsed.reason ?? 'Tidak disebutkan'}\nPeriksa server go-whatsapp-web-multidevice Anda dan tautkan ulang bila perlu.`,
    })
    return c.json({ ok: true, alerted: true }, 200)
  }

  const msg = parsed.msg
  const agent = c.env.AGENT.get(c.env.AGENT.idFromName(`${msg.channel}:${msg.channelUserId}`))
  await agent.ingest(msg)
  return c.json({ ok: true }, 200)
}

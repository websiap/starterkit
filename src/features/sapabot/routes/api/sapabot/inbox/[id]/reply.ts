import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { explainSendError, sendErrorOf } from '@/features/sapabot/channels/send-error'
import { fetchInTime, notifyTicket, sendText } from '@/features/sapabot/channels/sender'
import { SPAM_SNOOZE_MS } from '@/features/sapabot/conversations'

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const body = (await c.req.json().catch(() => null)) as { text?: unknown } | null
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) return c.json({ error: 'Pesan tidak boleh kosong.' }, 400)

  const db = database(c.env)
  const conv = await db.sapabotGetConv(id)
  if (!conv) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)

  const chCfg = await db.sapabotChannelConfig()
  let waId: string | undefined
  try {
    waId = await sendText(conv.channel, conv.channel_user_id, text, chCfg, fetchInTime())
  } catch (err) {
    const detail = sendErrorOf(err, chCfg)
    console.error('[sapabot/inbox] reply not sent:', detail)
    return c.json({ error: explainSendError(conv.channel, detail).problem, detail }, 502)
  }

  const messageId = await db.sapabotAppendMessage({ conversationId: id, role: 'owner', content: text })
  await db.sapabotSetConvPaused(id, Date.now() + SPAM_SNOOZE_MS)
  // Sent and stored: a failure here must not make staff send it again.
  if (waId) {
    try {
      const alert = await db.sapabotKeepWaId(waId, messageId)
      if (alert) await notifyTicket(c.env, chCfg, alert, alert.conversationId, fetchInTime())
    } catch (err) {
      console.error('[sapabot/inbox] WhatsApp id not kept:', err)
    }
  }
  return c.json({ ok: true })
}

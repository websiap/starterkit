import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { explainSendError, sendErrorOf } from '@/features/sapabot/channels/send-error'
import { sendChannelReply } from '@/features/sapabot/channels/sender'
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
  try {
    await sendChannelReply(
      { channel: conv.channel, channelUserId: conv.channel_user_id, chunks: [text], interChunkDelayMs: 0 },
      chCfg,
    )
  } catch (err) {
    const detail = sendErrorOf(err, chCfg)
    console.error('[sapabot/inbox] reply not sent:', detail)
    return c.json({ error: explainSendError(conv.channel, detail).problem, detail }, 502)
  }

  await db.sapabotAppendMessage({ conversationId: id, role: 'owner', content: text })
  await db.sapabotSetConvPaused(id, Date.now() + SPAM_SNOOZE_MS)
  return c.json({ ok: true })
}

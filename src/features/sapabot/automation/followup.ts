// Automated Follow-up: sends at most ONE brief, polite follow-up per conversation ever,
// within the 3–20h idle window for hot/active leads.
// Adapted in spirit from santmun/forja (MIT).
import { database } from '@/server/db'
import { BackgroundAi } from '../agent/ask'
import { buildSystemPrompt } from '../agent/prompt'
import { sendChannelReply } from '../channels/sender'
import type { ChannelId } from '../contract'
import { plainReply } from '../replies/plain'

export async function runFollowups(
  env: Cloudflare.Env,
  opts: { now?: number; limit?: number; dailyCap?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ sent: number; skipped: number; errors: number }> {
  const now = opts.now ?? Date.now()
  const limit = opts.limit ?? 6
  const dailyCap = opts.dailyCap ?? 30
  const db = database(env)

  const [behavior, enabled, sentToday, channelCfg] = await Promise.all([
    db.sapabotAgentBehavior(),
    db.sapabotIsFollowupEnabled(),
    db.sapabotCountFollowups24h(now),
    db.sapabotChannelConfig(),
  ])

  if (!enabled || behavior.botPaused || sentToday >= dailyCap) {
    return { sent: 0, skipped: 0, errors: 0 }
  }

  const ai = new BackgroundAi(env, 'followup', opts.fetchImpl)
  if (!(await ai.ready())) return { sent: 0, skipped: 0, errors: 0 }

  const remainingQuota = Math.min(limit, dailyCap - sentToday)
  const candidates = await db.sapabotPickFollowups(now, remainingQuota)
  let sent = 0
  let skipped = 0
  let errors = 0

  for (const c of candidates) {
    // Before the claim: a conversation gets one follow-up ever, and must not lose it to a used-up limit.
    if (!(await ai.ready())) break
    const claimed = await db.sapabotClaimFollowup(c.id, c.reason, now)
    if (!claimed) {
      skipped++
      continue
    }
    try {
      const history = await db.sapabotLastMessages(c.id, 10)
      const transcript = history.map(m => `${m.role === 'user' ? 'Pelanggan' : 'Bot'}: ${m.content.slice(0, 300)}`).join('\n')
      const hint =
        c.reason === 'hot'
          ? 'Pelanggan menunjukkan minat beli yang belum selesai.'
          : 'Pelanggan sempat bertanya beberapa kali lalu berhenti membalas.'

      const res = await ai.ask([{
        role: 'user',
        content: `Riwayat singkat:\n${transcript}`,
      }], {
        temperature: 0.4, maxTokens: 150,
        system: [buildSystemPrompt(behavior), `Tugas dari aplikasi: ${hint} Tulis SATU pesan tindak lanjut yang sangat singkat (1–2 kalimat), sopan, tidak memaksa, dalam bahasa Indonesia untuk menanyakan apakah masih ada yang bisa dibantu. Tulis pesannya saja.`],
      })
      if (!res) {
        errors++
        continue
      }
      const text = plainReply(res.content)
      if (!text) {
        skipped++
        continue
      }

      await sendChannelReply(
        { channel: c.channel as ChannelId, channelUserId: c.channel_user_id, chunks: [text], interChunkDelayMs: 0 },
        channelCfg,
        opts.fetchImpl,
      )
      await db.sapabotAppendMessage({ conversationId: c.id, role: 'assistant', content: text, modelUsed: res.modelId })
      sent++
    } catch (err) {
      errors++
      console.error(`[sapabot/followup] failed for ${c.id}:`, err)
    }
  }

  return { sent, skipped, errors }
}

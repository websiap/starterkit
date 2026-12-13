// Automated Follow-up: sends at most ONE brief, polite follow-up per conversation ever,
// within the 3–20h idle window for hot/active leads.
// Adapted in spirit from santmun/forja (MIT).
import { database } from '@/server/db'
import { completeWithFailover } from '../agent/client'
import { buildSystemPrompt } from '../agent/prompt'
import { resolveFallbackEndpoint, resolvePrimaryEndpoint } from '../agent/provider'
import { sendChannelReply } from '../channels/sender'
import type { ChannelId } from '../contract'

export async function runFollowups(
  env: Cloudflare.Env,
  opts: { now?: number; limit?: number; dailyCap?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ sent: number; skipped: number; errors: number }> {
  const now = opts.now ?? Date.now()
  const limit = opts.limit ?? 6
  const dailyCap = opts.dailyCap ?? 30
  const db = database(env)

  const [behavior, enabled, sentToday, aiCfg, channelCfg] = await Promise.all([
    db.sapabotAgentBehavior(),
    db.sapabotIsFollowupEnabled(),
    db.sapabotCountFollowups24h(now),
    db.sapabotAiConfig(),
    db.sapabotChannelConfig(),
  ])

  if (!enabled || behavior.botPaused || sentToday >= dailyCap) {
    return { sent: 0, skipped: 0, errors: 0 }
  }

  const primary = resolvePrimaryEndpoint(aiCfg, 'fast')
  if (!primary) return { sent: 0, skipped: 0, errors: 0 }
  const fallback = resolveFallbackEndpoint(aiCfg, 'fast')

  const remainingQuota = Math.min(limit, dailyCap - sentToday)
  const candidates = await db.sapabotPickFollowups(now, remainingQuota)
  let sent = 0
  let skipped = 0
  let errors = 0

  for (const c of candidates) {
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

      const res = await completeWithFailover(
        primary,
        fallback,
        {
          system: [buildSystemPrompt(behavior)],
          messages: [
            {
              role: 'user',
              content: `${hint}\nRiwayat singkat:\n${transcript}\n\nTulis SATU pesan tindak lanjut yang sangat singkat (1–2 kalimat), sopan, tidak memaksa, dalam bahasa Indonesia untuk menanyakan apakah masih ada yang bisa dibantu.`,
            },
          ],
          temperature: 0.4,
          maxTokens: 150,
        },
        { fetchImpl: opts.fetchImpl, retryDelayMs: opts.fetchImpl ? 0 : undefined },
      )
      const text = res.content.trim()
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

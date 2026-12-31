// Automated Follow-up: sends at most ONE brief, polite follow-up per conversation ever,
// within the 3–20h idle window for hot/active leads. One that the channel refused, or that the AI could not write, is
// tried again in the next sweeps (`FOLLOWUP_ATTEMPTS`); one that may have arrived is not.
// Adapted in spirit from santmun/forja (MIT).
import { database } from '@/server/db'
import { BackgroundAi } from '../agent/ask'
import { buildSystemPrompt } from '../agent/prompt'
import { notifyTicket, trySend } from '../channels/sender'
import type { ChannelId } from '../contract'
import { plainReply } from '../replies/plain'
import { followupMessageId } from '../delivery'
import type { FollowupCandidate } from './db'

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
    // Before the claim: a used-up limit must not cost a conversation one of its tries.
    if (!(await ai.ready())) break
    const claimed = await db.sapabotClaimFollowup(c.id, c.reason, now)
    if (!claimed) {
      skipped++
      continue
    }
    try {
      const message = await writeFollowup(c)
      if (!message) {
        await db.sapabotFinishFollowup(c.id, null, { status: 'failed', error: null })
        errors++
        continue
      }
      const outcome = await trySend(c.channel as ChannelId, c.channel_user_id, message.content, channelCfg, opts.fetchImpl)
      const alert = await db.sapabotFinishFollowup(c.id, message, outcome)
      if (alert) await notifyTicket(env, channelCfg, alert, alert.conversationId, opts.fetchImpl)
      if (outcome.status === 'sent') sent++
      else {
        errors++
        console.error(`[sapabot/followup] ${outcome.status} for ${c.id}:`, outcome.error)
      }
    } catch (err) {
      errors++
      console.error(`[sapabot/followup] failed for ${c.id}:`, err)
    }
  }

  return { sent, skipped, errors }

  /** Null when the AI wrote nothing usable. */
  async function writeFollowup(c: FollowupCandidate): Promise<{ content: string; modelUsed?: string } | null> {
    const history = await db.sapabotLastMessages(c.id, 10)
    // The text of a try that failed goes out again as it is, unless the conversation went on since: the AI costs money.
    const failed = history.find(m => m.id === followupMessageId(c.id))
    if (failed && failed === history.at(-1)) return { content: failed.content, modelUsed: failed.model_used ?? undefined }

    const transcript = history.filter(m => m !== failed).map(m => `${m.role === 'user' ? 'Pelanggan' : 'Bot'}: ${m.content.slice(0, 300)}`).join('\n')
    const hint =
      c.reason === 'hot'
        ? 'Pelanggan menunjukkan minat beli yang belum selesai.'
        : 'Pelanggan sempat bertanya beberapa kali lalu berhenti membalas.'
    const res = await ai.ask([{ role: 'user', content: `Riwayat singkat:\n${transcript}` }], {
      temperature: 0.4, maxTokens: 150,
      system: [buildSystemPrompt(behavior), `Tugas dari aplikasi: ${hint} Tulis SATU pesan tindak lanjut yang sangat singkat (1–2 kalimat), sopan, tidak memaksa, dalam bahasa Indonesia untuk menanyakan apakah masih ada yang bisa dibantu. Tulis pesannya saja.`],
    })
    const content = res && plainReply(res.content)
    return content ? { content, modelUsed: res.modelId } : null
  }
}

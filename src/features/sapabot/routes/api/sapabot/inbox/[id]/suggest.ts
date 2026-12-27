import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { askAi, finishAnyway } from '@/features/sapabot/agent/ask'
import type { ChatMessage } from '@/features/sapabot/agent/client'
import { attachmentsNote, buildSystemPrompt, chatHistory, fixedRepliesNote } from '@/features/sapabot/agent/prompt'
import { noAiMessage, resolveFallbackEndpoint, resolvePrimaryEndpoint } from '@/features/sapabot/agent/provider'

/** AI Co-pilot: suggests one concise Indonesian reply for the staff to review and send. */
export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  const conv = await db.sapabotGetConv(id)
  if (!conv) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)

  const [history, aiCfg, behavior] = await Promise.all([
    db.sapabotLastMessages(id, 40),
    db.sapabotAiConfig(),
    db.sapabotAgentBehavior(),
  ])
  const primary = resolvePrimaryEndpoint(aiCfg, 'fast')
  if (!primary) return c.json({ error: noAiMessage(aiCfg) }, 400)
  const fallback = resolveFallbackEndpoint(aiCfg, 'fast')

  const messages: ChatMessage[] = chatHistory(history)
  messages.push({
    role: 'user',
    content:
      'Kamu adalah asisten tim CS. Sarankan SATU balasan singkat dalam bahasa Indonesia yang bisa langsung dikirim tim ke pelanggan untuk menjawab pesan terakhir. Jangan tambahkan pembuka/penjelasan, tulis kalimat balasannya saja.',
  })

  try {
    const res = await finishAnyway(c, askAi(
      c.env,
      'suggestion',
      primary,
      fallback,
      { system: [buildSystemPrompt(behavior), ...fixedRepliesNote(history), ...attachmentsNote(history.map(m => m.content))], messages, temperature: 0.4, maxTokens: 300 },
      { signal: AbortSignal.timeout(20_000) },
    ))
    return c.json({ suggestion: res.content.trim() })
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Gagal membuat saran balasan.' }, 502)
  }
}

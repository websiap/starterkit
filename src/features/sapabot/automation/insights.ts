// Insights Analyzer: grades idle conversations using the `fast` model and extracts customer memory facts.
// Adapted in spirit from santmun/forja (MIT).
import { database } from '@/server/db'
import { completeWithFailover } from '../agent/client'
import { resolveFallbackEndpoint, resolvePrimaryEndpoint } from '../agent/provider'
import type { Resolution, Sentiment } from '../contract'

const VALID_SENTIMENTS: Sentiment[] = ['positive', 'neutral', 'frustrated', 'angry']
const VALID_RESOLUTIONS: Resolution[] = ['resolved', 'unresolved', 'escalated', 'abandoned']

export interface ParsedInsight {
  sentiment: Sentiment
  resolution: Resolution
  bot_score: number
  topics: string[]
  summary: string
  missed_kb: string | null
  sale_opportunity: boolean
  customer_facts: string[]
}

export function parseInsightJson(raw: string): ParsedInsight | null {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    const sentiment = VALID_SENTIMENTS.includes(obj.sentiment as Sentiment) ? (obj.sentiment as Sentiment) : 'neutral'
    const resolution = VALID_RESOLUTIONS.includes(obj.resolution as Resolution) ? (obj.resolution as Resolution) : 'resolved'
    const scoreRaw = Number(obj.bot_score)
    const bot_score = Number.isFinite(scoreRaw) ? Math.max(1, Math.min(5, Math.round(scoreRaw))) : 3
    const topics = Array.isArray(obj.topics) ? obj.topics.filter((x): x is string => typeof x === 'string').slice(0, 6) : []
    const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 600) : ''
    if (!summary) return null
    const missed_kb = typeof obj.missed_kb === 'string' && obj.missed_kb.trim() ? obj.missed_kb.trim().slice(0, 300) : null
    const sale_opportunity = Boolean(obj.sale_opportunity)
    const customer_facts = Array.isArray(obj.customer_facts)
      ? obj.customer_facts.filter((x): x is string => typeof x === 'string').slice(0, 8)
      : []
    return { sentiment, resolution, bot_score, topics, summary, missed_kb, sale_opportunity, customer_facts }
  } catch {
    return null
  }
}

export async function analyzePendingConversations(
  env: Cloudflare.Env,
  opts: { limit?: number; now?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ analyzed: number; errors: number; pending: number }> {
  const now = opts.now ?? Date.now()
  const limit = opts.limit ?? 10
  const db = database(env)
  const [pending, aiCfg, behavior] = await Promise.all([
    db.sapabotPickPendingInsights(now, limit),
    db.sapabotAiConfig(),
    db.sapabotAgentBehavior(),
  ])

  const primary = resolvePrimaryEndpoint(aiCfg, 'fast')
  if (!primary || pending.length === 0) {
    const remaining = await db.sapabotCountPendingInsights(now)
    return { analyzed: 0, errors: 0, pending: remaining }
  }
  const fallback = resolveFallbackEndpoint(aiCfg, 'fast')

  let analyzed = 0
  let errors = 0
  const roleLabel: Record<string, string> = { user: 'Pelanggan', assistant: 'Bot', owner: 'Tim', tool: 'Tool' }

  for (const conv of pending) {
    try {
      const history = await db.sapabotLastMessages(conv.id, 40)
      const transcript = history
        .map(m => `${roleLabel[m.role] ?? m.role}: ${m.content.slice(0, 500)}`)
        .join('\n')
      if (!transcript.trim()) continue

      const prompt = `Kamu adalah auditor kualitas chatbot layanan pelanggan untuk ${behavior.businessName || 'bisnis ini'}.
Analisis percakapan berikut dan balas HANYA dengan JSON valid tanpa markdown:
{
  "sentiment": "positive" | "neutral" | "frustrated" | "angry",
  "resolution": "resolved" | "unresolved" | "escalated" | "abandoned",
  "bot_score": 1-5,
  "topics": ["topik1"],
  "summary": "Ringkasan 1-2 kalimat bahasa Indonesia",
  "missed_kb": "Pertanyaan pelanggan yang tidak bisa dijawab bot" | null,
  "sale_opportunity": true | false,
  "customer_facts": ["fakta singkat pelanggan untuk diingat di chat berikutnya, tanpa data sensitif"]
}
Info: percakapan ini ${conv.open_tickets > 0 ? 'MEMILIKI' : 'TIDAK memiliki'} tiket eskalasi terbuka.

Percakapan:
${transcript}`

      const res = await completeWithFailover(
        primary,
        fallback,
        { system: [], messages: [{ role: 'user', content: prompt }], temperature: 0.2, maxTokens: 500 },
        { fetchImpl: opts.fetchImpl, retryDelayMs: opts.fetchImpl ? 0 : undefined },
      )
      const parsed = parseInsightJson(res.content)
      if (!parsed) {
        errors++
        continue
      }

      await db.sapabotUpsertInsight({
        conversationId: conv.id,
        analyzedAt: now,
        sentiment: parsed.sentiment,
        resolution: parsed.resolution,
        botScore: parsed.bot_score,
        topics: parsed.topics,
        summary: parsed.summary,
        missedKb: parsed.missed_kb,
        saleOpportunity: parsed.sale_opportunity,
        customerFacts: parsed.customer_facts,
      })
      analyzed++
    } catch (err) {
      errors++
      console.error(`[sapabot/insights] failed for ${conv.id}:`, err)
    }
  }

  const remaining = await db.sapabotCountPendingInsights(now)
  return { analyzed, errors, pending: remaining }
}

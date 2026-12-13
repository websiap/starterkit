import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePlaygroundInput, type ModelTier, type PlaygroundResult } from '@/features/sapabot/contract'
import { completeWithFailover } from '@/features/sapabot/agent/client'
import { buildSystemPrompt } from '@/features/sapabot/agent/prompt'
import { resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier } from '@/features/sapabot/agent/provider'
import { applyBudgetGuard, costOfUsage } from '@/features/sapabot/pricing'

/** "Uji bot": interactive playground using SapaBot's real prompt, tier selector, budget guard, and failover. */
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parsePlaygroundInput(body)
  if (!input) {
    return c.json({ error: 'Format pesan uji tidak valid.' }, 400)
  }

  const db = database(c.env)
  const [aiCfg, behavior] = await Promise.all([db.sapabotAiConfig(), db.sapabotAgentBehavior()])

  const lastUserText = input.messages[input.messages.length - 1]?.content ?? ''
  let tier: ModelTier =
    aiCfg.modelOverride === 'fast' || aiCfg.modelOverride === 'smart'
      ? aiCfg.modelOverride
      : selectTier({
          toolCallsInLast2Turns: 0,
          lastUserText,
          botLanguage: behavior.botLanguage,
          hasImage: false,
          imageRetryCount: 0,
          lastSearchKbScore: 1,
        })

  const budget = applyBudgetGuard(tier, aiCfg.monthSpentUsd, aiCfg.monthlyBudgetUsd)
  tier = budget.tier

  const primary = resolvePrimaryEndpoint(aiCfg, tier)
  if (!primary) {
    return c.json({ error: 'API key penyedia AI utama belum diatur. Silakan isi di menu Pengaturan → Penyedia AI.' }, 400)
  }
  const fallback = resolveFallbackEndpoint(aiCfg, tier)
  const systemPrompt = buildSystemPrompt(behavior)

  const started = Date.now()
  try {
    const res = await completeWithFailover(
      primary,
      fallback,
      {
        system: [systemPrompt],
        messages: input.messages,
        temperature: aiCfg.temperature,
      },
      { signal: AbortSignal.timeout(30_000) },
    )
    const costUsd = costOfUsage(res.modelId, res.usage, aiCfg.customPrices)
    const payload: PlaygroundResult = {
      reply: res.content.trim() || '(Model tidak mengembalikan teks.)',
      provider: res.provider,
      modelId: res.modelId,
      tier,
      downgradedByBudget: budget.downgraded,
      failedOver: res.failedOver,
      usage: res.usage,
      costUsd,
      ms: Date.now() - started,
    }
    return c.json(payload)
  } catch (error) {
    return c.json(
      { error: `Gagal memproses uji bot: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500) },
      502,
    )
  }
}

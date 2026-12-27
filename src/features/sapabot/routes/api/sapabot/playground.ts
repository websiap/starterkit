import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePlaygroundInput, type ModelTier, type PlaygroundResult } from '@/features/sapabot/contract'
import { askAi, finishAnyway, providerProblem } from '@/features/sapabot/agent/ask'
import { buildSystemPrompt } from '@/features/sapabot/agent/prompt'
import { noAiMessage, resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier } from '@/features/sapabot/agent/provider'
import { applyBudgetGuard, costOfUsage } from '@/features/sapabot/pricing'
import { plainReply } from '@/features/sapabot/replies/plain'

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
    return c.json({ error: noAiMessage(aiCfg) }, 400)
  }
  const fallback = resolveFallbackEndpoint(aiCfg, tier)
  const systemPrompt = buildSystemPrompt(behavior)

  const started = Date.now()
  try {
    const res = await finishAnyway(c, askAi(
      c.env,
      'playground',
      primary,
      fallback,
      {
        system: [systemPrompt],
        messages: input.messages,
        temperature: aiCfg.temperature,
      },
      { signal: AbortSignal.timeout(30_000) },
    ))
    const costUsd = costOfUsage(res.modelId, res.usage, aiCfg.customPrices)
    const payload: PlaygroundResult = {
      reply: plainReply(res.content) || '(Model tidak mengembalikan teks.)',
      ...(c.get('user').role === 'admin' && { modelId: res.modelId }),
      tier,
      downgradedByBudget: budget.downgraded,
      failedOver: res.failedOver,
      usage: res.usage,
      costUsd,
      ms: Date.now() - started,
    }
    return c.json(payload)
  } catch (error) {
    console.error('[sapabot/playground] AI failed:', error)
    return c.json({ error: providerProblem(error) }, 502)
  }
}

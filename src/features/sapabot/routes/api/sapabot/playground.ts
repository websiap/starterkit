import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePlaygroundInput, type AiCall, type ModelTier, type PlaygroundResult } from '@/features/sapabot/contract'
import { askAi, finishAnyway, providerProblem } from '@/features/sapabot/agent/ask'
import { buildSystemPrompt } from '@/features/sapabot/agent/prompt'
import { noAiMessage, resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier } from '@/features/sapabot/agent/provider'
import { enabledToolDefinitions, rehearseTool } from '@/features/sapabot/agent/tools'
import { answerWithTools, ROUND_TIMEOUT_MS } from '@/features/sapabot/agent/turn'
import { applyBudgetGuard, costOfUsage } from '@/features/sapabot/pricing'

/** Uji Bot: an answer made as for a customer (prompt, model, limit, tools), except that nothing is stored, sent, or changed. */
export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parsePlaygroundInput(body)
  if (!input) {
    return c.json({ error: 'Format pesan uji tidak valid.' }, 400)
  }

  const db = database(c.env)
  const [aiCfg, behavior, learnedLessons] = await Promise.all([db.sapabotAiConfig(), db.sapabotAgentBehavior(), db.sapabotGetLessons()])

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
  const tools = enabledToolDefinitions(behavior.disabledTools)
  const calls: AiCall[] = []
  const instead = new Set<string>()

  const started = Date.now()
  try {
    const answer = await finishAnyway(c, answerWithTools({
      system: [buildSystemPrompt(behavior, { enabledTools: tools.map(tool => tool.function.name), learnedLessons })],
      messages: input.messages,
      tools,
      temperature: aiCfg.temperature,
      ask: request => askAi(c.env, 'playground', primary, fallback, request, { signal: AbortSignal.timeout(ROUND_TIMEOUT_MS), onUsage: call => calls.push(call) }),
      useTool: async (name, rawArgs) => {
        const rehearsed = await rehearseTool(name, rawArgs, c.env)
        if (rehearsed.instead) instead.add(rehearsed.instead)
        return rehearsed.output
      },
    }))
    const total = (key: keyof AiCall['usage']) => calls.reduce((sum, { usage }) => sum + usage[key], 0)
    const payload: PlaygroundResult = {
      reply: answer.text,
      ...(answer.noAnswer && { noAnswer: answer.noAnswer }),
      ...(c.get('user').role === 'admin' && { modelId: answer.modelId }),
      tier,
      downgradedByBudget: budget.downgraded,
      failedOver: answer.failedOver,
      usage: { input: total('input'), cached: total('cached'), output: total('output') },
      costUsd: calls.reduce((sum, { model, usage }) => sum + costOfUsage(model, usage, aiCfg.customPrices), 0),
      ms: Date.now() - started,
      instead: [...instead],
    }
    return c.json(payload)
  } catch (error) {
    console.error('[sapabot/playground] AI failed:', error)
    return c.json({ error: providerProblem(error) }, 502)
  }
}

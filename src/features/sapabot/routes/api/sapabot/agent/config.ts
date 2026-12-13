import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { ALL_TOOL_NAMES } from '@/features/sapabot/agent/tools'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [behavior, aiCfg, followupEnabled] = await Promise.all([
    db.sapabotAgentBehavior(),
    db.sapabotAiConfig(),
    db.sapabotIsFollowupEnabled(),
  ])
  return c.json({
    behavior,
    followupEnabled,
    ai: {
      provider: aiCfg.provider,
      baseUrl: aiCfg.baseUrl,
      hasApiKey: Boolean(aiCfg.apiKey),
      modelFast: aiCfg.modelFast,
      modelSmart: aiCfg.modelSmart,
      modelOverride: aiCfg.modelOverride,
      temperature: aiCfg.temperature,
      monthlyBudgetUsd: aiCfg.monthlyBudgetUsd,
      fallbackProvider: aiCfg.fallbackProvider,
      hasFallbackApiKey: Boolean(aiCfg.fallbackApiKey),
    },
    allTools: ALL_TOOL_NAMES,
  })
}

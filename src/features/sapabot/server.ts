// SQL and domain rules for SapaBot. Runs only inside the Durable Object `Db`.
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import type {
  AgentBehaviorConfig,
  AiPriceRow,
  BotLanguage,
  BotTone,
  FallbackProviderSetting,
  LlmProviderSetting,
  ModelOverride,
  ResolvedAiConfig,
  SapabotStatus,
} from './contract'
import { startOfMonthMs } from './pricing'

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
}

export function monthIaCostUsd(sql: SqlStorage, now = Date.now()): number {
  const since = startOfMonthMs(now)
  const row = sql
    .exec<{ total: number | null }>('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM sb_messages WHERE created_at >= ?', since)
    .toArray()[0]
  return Number(row?.total ?? 0)
}

export function listAiPrices(sql: SqlStorage): AiPriceRow[] {
  return sql
    .exec<{ model_id: string; input_per_1m: number; cached_per_1m: number; output_per_1m: number }>(
      'SELECT model_id, input_per_1m, cached_per_1m, output_per_1m FROM sb_ai_prices ORDER BY model_id',
    )
    .toArray()
}

export async function getAiConfig(ctx: Pick<RpcContext, 'sql' | 'storage' | 'env'>): Promise<ResolvedAiConfig> {
  const { sql, storage, env } = ctx
  const [apiKey, fallbackApiKey, gatewayToken] = await Promise.all([
    getSecret(storage, env, 'sapabot.aiApiKey'),
    getSecret(storage, env, 'sapabot.aiFallbackApiKey'),
    getSecret(storage, env, 'sapabot.aiGatewayToken'),
  ])

  return {
    provider: getSetting(sql, 'sapabot.aiProvider') as LlmProviderSetting,
    baseUrl: getSetting(sql, 'sapabot.aiBaseUrl'),
    apiKey: apiKey ?? '',
    fallbackProvider: getSetting(sql, 'sapabot.aiFallbackProvider') as FallbackProviderSetting,
    fallbackBaseUrl: getSetting(sql, 'sapabot.aiFallbackBaseUrl'),
    fallbackApiKey: fallbackApiKey ?? '',
    modelFast: getSetting(sql, 'sapabot.aiModelFast'),
    modelSmart: getSetting(sql, 'sapabot.aiModelSmart'),
    modelOverride: getSetting(sql, 'sapabot.aiModelOverride') as ModelOverride,
    temperature: getSetting(sql, 'sapabot.aiTemperature'),
    gatewayToken: gatewayToken ?? '',
    monthlyBudgetUsd: getSetting(sql, 'sapabot.aiMonthlyBudgetUsd'),
    monthSpentUsd: monthIaCostUsd(sql),
    customPrices: listAiPrices(sql),
  }
}

export function getAgentBehavior(sql: SqlStorage): AgentBehaviorConfig {
  return {
    botName: getSetting(sql, 'sapabot.botName'),
    businessName: getSetting(sql, 'sapabot.businessName'),
    businessContext: getSetting(sql, 'sapabot.businessContext'),
    tone: getSetting(sql, 'sapabot.tone') as BotTone,
    botLanguage: getSetting(sql, 'sapabot.botLanguage') as BotLanguage,
    botPaused: getSetting(sql, 'sapabot.botPaused'),
    bufferSeconds: getSetting(sql, 'sapabot.bufferSeconds'),
    maxChunks: getSetting(sql, 'sapabot.maxChunks'),
    interChunkDelayMs: getSetting(sql, 'sapabot.interChunkDelayMs'),
    escalationKeywords: splitCsv(getSetting(sql, 'sapabot.escalationKeywords')),
    customInstructions: getSetting(sql, 'sapabot.customInstructions'),
    systemPromptOverride: getSetting(sql, 'sapabot.systemPromptOverride'),
    disabledTools: splitCsv(getSetting(sql, 'sapabot.disabledTools')),
  }
}

export async function getStatus(ctx: Pick<RpcContext, 'sql' | 'storage' | 'env'>): Promise<SapabotStatus> {
  const { sql, storage, env } = ctx
  const apiKey = await getSecret(storage, env, 'sapabot.aiApiKey')
  const conversations = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_conversations').toArray()[0]?.n ?? 0
  const openTickets = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM sb_tickets WHERE status = 'open'").toArray()[0]?.n ?? 0
  const leads = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_leads').toArray()[0]?.n ?? 0

  return {
    ok: true,
    ready: true,
    aiConfigured: Boolean(apiKey && apiKey.trim()),
    botName: getSetting(sql, 'sapabot.botName'),
    businessName: getSetting(sql, 'sapabot.businessName'),
    botPaused: getSetting(sql, 'sapabot.botPaused'),
    monthSpentUsd: monthIaCostUsd(sql),
    monthlyBudgetUsd: getSetting(sql, 'sapabot.aiMonthlyBudgetUsd'),
    conversations,
    openTickets,
    leads,
  }
}

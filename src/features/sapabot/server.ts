// SQL and domain rules for SapaBot. Runs only inside the Durable Object `Db`.
import { enqueueMail, mailEnabled } from '@/features/mail/server'
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import type {
  AgentBehaviorConfig,
  AiPriceRow,
  BotLanguage,
  BotTone,
  CalcomConfig,
  ChannelConfig,
  ChannelsSummary,
  FallbackProviderSetting,
  LlmProviderSetting,
  ModelOverride,
  OverBudget,
  ResolvedAiConfig,
  SapabotStatus,
} from './contract'
import { enqueueJob } from './jobs'
import { activeEntries } from './auto/server'
import { budgetStopsAi, startOfMonthMs } from './pricing'

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
}

export function monthIaCostUsd(sql: SqlStorage, now = Date.now()): number {
  const since = startOfMonthMs(now)
  const row = sql
    .exec<{ total: number | null }>('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM sb_messages WHERE created_at >= ? AND cost_usd > 0', since)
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
    overBudget: getSetting(sql, 'sapabot.aiOverBudget') as OverBudget,
    customPrices: listAiPrices(sql),
  }
}

/** The month's AI cost, read again at most once a minute: every incoming message asks, and it sums each paid answer. */
const spentCache = new WeakMap<SqlStorage, { usd: number; month: number; until: number }>()

/** Whether the AI can answer a message: there is a key, and the budget does not stop it (SPEC 7.6). */
export async function hasAi({ sql, storage, env }: Pick<RpcContext, 'sql' | 'storage' | 'env'>, now = Date.now()): Promise<boolean> {
  if (!(await getSecret(storage, env, 'sapabot.aiApiKey'))?.trim()) return false
  const overBudget = getSetting(sql, 'sapabot.aiOverBudget') as OverBudget
  const monthlyBudgetUsd = getSetting(sql, 'sapabot.aiMonthlyBudgetUsd')
  if (overBudget !== 'stop' || monthlyBudgetUsd <= 0) return true
  const month = startOfMonthMs(now)
  let spent = spentCache.get(sql)
  if (!spent || spent.month !== month || spent.until <= now) {
    spent = { usd: monthIaCostUsd(sql, now), month, until: now + 60_000 }
    spentCache.set(sql, spent)
  }
  return !budgetStopsAi({ overBudget, monthlyBudgetUsd, monthSpentUsd: spent.usd })
}

export function getAgentBehavior(sql: SqlStorage): AgentBehaviorConfig {
  return {
    botName: getSetting(sql, 'sapabot.botName'),
    businessName: getSetting(sql, 'sapabot.businessName'),
    niche: getSetting(sql, 'sapabot.niche'),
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
  const [apiKey, ch] = await Promise.all([getSecret(storage, env, 'sapabot.aiApiKey'), getChannelConfig(ctx)])
  const conversations = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_conversations').toArray()[0]?.n ?? 0
  const openTickets = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM sb_tickets WHERE status = 'open'").toArray()[0]?.n ?? 0
  const leads = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_leads').toArray()[0]?.n ?? 0
  const kbDocs = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_kb_docs').toArray()[0]?.n ?? 0
  const catalogItems = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_catalog').toArray()[0]?.n ?? 0
  const connectedChannels =
    (ch.telegramBotToken ? 1 : 0) +
    (ch.waPhoneNumberId && ch.waAccessToken && ch.waAppSecret ? 1 : 0) +
    (ch.gowaBaseUrl && ch.gowaWebhookSecret ? 1 : 0)

  return {
    ok: true,
    ready: true,
    aiConfigured: Boolean(apiKey && apiKey.trim()),
    autoReplies: activeEntries(sql).length,
    botName: getSetting(sql, 'sapabot.botName'),
    businessName: getSetting(sql, 'sapabot.businessName'),
    botPaused: getSetting(sql, 'sapabot.botPaused'),
    monthSpentUsd: monthIaCostUsd(sql),
    monthlyBudgetUsd: getSetting(sql, 'sapabot.aiMonthlyBudgetUsd'),
    conversations,
    openTickets,
    leads,
    kbDocs,
    catalogItems,
    connectedChannels,
  }
}

export async function getChannelConfig(ctx: Pick<RpcContext, 'sql' | 'storage' | 'env'>): Promise<ChannelConfig> {
  const { sql, storage, env } = ctx
  const [
    telegramBotToken,
    telegramWebhookSecret,
    waAccessToken,
    waVerifyToken,
    waAppSecret,
    gowaPassword,
    gowaWebhookSecret,
  ] = await Promise.all([
    getSecret(storage, env, 'sapabot.telegramBotToken'),
    getSecret(storage, env, 'sapabot.telegramWebhookSecret'),
    getSecret(storage, env, 'sapabot.waAccessToken'),
    getSecret(storage, env, 'sapabot.waVerifyToken'),
    getSecret(storage, env, 'sapabot.waAppSecret'),
    getSecret(storage, env, 'sapabot.gowaPassword'),
    getSecret(storage, env, 'sapabot.gowaWebhookSecret'),
  ])

  return {
    telegramBotToken: telegramBotToken ?? '',
    telegramWebhookSecret: telegramWebhookSecret ?? '',
    ownerTelegramChatId: getSetting(sql, 'sapabot.ownerTelegramChatId').trim(),
    waPhoneNumberId: getSetting(sql, 'sapabot.waPhoneNumberId').trim(),
    waAccessToken: waAccessToken ?? '',
    waVerifyToken: waVerifyToken ?? '',
    waAppSecret: waAppSecret ?? '',
    gowaBaseUrl: getSetting(sql, 'sapabot.gowaBaseUrl').trim().replace(/\/+$/, ''),
    gowaUsername: getSetting(sql, 'sapabot.gowaUsername').trim(),
    gowaPassword: gowaPassword ?? '',
    gowaDeviceId: getSetting(sql, 'sapabot.gowaDeviceId').trim(),
    gowaWebhookSecret: gowaWebhookSecret ?? '',
    ownerEmail: getSetting(sql, 'sapabot.ownerEmail').trim(),
  }
}

export async function getCalcomConfig(ctx: Pick<RpcContext, 'sql' | 'storage' | 'env'>): Promise<CalcomConfig> {
  const { sql, storage, env } = ctx
  const apiKey = (await getSecret(storage, env, 'sapabot.calcomApiKey')) ?? ''
  return {
    apiKey,
    eventTypeId: getSetting(sql, 'sapabot.calcomEventTypeId').trim(),
    eventTypesJson: getSetting(sql, 'sapabot.calcomEventTypes').trim(),
    timeZone: getSetting(sql, 'sapabot.calcomTimeZone').trim() || 'Asia/Jakarta',
  }
}

/**
 * Puts an alert to the owner in the outbox of the starter's mail plugin, and has the next alarm deliver it. False without
 * a mail server: the mail would wait in the outbox until someone sets one up, and arrive long after the ticket.
 */
export function queueOwnerMail(storage: DurableObjectStorage, to: string, alert: { subject: string; body: string }): boolean {
  if (!mailEnabled(storage.sql)) return false
  // The AI wrote part of the subject: one line, within the outbox's limit.
  const subject = alert.subject.replace(/\s+/g, ' ').trim().slice(0, 300)
  enqueueMail(storage.sql, { to, subject, text: alert.body })
  enqueueJob(storage, { kind: 'mail_delivery' })
  return true
}

export async function getChannelsSummary(ctx: Pick<RpcContext, 'sql' | 'storage' | 'env'>): Promise<ChannelsSummary> {
  const [ch, cal] = await Promise.all([getChannelConfig(ctx), getCalcomConfig(ctx)])
  const ownerAlertChannels: string[] = []
  const telegramConfigured = Boolean(ch.telegramBotToken)
  const ownerAlertReady = telegramConfigured && Boolean(ch.ownerTelegramChatId)
  if (ownerAlertReady) ownerAlertChannels.push('Telegram')
  if (ch.ownerEmail && mailEnabled(ctx.sql)) ownerAlertChannels.push('Email')

  return {
    telegram: {
      configured: telegramConfigured,
      ownerAlertReady,
      hasBotToken: Boolean(ch.telegramBotToken),
      hasWebhookSecret: Boolean(ch.telegramWebhookSecret),
      ownerTelegramChatId: ch.ownerTelegramChatId,
    },
    whatsapp: {
      configured: Boolean(ch.waPhoneNumberId && ch.waAccessToken && ch.waAppSecret),
      phoneNumberId: ch.waPhoneNumberId,
      hasAccessToken: Boolean(ch.waAccessToken),
      hasVerifyToken: Boolean(ch.waVerifyToken),
      hasAppSecret: Boolean(ch.waAppSecret),
    },
    gowa: {
      configured: Boolean(ch.gowaBaseUrl && ch.gowaWebhookSecret),
      baseUrl: ch.gowaBaseUrl,
      username: ch.gowaUsername,
      deviceId: ch.gowaDeviceId,
      hasPassword: Boolean(ch.gowaPassword),
      hasWebhookSecret: Boolean(ch.gowaWebhookSecret),
    },
    calcom: {
      configured: Boolean(cal.apiKey && (cal.eventTypeId || cal.eventTypesJson)),
      hasApiKey: Boolean(cal.apiKey),
      eventTypeId: cal.eventTypeId,
      eventTypesJson: cal.eventTypesJson,
      timeZone: cal.timeZone,
    },
    ownerEmail: ch.ownerEmail,
    ownerAlertChannels,
  }
}

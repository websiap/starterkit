// Shared types and input validation for SapaBot (safe on client and server).

export type LlmProvider = 'anthropic' | 'openai' | 'xai'
export type LlmProviderSetting = 'auto' | LlmProvider
export type FallbackProviderSetting = 'none' | LlmProvider
export type ModelTier = 'fast' | 'smart'
export type ModelOverride = 'auto' | ModelTier
export type BotTone = 'ramah' | 'profesional' | 'santai'
export type BotLanguage = 'id' | 'en'

export interface SapabotStatus {
  ok: true
  ready: boolean
  aiConfigured: boolean
  botName: string
  businessName: string
  botPaused: boolean
  monthSpentUsd: number
  monthlyBudgetUsd: number
  conversations: number
  openTickets: number
  leads: number
}

export interface AiPriceRow {
  model_id: string
  input_per_1m: number
  cached_per_1m: number
  output_per_1m: number
}

export interface ResolvedAiConfig {
  provider: LlmProviderSetting
  baseUrl: string
  apiKey: string
  fallbackProvider: FallbackProviderSetting
  fallbackBaseUrl: string
  fallbackApiKey: string
  modelFast: string
  modelSmart: string
  modelOverride: ModelOverride
  temperature: number
  gatewayToken: string
  monthlyBudgetUsd: number
  monthSpentUsd: number
  customPrices: AiPriceRow[]
}

export interface AgentBehaviorConfig {
  botName: string
  businessName: string
  businessContext: string
  tone: BotTone
  botLanguage: BotLanguage
  botPaused: boolean
  bufferSeconds: number
  maxChunks: number
  interChunkDelayMs: number
  escalationKeywords: string[]
  customInstructions: string
  systemPromptOverride: string
  disabledTools: string[]
}

export interface PlaygroundMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface PlaygroundInput {
  messages: PlaygroundMessage[]
}

export interface PlaygroundResult {
  reply: string
  provider: LlmProvider
  modelId: string
  tier: ModelTier
  downgradedByBudget: boolean
  failedOver: boolean
  usage: { input: number; cached: number; output: number }
  costUsd: number
  ms: number
}

export const MAX_PLAYGROUND_MESSAGES = 20
export const MAX_PLAYGROUND_CHARS = 4000

export function parsePlaygroundInput(body: unknown): PlaygroundInput | null {
  if (!body || typeof body !== 'object') return null
  const raw = (body as { messages?: unknown }).messages
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PLAYGROUND_MESSAGES) return null
  const messages: PlaygroundMessage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null
    const role = (item as { role?: unknown }).role
    const content = (item as { content?: unknown }).content
    if (role !== 'user' && role !== 'assistant') return null
    if (typeof content !== 'string') return null
    const trimmed = content.trim()
    if (!trimmed || trimmed.length > MAX_PLAYGROUND_CHARS) return null
    messages.push({ role, content: trimmed })
  }
  if (messages[messages.length - 1]?.role !== 'user') return null
  return { messages }
}

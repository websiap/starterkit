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

// --- Knowledge Base & Catalog ------------------------------------------------

export const SEMANTIC_DIMENSIONS = 256
export const MAX_KB_TITLE_CHARS = 200
export const MAX_KB_CONTENT_CHARS = 25_000

export type KbSourceType = 'manual' | 'web' | 'flywheel'

export interface KbDoc {
  id: string
  title: string
  content: string
  source_type: KbSourceType
  source_url: string | null
  updated_at: number
  chunk_count?: number
}

export interface KbDocInput {
  id?: string
  title: string
  content: string
  sourceType?: KbSourceType
  sourceUrl?: string | null
}

export interface KbSearchHit {
  chunkId: number
  docId: string
  docTitle: string
  heading: string
  content: string
  score: number
}

export interface SemanticStatus {
  enabled: boolean
  bindingsReady: boolean
  totalChunks: number
  indexedChunks: number
  pendingDeletes: number
}

export function parseKbDocInput(body: unknown): KbDocInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.title !== 'string' || typeof b.content !== 'string') return null
  const title = b.title.trim()
  const content = b.content.trim()
  if (!title || title.length > MAX_KB_TITLE_CHARS) return null
  if (!content || content.length > MAX_KB_CONTENT_CHARS) return null
  const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 100) : undefined
  const sourceType = b.sourceType === 'web' || b.sourceType === 'flywheel' ? b.sourceType : 'manual'
  const sourceUrl = typeof b.sourceUrl === 'string' && b.sourceUrl.trim() ? b.sourceUrl.trim().slice(0, 500) : null
  return { id, title, content, sourceType, sourceUrl }
}

export interface CatalogItem {
  id: string
  sku: string | null
  name: string
  description: string
  price: number
  currency: string
  active: boolean
  updated_at: number
}

export interface CatalogItemInput {
  id?: string
  sku?: string | null
  name: string
  description: string
  price: number
  currency?: string
  active?: boolean
}

export function parseCatalogItemInput(body: unknown): CatalogItemInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.name !== 'string') return null
  const name = b.name.trim()
  if (!name || name.length > 160) return null
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 2000) : ''
  const sku = typeof b.sku === 'string' && b.sku.trim() ? b.sku.trim().slice(0, 64) : null
  const price = typeof b.price === 'number' ? b.price : Number(b.price ?? 0)
  if (!Number.isFinite(price) || price < 0 || price > 1_000_000_000_000) return null
  const currency = typeof b.currency === 'string' && b.currency.trim() ? b.currency.trim().toUpperCase().slice(0, 8) : 'IDR'
  const active = b.active === undefined ? true : Boolean(b.active)
  const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 100) : undefined
  return { id, sku, name, description, price: Math.round(price), currency, active }
}


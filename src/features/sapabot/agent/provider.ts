// Provider resolution, tier auto-selection, and endpoint mapping for SapaBot.
// Adapted in spirit from santmun/forja (MIT).
import { budgetReached, budgetStopsAi } from '../pricing'
import type { LlmProvider, ModelTier, ResolvedAiConfig } from '../contract'

export interface ResolvedEndpoint {
  provider: LlmProvider
  baseUrl: string
  apiKey: string
  modelId: string
  gatewayToken?: string
  supportsPromptCache: boolean
}

export const DEFAULT_BASE_URLS: Record<LlmProvider, string> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  xai: 'https://api.x.ai/v1',
}

export const DEFAULT_MODELS: Record<LlmProvider, Record<ModelTier, string>> = {
  anthropic: {
    fast: 'claude-haiku-4-5-20251001',
    smart: 'claude-sonnet-4-6',
  },
  openai: {
    fast: 'gpt-6-luna',
    smart: 'gpt-6-sol',
  },
  xai: {
    fast: 'grok-4.3',
    smart: 'grok-4.7',
  },
}

const RETIRING_OPENAI_MODEL = /^(?:gpt-4o(?:-mini)?|gpt-4\.1(?:-mini)?)(?:-\d{4}-\d{2}-\d{2})?$/
export const OPENAI_RETIREMENT_DATE = '14 Januari 2027'

/** True only when a request goes to OpenAI's official API (`https://api.openai.com`), not a custom proxy/base URL. */
function usesOfficialOpenAi(provider: string, baseUrl: string, modelId: string): boolean {
  const url = baseUrl.trim()
  if (url) {
    try {
      return new URL(url).origin === 'https://api.openai.com'
    } catch {
      return false
    }
  }
  return provider === 'openai' || (provider === 'auto' && /^gpt-/i.test(modelId))
}

/**
 * Plain-Indonesian warning for saved OpenAI model names that shut down on 14 Januari 2027
 * (`https://developers.openai.com/api/docs/deprecations.md`). Only fires for OpenAI's official address.
 */
export function retiringOpenAiModel(
  modelId: string,
  provider: string,
  baseUrl: string,
  tier?: ModelTier,
): { model: string; date: string; message: string } | null {
  const model = modelId.trim()
  if (!model || !RETIRING_OPENAI_MODEL.test(model.toLowerCase())) return null
  if (!usesOfficialOpenAi(provider, baseUrl, model)) return null
  const replacement = tier === 'fast' ? DEFAULT_MODELS.openai.fast : tier === 'smart' ? DEFAULT_MODELS.openai.smart : `${DEFAULT_MODELS.openai.fast} atau ${DEFAULT_MODELS.openai.smart}`
  return {
    model,
    date: OPENAI_RETIREMENT_DATE,
    message: `Model "${model}" berhenti pada ${OPENAI_RETIREMENT_DATE}. Kosongkan isian ini untuk memakai model bawaan (${replacement}).`,
  }
}

export const FRUSTRATION_KEYWORDS: Record<string, string[]> = {
  id: [
    'tidak bisa',
    'ga bisa',
    'gak bisa',
    'nggak bisa',
    'rusak',
    'error',
    'parah',
    'kecewa',
    'kesal',
    'bohong',
    'penipu',
    'sampah',
    'lama banget',
    'tidak membantu',
    'ga membantu',
  ],
  en: [
    "doesn't work",
    'doesnt work',
    'broken',
    'nothing works',
    'useless',
    'garbage',
    'frustrating',
    'ridiculous',
    'scam',
  ],
}

export interface TierSelectionContext {
  toolCallsInLast2Turns: number
  lastUserText: string
  botLanguage: string
  hasImage: boolean
  imageRetryCount: number
  lastSearchKbScore: number
}

/** Auto-upgrade from `fast` to `smart` when the turn looks hard or the customer is frustrated. */
export function selectTier(ctx: TierSelectionContext): ModelTier {
  if (ctx.toolCallsInLast2Turns > 3) return 'smart'
  if (ctx.hasImage && ctx.imageRetryCount > 0) return 'smart'
  if (ctx.lastSearchKbScore < 0.5) return 'smart'

  const lower = ctx.lastUserText.toLowerCase()
  const keywords = [
    ...(FRUSTRATION_KEYWORDS[ctx.botLanguage] ?? []),
    ...(ctx.botLanguage !== 'en' ? FRUSTRATION_KEYWORDS.en : []),
  ]
  if (keywords.some(k => lower.includes(k))) return 'smart'

  return 'fast'
}

/** Infer provider when `provider === 'auto'`. */
export function inferProvider(cfg: Pick<ResolvedAiConfig, 'provider' | 'baseUrl' | 'modelFast' | 'modelSmart'>): LlmProvider {
  if (cfg.provider !== 'auto') return cfg.provider
  const model = (cfg.modelFast || cfg.modelSmart).trim().toLowerCase()
  if (/^claude/.test(model)) return 'anthropic'
  if (/^grok/.test(model)) return 'xai'
  if (/^(gpt|o\d)/.test(model)) return 'openai'
  const url = cfg.baseUrl.toLowerCase()
  if (url.includes('anthropic')) return 'anthropic'
  if (url.includes('x.ai')) return 'xai'
  if (url) return 'openai' // custom OpenAI-compatible endpoint
  return 'openai'
}

/** Null when there is no AI to ask: no key, or the budget stops it. */
export function resolvePrimaryEndpoint(cfg: ResolvedAiConfig, tier: ModelTier): ResolvedEndpoint | null {
  const apiKey = cfg.apiKey.trim()
  if (!apiKey || budgetStopsAi(cfg)) return null
  const provider = inferProvider(cfg)
  const baseUrl = (cfg.baseUrl.trim() || DEFAULT_BASE_URLS[provider]).replace(/\/+$/, '')
  const modelId = (tier === 'smart' ? cfg.modelSmart.trim() : cfg.modelFast.trim()) || DEFAULT_MODELS[provider][tier]
  return {
    provider,
    baseUrl,
    apiKey,
    modelId,
    gatewayToken: cfg.gatewayToken.trim() || undefined,
    supportsPromptCache: provider === 'anthropic',
  }
}

/** Why there is no AI to ask, for staff. */
export function noAiMessage(cfg: ResolvedAiConfig): string {
  return cfg.apiKey.trim()
    ? 'Batas biaya AI bulan ini sudah tercapai, jadi AI dihentikan. Pemilik bisa menaikkan batasnya di Biaya AI.'
    : 'Kunci API penyedia AI belum diisi. Pemilik bisa mengisinya di Agen Saya, bagian Koneksi AI.'
}

/** Why analysis, improvements, and the follow-up may not ask the AI, or null. The limit stops them in both choices. */
export function backgroundRefusal(cfg: ResolvedAiConfig): string | null {
  if (!cfg.apiKey.trim()) return noAiMessage(cfg)
  return budgetReached(cfg)
    ? 'Batas biaya AI bulan ini sudah tercapai, jadi analisis, pencarian perbaikan, dan tindak lanjut otomatis berhenti. Pemilik bisa menaikkan batasnya di Biaya AI.'
    : null
}

/** Null without a backup. What is still stored for one that was set to "Tidak ada" is not used. */
export function resolveFallbackEndpoint(cfg: ResolvedAiConfig, tier: ModelTier): ResolvedEndpoint | null {
  if (cfg.fallbackProvider === 'none') return null
  const apiKey = cfg.fallbackApiKey.trim()
  if (!apiKey) return null
  const provider = cfg.fallbackProvider
  const baseUrl = (cfg.fallbackBaseUrl.trim() || DEFAULT_BASE_URLS[provider]).replace(/\/+$/, '')
  const modelId = DEFAULT_MODELS[provider][tier]
  return {
    provider,
    baseUrl,
    apiKey,
    modelId,
    gatewayToken: cfg.gatewayToken.trim() || undefined,
    supportsPromptCache: provider === 'anthropic',
  }
}

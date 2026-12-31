// Pure helpers for AI model defaults, Chat Completions/Messages compatibility,
// OpenAI deprecation warnings, and plain-Indonesian model error formatting.

export const AI_DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-6-luna',
  anthropic: 'claude-haiku-4-5-20251001',
  openrouter: 'openai/gpt-6-luna',
}

export const OPENAI_DEPRECATED_CUTOFF_ID = '14 Januari 2027'

/** OpenAI models listed on developers.openai.com/api/docs/deprecations.md shutting down on 2027-01-14. */
export const DEPRECATED_OPENAI_MODELS: ReadonlySet<string> = new Set([
  'gpt-4o',
  'gpt-4o-2024-08-06',
  'gpt-4o-2024-11-20',
  'gpt-4o-mini',
  'gpt-4o-mini-2024-07-18',
  'gpt-4.1',
  'gpt-4.1-2025-04-14',
  'gpt-4.1-mini',
  'gpt-4.1-mini-2025-04-14',
])

const GPT_6_LUNA_OR_SOL_RE = /^gpt-6-(?:luna|sol)(?:$|-)/
const GPT_6_OTHER_RE = /^gpt-6(?:[.-]|$)/
const CLAUDE_NO_TEMPERATURE_RE = /^claude-(?:(?:opus|sonnet|haiku|fable|mythos)-(?:4[.-](?:[7-9]|\d{2,})|(?:[5-9]|\d{2,})(?:[.-]\d+)*)|mythos-preview)(?:-\d{8}|-latest)?$/
const GROK_4_3_RE = /^grok-4\.3(?:$|-)/
const GROK_4_5_PLUS_RE = /^grok-4\.[5-9](?:$|-)/

/** Bare model name without routing prefixes (e.g. "openrouter/openai/gpt-6-sol" → "gpt-6-sol"). */
export function bareModelName(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase()
  const slash = trimmed.lastIndexOf('/')
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed
}

export type ChatCompletionCompat = {
  omitTemperature: boolean
  useMaxCompletionTokens: boolean
  reasoningEffort?: 'none' | 'low'
  minMaxTokens?: number
}

/**
 * Determine Chat Completions option overrides strictly by bare model name (ignoring routing prefixes).
 * Every other model (and unknown models on custom base URLs) keeps the legacy payload unchanged.
 * The model ID sent in the request stays exactly as typed.
 */
export function getChatCompletionCompat(model: string): ChatCompletionCompat {
  const id = bareModelName(model)
  if (GPT_6_LUNA_OR_SOL_RE.test(id)) {
    return { omitTemperature: true, useMaxCompletionTokens: true, reasoningEffort: 'none' }
  }
  if (GPT_6_OTHER_RE.test(id)) {
    return { omitTemperature: true, useMaxCompletionTokens: true, minMaxTokens: 1024 }
  }
  if (CLAUDE_NO_TEMPERATURE_RE.test(id)) {
    return { omitTemperature: true, useMaxCompletionTokens: false }
  }
  if (GROK_4_3_RE.test(id)) {
    return { omitTemperature: false, useMaxCompletionTokens: true, reasoningEffort: 'none' }
  }
  if (GROK_4_5_PLUS_RE.test(id)) {
    return { omitTemperature: false, useMaxCompletionTokens: true, reasoningEffort: 'low' }
  }
  return { omitTemperature: false, useMaxCompletionTokens: false }
}

/** Return true for Claude models that reject `temperature` on API version 2023-06-01 (4.7+, 5+, Mythos Preview). */
export function omitsAnthropicTemperature(model: string): boolean {
  return CLAUDE_NO_TEMPERATURE_RE.test(bareModelName(model))
}

/** Warn in plain Indonesian when a user saved an OpenAI model name that stops on 2027-01-14. */
export function getDeprecatedOpenAiModelWarning(model: string): string | null {
  const id = model.trim()
  if (!id || !DEPRECATED_OPENAI_MODELS.has(id.toLowerCase())) return null
  return `Jika koneksi memakai alamat resmi OpenAI, model ${id} berhenti pada ${OPENAI_DEPRECATED_CUTOFF_ID}. Kosongkan kolom Model agar memakai default (${AI_DEFAULT_MODELS.openai}), atau ganti dengan model aktif lainnya.`
}

/** Build the OpenAI-compatible /chat/completions request body with per-model parameter compatibility. */
export function buildChatCompletionPayload(opts: {
  model: string
  messages: { role: string; content: string }[]
  temperature: number
  maxTokens: number
  jsonMode?: boolean
  provider: string
}): Record<string, unknown> {
  const compat = getChatCompletionCompat(opts.model)
  const tokenLimit = Math.max(opts.maxTokens, compat.minMaxTokens ?? 0)
  const payload: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
  }
  if (!compat.omitTemperature) payload.temperature = opts.temperature
  if (compat.useMaxCompletionTokens) payload.max_completion_tokens = tokenLimit
  else payload.max_tokens = tokenLimit
  if (compat.reasoningEffort) payload.reasoning_effort = compat.reasoningEffort
  if (opts.jsonMode && opts.provider === 'openai') {
    payload.response_format = { type: 'json_object' }
  }
  return payload
}

/** Build the Anthropic /v1/messages request body, omitting temperature only for models that reject it. */
export function buildAnthropicPayload(opts: {
  model: string
  systemPrompt?: string
  prompt: string
  temperature: number
  maxTokens: number
}): Record<string, unknown> {
  return {
    model: opts.model,
    max_tokens: opts.maxTokens,
    ...(omitsAnthropicTemperature(opts.model) ? {} : { temperature: opts.temperature }),
    ...(opts.systemPrompt ? { system: opts.systemPrompt } : {}),
    messages: [{ role: 'user', content: opts.prompt }],
  }
}

export function isModelNotFoundError(
  status: number,
  apiMessage: string | undefined,
  apiCode?: string,
  apiType?: string,
): boolean {
  if (apiCode === 'model_not_found') return true
  if (status === 404 && apiType === 'not_found_error') return true
  const msg = (apiMessage ?? '').toLowerCase()
  if (status === 404 && msg.includes('model')) return true
  if (msg.includes('model') && /(not found|does not exist|has been retired|has been deprecated|shut down|no longer available)/.test(msg)) {
    return true
  }
  return false
}

/** Return a plain Indonesian error when a model is missing/retired, or the provider error otherwise. */
export function formatAiApiError(opts: {
  provider: string
  status: number
  model: string
  defaultModel: string
  apiMessage?: string
  apiCode?: string
  apiType?: string
  isCustomBase?: boolean
}): string {
  if (isModelNotFoundError(opts.status, opts.apiMessage, opts.apiCode, opts.apiType)) {
    if (opts.isCustomBase) {
      return `Model "${opts.model}" tidak ditemukan di server AI Anda (${opts.status}). Periksa nama model di langkah ini atau kosongkan kolom Model agar memakai default (${opts.defaultModel}).`
    }
    return `Model "${opts.model}" tidak tersedia atau sudah dihentikan (${opts.status}). Kosongkan kolom Model di langkah ini agar memakai default (${opts.defaultModel}), atau ganti dengan model aktif lainnya.`
  }
  const label = opts.provider === 'anthropic' ? 'Anthropic' : 'AI API'
  return `${label} gagal (${opts.status}): ${opts.apiMessage ?? 'unknown error'}`
}

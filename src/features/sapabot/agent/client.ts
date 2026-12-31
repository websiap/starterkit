// Lightweight multi-provider LLM client (native fetch, no external SDK).
// Supports OpenAI/xAI/OpenAI-compatible Chat Completions and Anthropic Messages API (with prompt caching).
import type { AiCall, LlmProvider } from '../contract'
import { bareModelName } from '../pricing'
import type { ResolvedEndpoint } from './provider'

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface CompletionRequest {
  system: string[]
  messages: ChatMessage[]
  tools?: ToolDefinition[]
  temperature?: number
  maxTokens?: number
}

export interface CompletionResult {
  content: string
  toolCalls: ToolCall[]
  usage: { input: number; cached: number; output: number }
  provider: LlmProvider
  modelId: string
}

export interface FailoverCompletionResult extends CompletionResult {
  failedOver: boolean
}

export class ProviderError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ProviderError'
    this.status = status
  }
}

export interface CallOptions {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  /** Hears of every request whose use of tokens the provider told, also one that failed: it is charged all the same. */
  onUsage?: (call: AiCall) => void
}

function gatewayHeaders(token?: string): Record<string, string> {
  return token ? { 'cf-aig-authorization': `Bearer ${token}` } : {}
}

type Usage = AiCall['usage']
interface OpenAiUsage { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }
interface AnthropicUsage { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number }

const openAiUsage = (usage?: OpenAiUsage): Usage => ({
  input: usage?.prompt_tokens ?? 0,
  cached: usage?.prompt_tokens_details?.cached_tokens ?? 0,
  output: usage?.completion_tokens ?? 0,
})
const anthropicUsage = (usage?: AnthropicUsage): Usage => {
  const cached = usage?.cache_read_input_tokens ?? 0
  return { input: (usage?.input_tokens ?? 0) + cached + (usage?.cache_creation_input_tokens ?? 0), cached, output: usage?.output_tokens ?? 0 }
}

/** The body of an answer. Reports its tokens before anything can fail on what else is in it. */
async function readAnswer<U>(endpoint: ResolvedEndpoint, res: Response, usageOf: (usage?: U) => Usage, onUsage: CallOptions['onUsage']): Promise<unknown> {
  const text = await res.text()
  let data: { usage?: U } | null = null
  try { data = JSON.parse(text) as { usage?: U } | null } catch { /* not JSON: refused below */ }
  const usage = usageOf(data?.usage ?? undefined)
  if (usage.input + usage.output > 0) onUsage?.({ model: endpoint.modelId, usage })
  if (!res.ok || !data) throw new ProviderError(`${endpoint.provider} HTTP ${res.status}${text ? `: ${text.slice(0, 300)}` : ''}`, res.status)
  return data
}

export interface ModelRequestOptions {
  /** Use `max_completion_tokens` instead of deprecated `max_tokens` on Chat Completions. */
  useMaxCompletionTokens: boolean
  /** Omit `temperature` when the model rejects it or docs do not confirm support. */
  omitTemperature: boolean
  /** `reasoning_effort` value to send on Chat Completions, when required or recommended. */
  reasoningEffort?: 'none' | 'low'
  /** Minimum token limit when thinking shares the output budget (`max_tokens` / `max_completion_tokens`). */
  minMaxTokens?: number
}

const DEFAULT_REQUEST_OPTIONS: ModelRequestOptions = {
  useMaxCompletionTokens: false,
  omitTemperature: false,
}

/**
 * Per-model request compatibility matched by bare model ID only (ignoring routing prefixes like
 * `openai/` or `openrouter/openai/`), so custom OpenAI-compatible base URLs with unknown models
 * keep the exact legacy request shape. The full `modelId` is still sent as typed.
 */
export function modelRequestOptions(provider: LlmProvider, modelId: string): ModelRequestOptions {
  const id = bareModelName(modelId)
  // Claude 4.7+ (4.7, 4.8, 5, 5.5, 5.6, ...) and Fable reject temperature/top_p/top_k and enable
  // adaptive thinking by default (thinking shares `max_tokens`). Keep present 4.5/4.6 defaults unchanged.
  // Applies on both Anthropic's native API and OpenAI-compatible gateways (e.g. `anthropic/claude-haiku-5.5`).
  const strictClaude = /^claude-(?:(?:opus|sonnet)-4[.-](?:[7-9]|\d{2})|(?:opus|sonnet|haiku)-[5-9]|fable-)/.test(id)
  if (strictClaude) {
    return { useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 }
  }
  if (provider === 'anthropic') return DEFAULT_REQUEST_OPTIONS
  // OpenAI GPT-6 Luna & Sol: Chat Completions supports function calling ONLY with `reasoning_effort: "none"`.
  // `max_tokens` is deprecated/rejected by reasoning models; use `max_completion_tokens`.
  // Omit `temperature` because model pages do not confirm custom temperature with `reasoning_effort: "none"`.
  if (/^gpt-6-(?:luna|sol)(?:$|-)/.test(id)) {
    return { useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' }
  }
  // Other GPT-6 models (e.g. gpt-6.1-terra, gpt-6.1-sol, gpt-6.2-sol, gpt-6-astra): do NOT force "none"
  // (some reject it with HTTP 400); still use `max_completion_tokens`, omit `temperature`, and give thinking room.
  if (/^gpt-6(?:[.-]|$)/.test(id)) {
    return { useMaxCompletionTokens: true, omitTemperature: true, minMaxTokens: 1024 }
  }
  // xAI Grok 4.3: supports `reasoning_effort: "none"` (disables reasoning).
  if (/^grok-4\.3(?:$|-)/.test(id)) {
    return { useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'none' }
  }
  // xAI Grok 4.5/4.6/4.7+: reasoning cannot be disabled ("none" returns 400); use "low" for chat latency.
  // Note: on xAI, `max_completion_tokens` caps visible output only, not reasoning tokens.
  if (/^grok-4\.[5-9](?:$|-)/.test(id)) {
    return { useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'low' }
  }
  return DEFAULT_REQUEST_OPTIONS
}

async function completeOpenAiCompatible(
  endpoint: ResolvedEndpoint,
  req: CompletionRequest,
  { signal, fetchImpl = fetch, onUsage }: CallOptions,
): Promise<CompletionResult> {
  const compat = modelRequestOptions(endpoint.provider, endpoint.modelId)
  const messages: ChatMessage[] = [
    ...req.system.filter(Boolean).map(content => ({ role: 'system' as const, content })),
    ...req.messages,
  ]
  const tokenLimit = req.maxTokens !== undefined
    ? Math.max(req.maxTokens, compat.minMaxTokens ?? 0)
    : undefined
  const body: Record<string, unknown> = {
    model: endpoint.modelId,
    messages,
    ...(req.tools && req.tools.length > 0 ? { tools: req.tools } : {}),
    ...(compat.reasoningEffort ? { reasoning_effort: compat.reasoningEffort } : {}),
    ...(req.temperature !== undefined && !compat.omitTemperature ? { temperature: req.temperature } : {}),
    ...(tokenLimit !== undefined
      ? compat.useMaxCompletionTokens
        ? { max_completion_tokens: tokenLimit }
        : { max_tokens: tokenLimit }
      : {}),
  }

  const res = await fetchImpl(`${endpoint.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${endpoint.apiKey}`,
      ...gatewayHeaders(endpoint.gatewayToken),
    },
    body: JSON.stringify(body),
    signal,
  })
  const data = (await readAnswer(endpoint, res, openAiUsage, onUsage)) as {
    choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]
    usage?: OpenAiUsage
    error?: { message?: string }
  }
  if (data.error) throw new ProviderError(data.error.message ?? `${endpoint.provider} error`)

  const msg = data.choices?.[0]?.message
  return {
    content: msg?.content ?? '',
    toolCalls: msg?.tool_calls ?? [],
    usage: openAiUsage(data.usage),
    provider: endpoint.provider,
    modelId: endpoint.modelId,
  }
}

async function completeAnthropic(
  endpoint: ResolvedEndpoint,
  req: CompletionRequest,
  { signal, fetchImpl = fetch, onUsage }: CallOptions,
): Promise<CompletionResult> {
  // First system block gets ephemeral cache_control; subsequent blocks (e.g. per-customer memory) stay uncached.
  const systemBlocks = req.system
    .filter(Boolean)
    .map((text, idx) => ({
      type: 'text',
      text,
      ...(idx === 0 && endpoint.supportsPromptCache ? { cache_control: { type: 'ephemeral' } } : {}),
    }))

  const anthropicMessages: { role: 'user' | 'assistant'; content: unknown }[] = []
  for (const m of req.messages) {
    if (m.role === 'system') continue
    if (m.role === 'tool') {
      anthropicMessages.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }],
      })
      continue
    }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const blocks: unknown[] = []
      if (m.content) blocks.push({ type: 'text', text: m.content })
      for (const tc of m.tool_calls) {
        let input: unknown = {}
        try {
          input = JSON.parse(tc.function.arguments || '{}')
        } catch {
          input = {}
        }
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input })
      }
      anthropicMessages.push({ role: 'assistant', content: blocks })
      continue
    }
    anthropicMessages.push({ role: m.role, content: m.content ?? '' })
  }

  const tools = req.tools?.map(t => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }))

  const compat = modelRequestOptions(endpoint.provider, endpoint.modelId)
  const body: Record<string, unknown> = {
    model: endpoint.modelId,
    max_tokens: Math.max(req.maxTokens ?? 1024, compat.minMaxTokens ?? 0),
    ...(systemBlocks.length > 0 ? { system: systemBlocks } : {}),
    messages: anthropicMessages,
    ...(tools && tools.length > 0 ? { tools } : {}),
    ...(req.temperature !== undefined && !compat.omitTemperature ? { temperature: req.temperature } : {}),
  }

  const url = endpoint.baseUrl.endsWith('/v1') ? `${endpoint.baseUrl}/messages` : `${endpoint.baseUrl}/v1/messages`
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': endpoint.apiKey,
      'anthropic-version': '2023-06-01',
      ...gatewayHeaders(endpoint.gatewayToken),
    },
    body: JSON.stringify(body),
    signal,
  })
  const data = (await readAnswer(endpoint, res, anthropicUsage, onUsage)) as {
    content?: Array<
      | { type: 'text'; text: string }
      | { type: 'tool_use'; id: string; name: string; input: unknown }
    >
    usage?: AnthropicUsage
    error?: { message?: string }
  }
  if (data.error) throw new ProviderError(data.error.message ?? 'anthropic error')

  const texts: string[] = []
  const toolCalls: ToolCall[] = []
  for (const block of data.content ?? []) {
    if (block.type === 'text') texts.push(block.text)
    else if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id,
        type: 'function',
        function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) },
      })
    }
  }

  return {
    content: texts.join(''),
    toolCalls,
    usage: anthropicUsage(data.usage),
    provider: 'anthropic',
    modelId: endpoint.modelId,
  }
}

export async function complete(
  endpoint: ResolvedEndpoint,
  req: CompletionRequest,
  opts: CallOptions = {},
): Promise<CompletionResult> {
  if (endpoint.provider === 'anthropic') {
    return await completeAnthropic(endpoint, req, opts)
  }
  return await completeOpenAiCompatible(endpoint, req, opts)
}

export interface FailoverOptions extends CallOptions {
  /** Delay before retrying primary / fallback (set 0 in tests). */
  retryDelayMs?: number
}

const sleep = (ms: number) => (ms > 0 ? new Promise<void>(r => setTimeout(r, ms)) : Promise.resolve())

/**
 * Run a completion against `primary`; on failure, retry primary once after a short jittered delay,
 * then fall back to `fallback` (if configured) with one retry.
 */
export async function completeWithFailover(
  primary: ResolvedEndpoint,
  fallback: ResolvedEndpoint | null,
  req: CompletionRequest,
  opts: FailoverOptions = {},
): Promise<FailoverCompletionResult> {
  const baseDelay = opts.retryDelayMs ?? 1500
  const jitter = () => (baseDelay > 0 ? baseDelay + Math.floor(Math.random() * 500) : 0)

  let lastError: unknown
  try {
    const res = await complete(primary, req, opts)
    return { ...res, failedOver: false }
  } catch (err) {
    lastError = err
  }

  await sleep(jitter())
  try {
    const res = await complete(primary, req, opts)
    return { ...res, failedOver: false }
  } catch (err) {
    lastError = err
  }

  if (!fallback) throw lastError

  try {
    const res = await complete(fallback, req, opts)
    return { ...res, failedOver: true }
  } catch (err) {
    lastError = err
  }

  await sleep(jitter())
  const res = await complete(fallback, req, opts)
  return { ...res, failedOver: true }
}

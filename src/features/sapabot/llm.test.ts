import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { complete, completeWithFailover, modelRequestOptions } from './agent/client'
import { buildSystemPrompt } from './agent/prompt'
import { DEFAULT_MODELS, inferProvider, resolveFallbackEndpoint, resolvePrimaryEndpoint, retiringOpenAiModel, selectTier, type ResolvedEndpoint } from './agent/provider'
import { applyBudgetGuard, bareModelName, costOfUsage, ratesForModel } from './pricing'
import { parsePlaygroundInput, type ResolvedAiConfig } from './contract'

function baseAiCfg(overrides: Partial<ResolvedAiConfig> = {}): ResolvedAiConfig {
  return {
    provider: 'auto',
    baseUrl: '',
    apiKey: 'sk-test-primary',
    fallbackProvider: 'none',
    fallbackBaseUrl: '',
    fallbackApiKey: '',
    modelFast: '',
    modelSmart: '',
    modelOverride: 'auto',
    temperature: 0.4,
    gatewayToken: '',
    monthlyBudgetUsd: 0,
    monthSpentUsd: 0,
    overBudget: 'economy',
    customPrices: [],
    ...overrides,
  }
}

describe('sapabot pricing & budget guard', () => {
  it('computes token cost with cached input discount and custom price override', () => {
    const cost = costOfUsage('claude-haiku-4-5-20251001', { input: 1_000_000, cached: 500_000, output: 100_000 })
    // 500k uncached * $1.0 + 500k cached * $0.1 + 100k output * $5.0 = 0.5 + 0.05 + 0.5 = 1.05
    expect(cost).toBeCloseTo(1.05, 6)

    const custom = costOfUsage(
      'my-custom-model',
      { input: 1_000_000, cached: 0, output: 1_000_000 },
      [{ model_id: 'my-custom-model', input_per_1m: 2, cached_per_1m: 0.5, output_per_1m: 6 }],
    )
    expect(custom).toBeCloseTo(8, 6)
  })

  it('downgrades smart to fast when monthly budget is reached', () => {
    expect(applyBudgetGuard('smart', 10, 10)).toEqual({ tier: 'fast', downgraded: true })
    expect(applyBudgetGuard('fast', 15, 10)).toEqual({ tier: 'fast', downgraded: false })
    expect(applyBudgetGuard('smart', 15, 0)).toEqual({ tier: 'smart', downgraded: false })
  })
})

describe('sapabot provider resolution & tier selection', () => {
  it('infers provider from model name or base URL', () => {
    expect(inferProvider(baseAiCfg({ modelFast: 'claude-haiku-4-5-20251001' }))).toBe('anthropic')
    expect(inferProvider(baseAiCfg({ modelFast: 'grok-4-fast-non-reasoning' }))).toBe('xai')
    expect(inferProvider(baseAiCfg({ modelFast: 'gpt-4o-mini' }))).toBe('openai')
    expect(inferProvider(baseAiCfg({ baseUrl: 'https://api.anthropic.com' }))).toBe('anthropic')
    expect(inferProvider(baseAiCfg({ baseUrl: 'https://my-proxy.example.com/v1' }))).toBe('openai')
    // Prefixed names with a custom OpenAI-compatible address stay on the OpenAI-compatible road.
    for (const modelFast of ['openai/gpt-6-luna', 'cx/gpt-6-luna', 'cx/gpt-6.2-sol', 'openrouter/openai/gpt-6-sol', 'anthropic/claude-haiku-5.5', 'x-ai/grok-4.7']) {
      expect(inferProvider(baseAiCfg({ baseUrl: 'https://openrouter.ai/api/v1', modelFast }))).toBe('openai')
    }
  })

  it('auto-upgrades to smart tier on Indonesian frustration keywords or hard turns', () => {
    expect(
      selectTier({
        toolCallsInLast2Turns: 0,
        lastUserText: 'Halo kak, buka jam berapa?',
        botLanguage: 'id',
        hasImage: false,
        imageRetryCount: 0,
        lastSearchKbScore: 0.9,
      }),
    ).toBe('fast')

    expect(
      selectTier({
        toolCallsInLast2Turns: 0,
        lastUserText: 'Kenapa ini ga bisa dipakai terus, kecewa banget!',
        botLanguage: 'id',
        hasImage: false,
        imageRetryCount: 0,
        lastSearchKbScore: 0.9,
      }),
    ).toBe('smart')

    expect(
      selectTier({
        toolCallsInLast2Turns: 4,
        lastUserText: 'oke',
        botLanguage: 'id',
        hasImage: false,
        imageRetryCount: 0,
        lastSearchKbScore: 0.9,
      }),
    ).toBe('smart')
  })

  it('resolves primary and fallback endpoints cleanly', () => {
    const cfg = baseAiCfg({
      provider: 'anthropic',
      fallbackProvider: 'openai',
      fallbackApiKey: 'sk-fallback',
    })
    const primary = resolvePrimaryEndpoint(cfg, 'fast')
    const fallback = resolveFallbackEndpoint(cfg, 'fast')
    expect(primary?.provider).toBe('anthropic')
    expect(primary?.supportsPromptCache).toBe(true)
    expect(fallback?.provider).toBe('openai')
    expect(fallback?.modelId).toBe('gpt-6-luna')
    expect(resolveFallbackEndpoint(cfg, 'smart')?.modelId).toBe('gpt-6-sol')
    expect(DEFAULT_MODELS.xai).toEqual({ fast: 'grok-4.3', smart: 'grok-4.7' })
    expect(DEFAULT_MODELS.anthropic).toEqual({ fast: 'claude-haiku-4-5-20251001', smart: 'claude-sonnet-4-6' })
  })

  it('prices new and legacy models safely without false prefix matches', () => {
    expect(ratesForModel('gpt-6-luna')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('gpt-6-sol')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.2, outputPer1M: 10.0 })
    expect(ratesForModel('gpt-6.1-terra')).toEqual({ inputPer1M: 1.0, cachedPer1M: 0.05, outputPer1M: 5.0 })
    expect(ratesForModel('grok-4.3')).toEqual({ inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 })
    expect(ratesForModel('grok-4.7')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 6.0 })
    expect(ratesForModel('grok-4.7-latest')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 6.0 })
    expect(ratesForModel('grok-4.20-0309-non-reasoning')).toEqual({ inputPer1M: 1.25, cachedPer1M: 0.2, outputPer1M: 2.5 })
    expect(ratesForModel('claude-haiku-5-5')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('claude-sonnet-5-6')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 })
    expect(ratesForModel('claude-opus-5-6')).toEqual({ inputPer1M: 4.0, cachedPer1M: 0.2, outputPer1M: 20.0 })
    // Legacy rates kept for historical usage and dated snapshots.
    expect(ratesForModel('gpt-4o-mini')).toEqual({ inputPer1M: 0.15, cachedPer1M: 0.075, outputPer1M: 0.6 })
    expect(ratesForModel('gpt-4o-mini-2024-07-18')).toEqual({ inputPer1M: 0.15, cachedPer1M: 0.075, outputPer1M: 0.6 })
    expect(ratesForModel('gpt-4o')).toEqual({ inputPer1M: 2.5, cachedPer1M: 1.25, outputPer1M: 10.0 })
    expect(ratesForModel('grok-4-fast-non-reasoning')).toEqual({ inputPer1M: 0.2, cachedPer1M: 0.05, outputPer1M: 0.5 })
    expect(ratesForModel('grok-4')).toEqual({ inputPer1M: 3.0, cachedPer1M: 0.75, outputPer1M: 15.0 })
    // Unknown model sharing a prefix without `-` must NOT match `grok-4`.
    expect(ratesForModel('grok-4.9')).toEqual({ inputPer1M: 0.5, cachedPer1M: 0.1, outputPer1M: 1.5 })
  })

  it('resolves rates for prefixed model names: custom full name, then full name, then bare name', () => {
    expect(bareModelName('  OpenRouter/OpenAI/GPT-6-Sol ')).toBe('gpt-6-sol')
    expect(bareModelName('anthropic/claude-haiku-5.5')).toBe('claude-haiku-5.5')
    expect(bareModelName('gpt-6-luna')).toBe('gpt-6-luna')

    expect(ratesForModel('openai/gpt-6-luna')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('cx/gpt-6-luna')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('cx/gpt-6.2-sol')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.1, outputPer1M: 10.0 })
    expect(ratesForModel('openrouter/openai/gpt-6-sol')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.2, outputPer1M: 10.0 })
    expect(ratesForModel('anthropic/claude-haiku-5-5')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('x-ai/grok-4.7')).toEqual({ inputPer1M: 2.0, cachedPer1M: 0.5, outputPer1M: 6.0 })
    expect(ratesForModel('OPENAI/GPT-6-LUNA')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('vendor/unknown-model')).toEqual({ inputPer1M: 0.5, cachedPer1M: 0.1, outputPer1M: 1.5 })
    // Dot-form Claude IDs match their hyphenated built-in rates (GPT and Grok keep their dots).
    expect(ratesForModel('anthropic/claude-haiku-5.5')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('anthropic/claude-sonnet-4.6')).toEqual({ inputPer1M: 3.0, cachedPer1M: 0.3, outputPer1M: 15.0 })
    expect(ratesForModel('claude-haiku-5.5')).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
    expect(ratesForModel('x-ai/grok-4.9')).toEqual({ inputPer1M: 0.5, cachedPer1M: 0.1, outputPer1M: 1.5 })

    // Owner's price for the full name wins over built-in bare / hyphenated Claude rates.
    const customClaude = [{ model_id: 'anthropic/claude-haiku-5.5', input_per_1m: 0.25, cached_per_1m: 0.03, output_per_1m: 0.9 }]
    expect(ratesForModel('anthropic/claude-haiku-5.5', customClaude)).toEqual({ inputPer1M: 0.25, cachedPer1M: 0.03, outputPer1M: 0.9 })
    const customFull = [{ model_id: 'openai/gpt-6-luna', input_per_1m: 0.12, cached_per_1m: 0.02, output_per_1m: 0.6 }]
    expect(ratesForModel('openai/gpt-6-luna', customFull)).toEqual({ inputPer1M: 0.12, cachedPer1M: 0.02, outputPer1M: 0.6 })
    // Owner's price for the bare name does not override a different full name.
    const customBare = [{ model_id: 'gpt-6-luna', input_per_1m: 9, cached_per_1m: 9, output_per_1m: 9 }]
    expect(ratesForModel('openai/gpt-6-luna', customBare)).toEqual({ inputPer1M: 0.1, cachedPer1M: 0.01, outputPer1M: 0.5 })
  })

  it('warns on retiring OpenAI models only for the official OpenAI address', () => {
    for (const model of ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o-2024-11-20', 'gpt-4o-mini-2024-07-18']) {
      const warning = retiringOpenAiModel(model, 'openai', '', 'fast')
      expect(warning?.message).toContain(model)
      expect(warning?.message).toContain('14 Januari 2027')
      expect(warning?.message).toContain('Kosongkan isian ini')
    }
    expect(retiringOpenAiModel('gpt-4o-mini', 'auto', '', 'fast')).not.toBeNull()
    expect(retiringOpenAiModel('gpt-4o', 'openai', 'https://api.openai.com/v1', 'smart')?.message).toContain('gpt-6-sol')
    expect(retiringOpenAiModel('gpt-4o', 'openai', 'https://my-proxy.example.com/v1', 'smart')).toBeNull()
    expect(retiringOpenAiModel('gpt-4o-mini', 'openai', 'https://gateway.ai.cloudflare.com/v1/x/y/openai', 'fast')).toBeNull()
    expect(retiringOpenAiModel('gpt-4o-mini', 'anthropic', '', 'fast')).toBeNull()
    expect(retiringOpenAiModel('gpt-6-luna', 'openai', '', 'fast')).toBeNull()
    expect(retiringOpenAiModel('gpt-4o-mini-transcribe', 'openai', '', 'fast')).toBeNull()
  })
})

describe('sapabot LLM client & failover', () => {
  it('calls Anthropic with ephemeral cache_control and parses cached usage', async () => {
    let seenUrl = ''
    let seenBody: Record<string, unknown> = {}
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input)
      seenBody = JSON.parse(String(init?.body ?? '{}'))
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'Halo! Ada yang bisa dibantu?' }],
          usage: { input_tokens: 100, cache_read_input_tokens: 400, output_tokens: 20 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const endpoint: ResolvedEndpoint = {
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant-test',
      modelId: 'claude-haiku-4-5-20251001',
      supportsPromptCache: true,
    }
    const res = await completeWithFailover(
      endpoint,
      null,
      { system: ['Kamu adalah SapaBot', 'Fakta pelanggan'], messages: [{ role: 'user', content: 'Halo' }] },
      { fetchImpl: fakeFetch, retryDelayMs: 0 },
    )

    expect(seenUrl).toBe('https://api.anthropic.com/v1/messages')
    const sys = seenBody.system as Array<{ cache_control?: { type: string } }>
    expect(sys[0]?.cache_control).toEqual({ type: 'ephemeral' })
    expect(sys[1]?.cache_control).toBeUndefined()
    expect(res.content).toBe('Halo! Ada yang bisa dibantu?')
    expect(res.usage).toEqual({ input: 500, cached: 400, output: 20 })
    expect(res.failedOver).toBe(false)
  })

  it('retries primary and fails over to secondary provider when primary keeps failing', async () => {
    const calls: string[] = []
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('anthropic')) {
        return new Response('rate limited', { status: 429 })
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Balasan dari fallback' } }],
          usage: { prompt_tokens: 50, completion_tokens: 10 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const primary: ResolvedEndpoint = {
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant',
      modelId: 'claude-haiku-4-5-20251001',
      supportsPromptCache: true,
    }
    const fallback: ResolvedEndpoint = {
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-oa',
      modelId: 'gpt-4o-mini',
      supportsPromptCache: false,
    }

    const res = await completeWithFailover(
      primary,
      fallback,
      { system: ['Prompt'], messages: [{ role: 'user', content: 'Tes' }] },
      { fetchImpl: fakeFetch, retryDelayMs: 0 },
    )
    expect(calls).toHaveLength(3) // primary + primary retry + fallback
    expect(res.failedOver).toBe(true)
    expect(res.provider).toBe('openai')
    expect(res.content).toBe('Balasan dari fallback')
  })

  it('chooses compatible request options by model name without changing legacy or custom models', async () => {
    expect(modelRequestOptions('openai', 'gpt-4o-mini')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })
    expect(modelRequestOptions('openai', 'my-custom-model')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })
    expect(modelRequestOptions('openai', 'gpt-6-luna')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'gpt-6-sol')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'gpt-6.1-terra')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('xai', 'grok-4.3')).toEqual({ useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'none' })
    expect(modelRequestOptions('xai', 'grok-4.7')).toEqual({ useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'low' })
    expect(modelRequestOptions('anthropic', 'claude-haiku-4-5-20251001')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })
    expect(modelRequestOptions('anthropic', 'claude-sonnet-4-6')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })
    expect(modelRequestOptions('anthropic', 'claude-haiku-5-5')).toEqual({ useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('anthropic', 'claude-sonnet-5-6')).toEqual({ useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('anthropic', 'claude-opus-4-7')).toEqual({ useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 })

    const capture = async (endpoint: ResolvedEndpoint, withTools = false, maxTokens?: number) => {
      let body: Record<string, unknown> = {}
      const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(String(init?.body ?? '{}'))
        return new Response(
          JSON.stringify(
            endpoint.provider === 'anthropic'
              ? { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } }
              : { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } },
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }) as typeof fetch
      const tools = withTools
        ? [{ type: 'function' as const, function: { name: 'searchKb', description: 'search', parameters: { type: 'object' } } }]
        : undefined
      await complete(endpoint, { system: ['s'], messages: [{ role: 'user', content: 'hi' }], tools, temperature: 0.4, maxTokens }, { fetchImpl: fakeFetch })
      return body
    }

    // Legacy OpenAI & custom URL unknown model stay identical.
    for (const ep of [
      { provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', modelId: 'gpt-4o-mini', supportsPromptCache: false },
      { provider: 'openai', baseUrl: 'https://my-proxy.example.com/v1', apiKey: 'k', modelId: 'llama-3.3-70b', supportsPromptCache: false },
    ] satisfies ResolvedEndpoint[]) {
      const b = await capture(ep, true, 150)
      expect(b.max_tokens).toBe(150)
      expect(b.max_completion_tokens).toBeUndefined()
      expect(b.temperature).toBe(0.4)
      expect(b.reasoning_effort).toBeUndefined()
    }

    // New OpenAI defaults (with and without tools).
    for (const modelId of ['gpt-6-luna', 'gpt-6-sol']) {
      for (const withTools of [false, true]) {
        const b = await capture({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', modelId, supportsPromptCache: false }, withTools, 200)
        expect(b.reasoning_effort).toBe('none')
        expect(b.max_completion_tokens).toBe(200)
        expect(b.max_tokens).toBeUndefined()
        expect(b.temperature).toBeUndefined()
      }
    }

    // xAI defaults: grok-4.3 turns reasoning off; grok-4.7 uses low.
    const g43 = await capture({ provider: 'xai', baseUrl: 'https://api.x.ai/v1', apiKey: 'k', modelId: 'grok-4.3', supportsPromptCache: false }, true, 150)
    expect(g43).toMatchObject({ reasoning_effort: 'none', max_completion_tokens: 150, temperature: 0.4 })
    expect(g43.max_tokens).toBeUndefined()
    const g47 = await capture({ provider: 'xai', baseUrl: 'https://api.x.ai/v1', apiKey: 'k', modelId: 'grok-4.7', supportsPromptCache: false }, true, 400)
    expect(g47).toMatchObject({ reasoning_effort: 'low', max_completion_tokens: 400, temperature: 0.4 })
    expect(g47.max_tokens).toBeUndefined()

    // Strict newer Claude omits temperature and bumps small max_tokens so thinking has room.
    const c55 = await capture({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', modelId: 'claude-haiku-5-5', supportsPromptCache: true }, false, 150)
    expect(c55.temperature).toBeUndefined()
    expect(c55.max_tokens).toBe(1024)
    const c45 = await capture({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', modelId: 'claude-haiku-4-5-20251001', supportsPromptCache: true }, false, 150)
    expect(c45.temperature).toBe(0.4)
    expect(c45.max_tokens).toBe(150)

    // Backup provider failover applies new OpenAI options too.
    let fallbackBody: Record<string, unknown> = {}
    const failFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('anthropic')) return new Response('err', { status: 500 })
      fallbackBody = JSON.parse(String(init?.body ?? '{}'))
      return Response.json({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
    }) as typeof fetch
    await completeWithFailover(
      { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k', modelId: 'claude-haiku-4-5-20251001', supportsPromptCache: true },
      { provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k2', modelId: 'gpt-6-luna', supportsPromptCache: false },
      { system: ['s'], messages: [{ role: 'user', content: 'hi' }], temperature: 0.4, maxTokens: 150 },
      { fetchImpl: failFetch, retryDelayMs: 0 },
    )
    expect(fallbackBody).toMatchObject({ model: 'gpt-6-luna', reasoning_effort: 'none', max_completion_tokens: 150 })
    expect(fallbackBody.temperature).toBeUndefined()
    expect(fallbackBody.max_tokens).toBeUndefined()
  })

  it('matches prefixed OpenAI-compatible model names while sending the exact typed name', async () => {
    expect(modelRequestOptions('openai', 'openai/gpt-6-luna')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'cx/gpt-6-luna')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'cx/gpt-6.2-sol')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('openai', 'openrouter/openai/gpt-6-sol')).toEqual({ useMaxCompletionTokens: true, omitTemperature: true, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'anthropic/claude-haiku-5.5')).toEqual({ useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('openai', 'anthropic/claude-opus-4.7')).toEqual({ useMaxCompletionTokens: false, omitTemperature: true, minMaxTokens: 1024 })
    expect(modelRequestOptions('openai', 'anthropic/claude-haiku-4-5-20251001')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })
    expect(modelRequestOptions('openai', 'x-ai/grok-4.3')).toEqual({ useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'none' })
    expect(modelRequestOptions('openai', 'x-ai/grok-4.7')).toEqual({ useMaxCompletionTokens: true, omitTemperature: false, reasoningEffort: 'low' })
    expect(modelRequestOptions('openai', 'vendor/my-unknown-model')).toEqual({ useMaxCompletionTokens: false, omitTemperature: false })

    const send = async (modelId: string, maxTokens = 150) => {
      let body: Record<string, unknown> = {}
      const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(String(init?.body ?? '{}'))
        return Response.json({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
      }) as typeof fetch
      const endpoint: ResolvedEndpoint = { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'k', modelId, supportsPromptCache: false }
      await complete(endpoint, { system: ['s'], messages: [{ role: 'user', content: 'hi' }], temperature: 0.4, maxTokens }, { fetchImpl: fakeFetch })
      return body
    }

    for (const modelId of ['openai/gpt-6-luna', 'cx/gpt-6-luna', 'openrouter/openai/gpt-6-sol']) {
      const b = await send(modelId, 150)
      expect(b.model).toBe(modelId)
      expect(b.reasoning_effort).toBe('none')
      expect(b.max_completion_tokens).toBe(150)
      expect(b.max_tokens).toBeUndefined()
      expect(b.temperature).toBeUndefined()
    }

    const sol62 = await send('cx/gpt-6.2-sol', 150)
    expect(sol62.model).toBe('cx/gpt-6.2-sol')
    expect(sol62.reasoning_effort).toBeUndefined()
    expect(sol62.max_completion_tokens).toBe(1024)
    expect(sol62.max_tokens).toBeUndefined()
    expect(sol62.temperature).toBeUndefined()

    const haiku55 = await send('anthropic/claude-haiku-5.5', 150)
    expect(haiku55.model).toBe('anthropic/claude-haiku-5.5')
    expect(haiku55.max_tokens).toBe(1024)
    expect(haiku55.max_completion_tokens).toBeUndefined()
    expect(haiku55.temperature).toBeUndefined()
    expect(haiku55.reasoning_effort).toBeUndefined()

    const grok47 = await send('x-ai/grok-4.7', 400)
    expect(grok47.model).toBe('x-ai/grok-4.7')
    expect(grok47.reasoning_effort).toBe('low')
    expect(grok47.max_completion_tokens).toBe(400)
    expect(grok47.max_tokens).toBeUndefined()
    expect(grok47.temperature).toBe(0.4)

    const unknown = await send('vendor/my-unknown-model', 150)
    expect(unknown.model).toBe('vendor/my-unknown-model')
    expect(unknown.max_tokens).toBe(150)
    expect(unknown.max_completion_tokens).toBeUndefined()
    expect(unknown.temperature).toBe(0.4)
    expect(unknown.reasoning_effort).toBeUndefined()
  })

  // `bun run test` fails on an unhandled rejection, also when every test passes: that is what this one is for.
  it('hands on a refusal that comes at once, without leaving it unhandled', async () => {
    const refuses = (() => { throw new Error('refused at once') }) as unknown as typeof fetch
    for (const provider of ['openai', 'anthropic'] as const) {
      const endpoint: ResolvedEndpoint = { provider, baseUrl: 'https://ai.test', apiKey: 'k', modelId: 'm', supportsPromptCache: false }
      await expect(complete(endpoint, { system: [], messages: [{ role: 'user', content: 'Halo' }] }, { fetchImpl: refuses })).rejects.toThrow('refused at once')
    }
  })
})

describe('sapabot prompt & API routes', () => {
  it('builds Indonesian system prompt with context, escalation keywords, and learned lessons', () => {
    const prompt = buildSystemPrompt(
      {
        botName: 'SapaBot',
        businessName: 'Kopi Nusantara',
        niche: 'umum',
        businessContext: 'Buka setiap hari 08.00-22.00 WIB.',
        tone: 'ramah',
        botLanguage: 'id',
        botPaused: false,
        bufferSeconds: 15,
        maxChunks: 3,
        interChunkDelayMs: 800,
        escalationKeywords: ['refund', 'komplain'],
        customInstructions: 'Selalu tawarkan promo member baru.',
        systemPromptOverride: '',
        disabledTools: [],
      },
      { enabledTools: ['searchKb', 'captureLead'], learnedLessons: ['Jangan janjikan pengiriman di hari Minggu.'] },
    )
    expect(prompt).toContain('Kopi Nusantara')
    expect(prompt).toContain('Buka setiap hari 08.00-22.00 WIB.')
    expect(prompt).toContain('Selalu tawarkan promo member baru.')
    expect(prompt).toContain('Jangan janjikan pengiriman di hari Minggu.')
  })

  it('validates playground input and reports unconfigured AI cleanly', async () => {
    expect(parsePlaygroundInput({ messages: [] })).toBeNull()
    expect(parsePlaygroundInput({ messages: [{ role: 'assistant', content: 'hi' }] })).toBeNull()
    expect(parsePlaygroundInput({ messages: [{ role: 'user', content: 'Halo' }] })).toEqual({
      messages: [{ role: 'user', content: 'Halo' }],
    })

    const { cookie } = await bootstrapAdmin()

    const statusRes = await call('/api/sapabot/status', { cookie })
    expect(statusRes.status).toBe(200)
    const status = (await statusRes.json()) as { ok: boolean; aiConfigured: boolean }
    expect(status.ok).toBe(true)
    expect(status.aiConfigured).toBe(false)

    const testRes = await call('/api/admin/sapabot/ai/test', {
      method: 'POST',
      cookie,
      body: {},
    })
    expect(testRes.status).toBe(200)
    const testJson = (await testRes.json()) as { ok: boolean; error?: string }
    expect(testJson.ok).toBe(false)
    expect(testJson.error).toContain('Kunci API')

    const aiCfg = await database(env).sapabotAiConfig()
    expect(aiCfg.apiKey).toBe('')
  })
})

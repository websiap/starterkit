import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { complete, completeWithFailover } from './agent/client'
import { buildSystemPrompt } from './agent/prompt'
import { inferProvider, resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier, type ResolvedEndpoint } from './agent/provider'
import { applyBudgetGuard, costOfUsage } from './pricing'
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
    expect(fallback?.modelId).toBe('gpt-4o-mini')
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

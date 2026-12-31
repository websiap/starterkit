import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin, ORIGIN } from '../../../tests/helpers'
import type { JsonObject } from './contract'
import {
  AI_DEFAULT_MODELS,
  bareModelName,
  buildAnthropicPayload,
  buildChatCompletionPayload,
  formatAiApiError,
  getChatCompletionCompat,
  getDeprecatedOpenAiModelWarning,
  omitsAnthropicTemperature,
} from './ai-models'

afterEach(() => {
  vi.restoreAllMocks()
})

function hookRequest(path: string, init: RequestInit = {}) {
  return exports.default.fetch(new Request(`${ORIGIN}${path}`, init))
}

describe('AI model compatibility helpers', () => {
  it('sets gpt-6-luna defaults for OpenAI and OpenRouter while keeping Claude Haiku 4.5 default', () => {
    expect(AI_DEFAULT_MODELS).toEqual({
      openai: 'gpt-6-luna',
      anthropic: 'claude-haiku-4-5-20251001',
      openrouter: 'openai/gpt-6-luna',
    })
  })

  it('extracts the bare model name after the last slash in lowercase', () => {
    expect(bareModelName('openai/gpt-6-luna')).toBe('gpt-6-luna')
    expect(bareModelName('cx/gpt-6-luna')).toBe('gpt-6-luna')
    expect(bareModelName('cx/gpt-6.2-sol')).toBe('gpt-6.2-sol')
    expect(bareModelName('  OpenRouter/OpenAI/GPT-6-Sol  ')).toBe('gpt-6-sol')
    expect(bareModelName('anthropic/claude-haiku-5.5')).toBe('claude-haiku-5.5')
    expect(bareModelName('gpt-6-luna')).toBe('gpt-6-luna')
  })

  it('applies Chat Completions overrides by bare model name across routing prefixes', () => {
    for (const model of [
      'gpt-6-luna',
      'openai/gpt-6-luna',
      'cx/gpt-6-luna',
      'gpt-6-luna-20260922',
      'openai/gpt-6-luna-2026-09-22',
      'gpt-6-sol',
      'openrouter/openai/gpt-6-sol',
      'cx/gpt-6-sol-2026-09-22',
    ]) {
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: true,
        useMaxCompletionTokens: true,
        reasoningEffort: 'none',
      })
    }
    for (const model of [
      'cx/gpt-6.2-sol',
      'gpt-6.1-terra',
      'gpt-6.1-sol',
      'openai/gpt-6-astra',
      'openrouter/openai/gpt-6-astra',
      'gpt-6',
      'gpt-6-solar',
    ]) {
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: true,
        useMaxCompletionTokens: true,
        minMaxTokens: 1024,
      })
    }
    for (const model of ['grok-4.3', 'x-ai/grok-4.3', 'cx/grok-4.3-beta']) {
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: false,
        useMaxCompletionTokens: true,
        reasoningEffort: 'none',
      })
    }
    for (const model of ['grok-4.5', 'grok-4.6', 'grok-4.7', 'x-ai/grok-4.7', 'openrouter/x-ai/grok-4.7-0101']) {
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: false,
        useMaxCompletionTokens: true,
        reasoningEffort: 'low',
      })
    }
    for (const model of [
      'gpt-4o-mini',
      'gpt-4o',
      'gpt-4.1',
      'gpt-4.1-mini',
      'openai/gpt-4o-mini',
      'gpt-60',
      'grok-4',
      'grok-3-mini',
      'grok-4-fast-non-reasoning',
      'my-local-model',
      'llama-3.1-8b',
    ]) {
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: false,
        useMaxCompletionTokens: false,
      })
    }
  })

  it('omits temperature only for Claude models that refuse it (4.7+, 5+, Mythos Preview)', () => {
    for (const model of [
      'claude-opus-4-7',
      'claude-opus-4-8',
      'claude-haiku-5-5',
      'claude-sonnet-5',
      'claude-sonnet-5-5',
      'claude-sonnet-5-6',
      'claude-opus-5',
      'claude-opus-5-5',
      'claude-opus-5-6',
      'claude-fable-5-2',
      'claude-mythos-preview',
      'claude-mythos-5-2',
      'anthropic/claude-haiku-5.5',
      'openrouter/anthropic/claude-haiku-5.5',
      'cx/claude-haiku-5.5',
      'anthropic/claude-opus-4.7',
      'claude-haiku-5-5-20260901',
    ]) {
      expect(omitsAnthropicTemperature(model), model).toBe(true)
      expect(getChatCompletionCompat(model), model).toEqual({
        omitTemperature: true,
        useMaxCompletionTokens: false,
      })
    }
    for (const model of [
      'claude-haiku-4-5-20251001',
      'claude-haiku-4-5',
      'anthropic/claude-haiku-4.5',
      'claude-opus-4-6',
      'claude-sonnet-4-6',
      'claude-opus-4-5-20251101',
      'claude-sonnet-4-5-20250929',
      'claude-3-5-haiku-20241022',
      'my-custom-claude',
    ]) {
      expect(omitsAnthropicTemperature(model), model).toBe(false)
    }
  })

  it('builds exact payloads per model and provider', () => {
    const messages = [{ role: 'user', content: 'halo' }]

    expect(buildChatCompletionPayload({ model: 'gpt-6-luna', messages, temperature: 0.3, maxTokens: 16, jsonMode: true, provider: 'openai' })).toEqual({
      model: 'gpt-6-luna',
      messages,
      max_completion_tokens: 16,
      reasoning_effort: 'none',
      response_format: { type: 'json_object' },
    })

    expect(buildChatCompletionPayload({ model: 'openai/gpt-6-luna', messages, temperature: 0.3, maxTokens: 256, jsonMode: true, provider: 'openrouter' })).toEqual({
      model: 'openai/gpt-6-luna',
      messages,
      max_completion_tokens: 256,
      reasoning_effort: 'none',
    })

    expect(buildChatCompletionPayload({ model: 'cx/gpt-6-luna', messages, temperature: 0.3, maxTokens: 128, provider: 'openai' })).toEqual({
      model: 'cx/gpt-6-luna',
      messages,
      max_completion_tokens: 128,
      reasoning_effort: 'none',
    })

    expect(buildChatCompletionPayload({ model: 'openrouter/openai/gpt-6-sol', messages, temperature: 0.3, maxTokens: 128, provider: 'openrouter' })).toEqual({
      model: 'openrouter/openai/gpt-6-sol',
      messages,
      max_completion_tokens: 128,
      reasoning_effort: 'none',
    })

    expect(buildChatCompletionPayload({ model: 'cx/gpt-6.2-sol', messages, temperature: 0.3, maxTokens: 200, provider: 'openai' })).toEqual({
      model: 'cx/gpt-6.2-sol',
      messages,
      max_completion_tokens: 1024,
    })

    expect(buildChatCompletionPayload({ model: 'cx/gpt-6.2-sol', messages, temperature: 0.3, maxTokens: 2048, provider: 'openai' })).toEqual({
      model: 'cx/gpt-6.2-sol',
      messages,
      max_completion_tokens: 2048,
    })

    expect(buildChatCompletionPayload({ model: 'anthropic/claude-haiku-5.5', messages, temperature: 0.3, maxTokens: 256, provider: 'openrouter' })).toEqual({
      model: 'anthropic/claude-haiku-5.5',
      messages,
      max_tokens: 256,
    })

    expect(buildChatCompletionPayload({ model: 'x-ai/grok-4.3', messages, temperature: 0.3, maxTokens: 256, provider: 'openrouter' })).toEqual({
      model: 'x-ai/grok-4.3',
      messages,
      temperature: 0.3,
      max_completion_tokens: 256,
      reasoning_effort: 'none',
    })

    expect(buildChatCompletionPayload({ model: 'x-ai/grok-4.7', messages, temperature: 0.3, maxTokens: 256, provider: 'openrouter' })).toEqual({
      model: 'x-ai/grok-4.7',
      messages,
      temperature: 0.3,
      max_completion_tokens: 256,
      reasoning_effort: 'low',
    })

    expect(buildChatCompletionPayload({ model: 'gpt-4o-mini', messages, temperature: 0.3, maxTokens: 256, jsonMode: true, provider: 'openai' })).toEqual({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.3,
      max_tokens: 256,
      response_format: { type: 'json_object' },
    })

    expect(buildAnthropicPayload({ model: 'claude-haiku-4-5-20251001', prompt: 'hi', temperature: 0.3, maxTokens: 512 })).toEqual({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 512,
      temperature: 0.3,
      messages: [{ role: 'user', content: 'hi' }],
    })

    expect(buildAnthropicPayload({ model: 'claude-haiku-5-5', prompt: 'hi', temperature: 0.3, maxTokens: 512 })).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 512,
      messages: [{ role: 'user', content: 'hi' }],
    })
  })

  it('warns on deprecated OpenAI models shutting down on 14 Januari 2027', () => {
    for (const model of [
      'gpt-4o',
      'gpt-4o-2024-08-06',
      'gpt-4o-2024-11-20',
      'gpt-4o-mini',
      'gpt-4o-mini-2024-07-18',
      'gpt-4.1',
      'gpt-4.1-2025-04-14',
      'gpt-4.1-mini',
      'gpt-4.1-mini-2025-04-14',
    ]) {
      const warning = getDeprecatedOpenAiModelWarning(model)
      expect(warning, model).toContain(model)
      expect(warning, model).toContain('14 Januari 2027')
      expect(warning, model).toContain('alamat resmi OpenAI')
      expect(warning, model).toContain('Kosongkan kolom Model')
    }
    for (const model of ['', 'gpt-6-luna', 'openai/gpt-4o-mini', 'gpt-4o-mini-tts', 'claude-haiku-4-5-20251001', 'my-model']) {
      expect(getDeprecatedOpenAiModelWarning(model), model).toBeNull()
    }
  })

  it('formats missing/retired model errors in plain Indonesian and preserves other errors', () => {
    expect(formatAiApiError({
      provider: 'openai',
      status: 404,
      model: 'gpt-4o-mini',
      defaultModel: 'gpt-6-luna',
      apiCode: 'model_not_found',
      apiMessage: 'The model `gpt-4o-mini` does not exist',
    })).toBe('Model "gpt-4o-mini" tidak tersedia atau sudah dihentikan (404). Kosongkan kolom Model di langkah ini agar memakai default (gpt-6-luna), atau ganti dengan model aktif lainnya.')

    expect(formatAiApiError({
      provider: 'anthropic',
      status: 404,
      model: 'claude-3-5-haiku-20241022',
      defaultModel: 'claude-haiku-4-5-20251001',
      apiType: 'not_found_error',
      apiMessage: 'model: claude-3-5-haiku-20241022',
    })).toContain('Kosongkan kolom Model di langkah ini agar memakai default (claude-haiku-4-5-20251001)')

    expect(formatAiApiError({
      provider: 'openai',
      status: 404,
      model: 'my-model',
      defaultModel: 'gpt-6-luna',
      apiCode: 'model_not_found',
      isCustomBase: true,
    })).toContain('tidak ditemukan di server AI Anda')

    expect(formatAiApiError({
      provider: 'openai',
      status: 401,
      model: 'gpt-6-luna',
      defaultModel: 'gpt-6-luna',
      apiMessage: 'Incorrect API key',
    })).toBe('AI API gagal (401): Incorrect API key')

    expect(formatAiApiError({
      provider: 'openai',
      status: 404,
      model: 'my-model',
      defaultModel: 'gpt-6-luna',
      apiMessage: 'Not Found',
      isCustomBase: true,
    })).toBe('AI API gagal (404): Not Found')
  })
})

describe('AI callLlm integration (mocked fetch)', () => {
  async function runSingleAiStep(opts: {
    credentials: Record<string, string>
    actionKey: 'chatCompletion' | 'structuredExtract'
    parameters: JsonObject
    mockResponse: (url: string, body: Record<string, unknown>) => Response
  }) {
    const { user } = await bootstrapAdmin(`ai-${crypto.randomUUID().slice(0, 8)}`)
    const db = database(env)
    const conn = await db.flowkitCreateConnection(user.id, {
      app_key: 'ai',
      name: 'AI Conn',
      credentials: opts.credentials,
    })
    const created = await db.flowkitCreateFlow(user.id, { name: 'AI Test Flow' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'webhook',
      action_key: 'catchRawWebhook',
      parameters: { workSynchronously: true },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'ai',
      action_key: opts.actionKey,
      connection_id: conn.id,
      parameters: opts.parameters,
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const captured: { url: string; body: Record<string, unknown> }[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('/chat/completions') || url.endsWith('/v1/messages')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        captured.push({ url, body })
        return Promise.resolve(opts.mockResponse(url, body))
      }
      return realFetch(input, init)
    })

    const res = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Halo dunia' }),
    })
    const execs = await db.flowkitListExecutions(user.id, flow.id, 1)
    const detail = execs[0] ? await db.flowkitGetExecution(user.id, execs[0].id) : null
    return { res, captured, detail }
  }

  it('sends gpt-6-luna with reasoning_effort none, max_completion_tokens, and no temperature for OpenAI default', async () => {
    const { res, captured, detail } = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-mock' },
      actionKey: 'chatCompletion',
      parameters: { prompt: 'Ringkas ini', temperature: 0.4, maxTokens: 16 },
      mockResponse: () => Response.json({ choices: [{ message: { content: 'Ringkas' } }], usage: { total_tokens: 10 } }),
    })
    expect(res.status).toBe(200)
    expect(captured).toHaveLength(1)
    expect(captured[0]!.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(captured[0]!.body).toEqual({
      model: 'gpt-6-luna',
      messages: [{ role: 'user', content: 'Ringkas ini' }],
      max_completion_tokens: 16,
      reasoning_effort: 'none',
    })
    expect(captured[0]!.body).not.toHaveProperty('temperature')
    expect(captured[0]!.body).not.toHaveProperty('max_tokens')
    expect(detail?.steps[1]?.output).toMatchObject({ content: 'Ringkas', model: 'gpt-6-luna' })
  })

  it('keeps JSON mode for OpenAI structuredExtract with gpt-6-luna', async () => {
    const { res, captured, detail } = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-mock' },
      actionKey: 'structuredExtract',
      parameters: { schemaHint: '{"ok": boolean}', prompt: 'ya' },
      mockResponse: () => Response.json({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }),
    })
    expect(res.status).toBe(200)
    expect(captured[0]!.body).toMatchObject({
      model: 'gpt-6-luna',
      max_completion_tokens: 1024,
      reasoning_effort: 'none',
      response_format: { type: 'json_object' },
    })
    expect(captured[0]!.body).not.toHaveProperty('temperature')
    expect(detail?.steps[1]?.output).toMatchObject({ data: { ok: true }, model: 'gpt-6-luna' })
  })

  it('keeps legacy payload for saved old OpenAI model name (gpt-4o-mini)', async () => {
    const { res, captured } = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-mock' },
      actionKey: 'chatCompletion',
      parameters: { model: 'gpt-4o-mini', prompt: 'Tes lama', temperature: 0.7, maxTokens: 200 },
      mockResponse: () => Response.json({ choices: [{ message: { content: 'OK' } }], usage: {} }),
    })
    expect(res.status).toBe(200)
    expect(captured[0]!.body).toEqual({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Tes lama' }],
      temperature: 0.7,
      max_tokens: 200,
    })
  })

  it.each([
    {
      model: 'cx/gpt-6-luna',
      expectedBody: { model: 'cx/gpt-6-luna', messages: [{ role: 'user', content: 'Tes proxy' }], max_completion_tokens: 200, reasoning_effort: 'none' },
    },
    {
      model: 'cx/gpt-6.2-sol',
      expectedBody: { model: 'cx/gpt-6.2-sol', messages: [{ role: 'user', content: 'Tes proxy' }], max_completion_tokens: 1024 },
    },
    {
      model: 'openrouter/openai/gpt-6-sol',
      expectedBody: { model: 'openrouter/openai/gpt-6-sol', messages: [{ role: 'user', content: 'Tes proxy' }], max_completion_tokens: 200, reasoning_effort: 'none' },
    },
    {
      model: 'anthropic/claude-haiku-5.5',
      expectedBody: { model: 'anthropic/claude-haiku-5.5', messages: [{ role: 'user', content: 'Tes proxy' }], max_tokens: 200 },
    },
  ])('preserves prefixed model name $model as typed through a custom OpenAI-compatible baseUrl', async ({ model, expectedBody }) => {
    const { res, captured, detail } = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-proxy', baseUrl: 'https://proxy.example.com/v1' },
      actionKey: 'chatCompletion',
      parameters: { model, prompt: 'Tes proxy', temperature: 0.2, maxTokens: 200 },
      mockResponse: () => Response.json({ choices: [{ message: { content: 'OK' } }], usage: {} }),
    })
    expect(res.status).toBe(200)
    expect(captured[0]!.url).toBe('https://proxy.example.com/v1/chat/completions')
    expect(captured[0]!.body).toEqual(expectedBody)
    expect(detail?.steps[1]?.output).toMatchObject({ content: 'OK', model })
  })

  it('keeps legacy payload for custom baseUrl with an unknown model', async () => {
    const { res, captured } = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-local', baseUrl: 'https://llm.example.com/v1' },
      actionKey: 'chatCompletion',
      parameters: { model: 'qwen-local-7b', prompt: 'Halo lokal', temperature: 0.2, maxTokens: 300 },
      mockResponse: () => Response.json({ choices: [{ message: { content: 'Siap' } }], usage: {} }),
    })
    expect(res.status).toBe(200)
    expect(captured[0]!.url).toBe('https://llm.example.com/v1/chat/completions')
    expect(captured[0]!.body).toEqual({
      model: 'qwen-local-7b',
      messages: [{ role: 'user', content: 'Halo lokal' }],
      temperature: 0.2,
      max_tokens: 300,
    })
  })

  it('sends openai/gpt-6-luna without temperature for OpenRouter default', async () => {
    const { res, captured } = await runSingleAiStep({
      credentials: { provider: 'openrouter', apiKey: 'sk-or-mock' },
      actionKey: 'structuredExtract',
      parameters: { schemaHint: '{"status": string}', prompt: 'lunas' },
      mockResponse: () => Response.json({ choices: [{ message: { content: '{"status":"lunas"}' } }], usage: {} }),
    })
    expect(res.status).toBe(200)
    expect(captured[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(captured[0]!.body).toEqual({
      model: 'openai/gpt-6-luna',
      messages: [
        { role: 'system', content: 'Return ONLY valid JSON matching this structure with no markdown fences or explanation: {"status": string}' },
        { role: 'user', content: 'lunas' },
      ],
      max_completion_tokens: 1024,
      reasoning_effort: 'none',
    })
    expect(captured[0]!.body).not.toHaveProperty('temperature')
    expect(captured[0]!.body).not.toHaveProperty('response_format')
  })

  it('keeps Claude Haiku 4.5 default with temperature', async () => {
    const def = await runSingleAiStep({
      credentials: { provider: 'anthropic', apiKey: 'sk-ant-mock' },
      actionKey: 'chatCompletion',
      parameters: { prompt: 'Tes default Claude', temperature: 0.5, maxTokens: 400 },
      mockResponse: () => Response.json({ content: [{ type: 'text', text: 'Hai' }], usage: {} }),
    })
    expect(def.res.status).toBe(200)
    expect(def.captured[0]!.url).toBe('https://api.anthropic.com/v1/messages')
    expect(def.captured[0]!.body).toEqual({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 400,
      temperature: 0.5,
      messages: [{ role: 'user', content: 'Tes default Claude' }],
    })
  })

  it('omits temperature for Claude Haiku 5.5 and extracts text block after thinking block', async () => {
    const newer = await runSingleAiStep({
      credentials: { provider: 'anthropic', apiKey: 'sk-ant-mock' },
      actionKey: 'chatCompletion',
      parameters: { model: 'claude-haiku-5-5', prompt: 'Tes Claude 5.5', temperature: 0.5, maxTokens: 400 },
      mockResponse: () => Response.json({
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text: 'Halo dari 5.5' },
        ],
        usage: {},
      }),
    })
    expect(newer.res.status).toBe(200)
    expect(newer.captured[0]!.body).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 400,
      messages: [{ role: 'user', content: 'Tes Claude 5.5' }],
    })
    expect(newer.captured[0]!.body).not.toHaveProperty('temperature')
    expect(newer.detail?.steps[1]?.output).toMatchObject({ content: 'Halo dari 5.5', model: 'claude-haiku-5-5' })
  })

  it('reports plain Indonesian error when a model is retired or missing', async () => {
    const missing = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-mock' },
      actionKey: 'chatCompletion',
      parameters: { model: 'gpt-4o-mini', prompt: 'Halo' },
      mockResponse: () => Response.json({ error: { code: 'model_not_found', message: 'Model does not exist' } }, { status: 404 }),
    })
    expect(missing.res.status).toBe(500)
    expect(missing.detail?.error).toContain('Kosongkan kolom Model di langkah ini agar memakai default (gpt-6-luna)')
  })

  it('reports plain Indonesian error when Anthropic Max Tokens is exhausted by thinking', async () => {
    const truncatedClaude = await runSingleAiStep({
      credentials: { provider: 'anthropic', apiKey: 'sk-ant-mock' },
      actionKey: 'chatCompletion',
      parameters: { model: 'claude-haiku-5-5', prompt: 'Halo', maxTokens: 16 },
      mockResponse: () => Response.json({
        content: [{ type: 'thinking', thinking: '', signature: 'sig' }],
        stop_reason: 'max_tokens',
        usage: {},
      }),
    })
    expect(truncatedClaude.res.status).toBe(500)
    expect(truncatedClaude.detail?.error).toContain('Naikkan nilai Max Tokens')
  })

  it('reports plain Indonesian error when OpenAI Max Tokens is exhausted', async () => {
    const truncatedOpenAi = await runSingleAiStep({
      credentials: { provider: 'openai', apiKey: 'sk-mock' },
      actionKey: 'chatCompletion',
      parameters: { prompt: 'Halo', maxTokens: 16 },
      mockResponse: () => Response.json({
        choices: [{ message: { content: '' }, finish_reason: 'length' }],
        usage: {},
      }),
    })
    expect(truncatedOpenAi.res.status).toBe(500)
    expect(truncatedOpenAi.detail?.error).toContain('Naikkan nilai Max Tokens')
  })
})

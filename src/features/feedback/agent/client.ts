// A small client for OpenAI-compatible chat completions (docs/feedback/SPEC.md, "AI provider"): one streamed request
// with tools, read as server-sent events. No SDK. Runs in `FeedbackAgent`.

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } }
export type ToolDefinition = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

export type ProviderConfig = { baseUrl: string; apiKey: string; model: string }
export type Completion = { content: string; toolCalls: ToolCall[]; usage: { input: number; output: number } }

export class ProviderError extends Error {}

/**
 * Asks the model once, streaming. `onDelta` receives text as it arrives (best-effort UI updates). Resolves with the
 * whole text, the tool calls, and the token usage the provider reported (0 when it reports none).
 */
export async function complete(config: ProviderConfig, messages: ChatMessage[], tools: ToolDefinition[], onDelta: (text: string) => void,
  signal?: AbortSignal): Promise<Completion> {
  const response = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}`, Accept: 'text/event-stream' },
    body: JSON.stringify({ model: config.model, messages, tools: tools.length ? tools : undefined, stream: true, stream_options: { include_usage: true } }),
    signal,
  })
  if (!response.ok || !response.body) {
    const detail = (await response.text().catch(() => '')).slice(0, 300)
    throw new ProviderError(`Provider answered ${response.status}${detail ? `: ${detail}` : ''}`)
  }
  let content = ''
  const calls: { id: string; name: string; arguments: string }[] = []
  const usage = { input: 0, output: 0 }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') continue
      let chunk: { choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[]
        usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } }
      try { chunk = JSON.parse(data) } catch { continue }
      if (chunk.error) throw new ProviderError(chunk.error.message ?? 'Provider error')
      if (chunk.usage) { usage.input = chunk.usage.prompt_tokens ?? 0; usage.output = chunk.usage.completion_tokens ?? 0 }
      const delta = chunk.choices?.[0]?.delta
      if (!delta) continue
      if (delta.content) { content += delta.content; onDelta(delta.content) }
      for (const part of delta.tool_calls ?? []) {
        const call = calls[part.index] ??= { id: '', name: '', arguments: '' }
        if (part.id) call.id = part.id
        if (part.function?.name) call.name += part.function.name
        if (part.function?.arguments) call.arguments += part.function.arguments
      }
    }
  }
  const toolCalls = calls.filter(Boolean).map((call, index) => ({ id: call.id || `call_${index}`, type: 'function' as const, function: { name: call.name, arguments: call.arguments } }))
  return { content, toolCalls, usage }
}

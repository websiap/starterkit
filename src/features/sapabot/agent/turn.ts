// The rounds of AI and tools that make one answer: for customers (agent.ts) and in Uji Bot, which only differ in how
// the AI is asked and in what a tool does.
import { plainReply } from '../replies/plain'
import type { ChatMessage, CompletionRequest, FailoverCompletionResult, ToolDefinition } from './client'

export const MAX_TOOL_ROUNDS = 6
/** For each request to the AI. */
export const ROUND_TIMEOUT_MS = 30_000
const NO_ANSWER = 'Maaf, saya belum bisa memproses permintaan ini. Silakan coba lagi sebentar.'

export interface AnswerParts {
  system: string[]
  messages: ChatMessage[]
  /** What the AI may use. A call of anything else is refused, whatever it asks for. */
  tools: ToolDefinition[]
  temperature: number
  ask: (request: CompletionRequest) => Promise<FailoverCompletionResult>
  /** The tool's output, as the AI reads it. */
  useTool: (name: string, rawArgs: string) => Promise<unknown>
}

export type AnswerResult = {
  text: string
  modelId: string
  failedOver: boolean
  noAnswer?: 'empty' | 'rounds'
}

export async function answerWithTools({ system, messages, tools, temperature, ask, useTool }: AnswerParts): Promise<AnswerResult> {
  const talk = [...messages]
  const allowed = new Set(tools.map(tool => tool.function.name))
  let modelId = '', failedOver = false
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await ask({ system, messages: talk, tools, temperature })
    modelId = res.modelId
    failedOver ||= res.failedOver
    if (res.toolCalls.length === 0) {
      const text = plainReply(res.content)
      return text ? { text, modelId, failedOver } : { text: NO_ANSWER, modelId, failedOver, noAnswer: 'empty' }
    }

    talk.push({ role: 'assistant', content: res.content || null, tool_calls: res.toolCalls })
    for (const { id, function: { name, arguments: rawArgs } } of res.toolCalls) {
      const output = allowed.has(name) ? await useTool(name, rawArgs) : { error: `Tool tidak tersedia: ${name}` }
      talk.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(output) })
    }
  }
  return { text: NO_ANSWER, modelId, failedOver, noAnswer: 'rounds' }
}

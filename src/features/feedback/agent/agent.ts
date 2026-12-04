// `FeedbackAgent` (docs/feedback/SPEC.md, "Agent runtime"): one object per conversation (`idFromName('c:<id>')`) that
// runs the turn `Db` started and streams its events. It keeps no data: it reads its context and saves its reply
// through `Db` RPC methods, which ignore a run that is no longer `running`. Writing to the stream is best-effort and
// never waited for by the turn, so a visitor closing the widget does not stop it; while a turn runs the object keeps an
// alarm set, so the runtime does not evict it once the caller is gone.
import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import { AI_FAILED, sseEvent, type AgentEvent } from '../contract'
import type { AgentContext } from '../turns'
import { complete, type ChatMessage, type ProviderConfig } from './client'
import { systemPrompt } from './prompt'
import { TOOL_STATUS, TOOLS, runTool, runWrites, semanticSearch, sourceCards, type TurnState } from './tools'

/** At most this many rounds of tool calls in one turn, and this long in total. */
export const MAX_TOOL_ROUNDS = 6
export const TURN_TIMEOUT_MS = 90_000
const KEEP_ALIVE_MS = 15_000

export class FeedbackAgent extends DurableObject<Cloudflare.Env> {
  #running = 0

  /** Runs turn `runId` of conversation `conversationId` and returns its events as `text/event-stream` bytes. */
  async run(conversationId: number, runId: number): Promise<ReadableStream<Uint8Array>> {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    let open = true
    const readable = new ReadableStream<Uint8Array>({ start: value => { controller = value }, cancel: () => { open = false } })
    const emit = (event: AgentEvent) => {
      if (!open) return
      try { controller.enqueue(sseEvent(event)) } catch { open = false }
    }
    this.#running++
    await this.ctx.storage.setAlarm(Date.now() + KEEP_ALIVE_MS)
    // A failure outside the model calls (an RPC that threw) fails the run now, not three minutes later.
    const turn = runTurn(this.env, conversationId, runId, emit).catch(async (error: unknown) => {
      await database(this.env).feedbackFailRun(runId, error instanceof Error ? error.message : String(error)).catch(() => {})
      emit({ t: 'error', text: AI_FAILED })
    }).finally(() => {
      this.#running--
      if (open) try { controller.close() } catch { /* already gone */ }
    })
    this.ctx.waitUntil(turn)
    return readable
  }

  /** Keeps the object alive while a turn runs. */
  override async alarm() {
    if (this.#running > 0) await this.ctx.storage.setAlarm(Date.now() + KEEP_ALIVE_MS)
  }
}

/** One turn: the model with tools, at most 6 tool rounds and 90 seconds; then the reply is saved (or the run failed). */
export async function runTurn(env: Cloudflare.Env, _conversationId: number, runId: number, emit: (event: AgentEvent) => void) {
  const db = database(env)
  const context = await db.feedbackAgentContext(runId)
  if (!context) { emit({ t: 'done' }); return }
  const config = await db.feedbackAiConfig()
  const model = context.product.model || config.model
  const semantic = semanticSearch(env, db, context.product.id)
  const fail = async (error: string) => {
    await db.feedbackFailRun(runId, error)
    emit({ t: 'error', text: AI_FAILED })
    emit({ t: 'handoff' })
  }
  if (!config.baseUrl || !config.apiKey || !model) { await fail('AI provider is not configured.'); return }

  const state = turnState()
  let answer: LoopResult
  try {
    answer = await modelLoop({ baseUrl: config.baseUrl, apiKey: config.apiKey, model }, turnMessages(context), state, emit,
      (name, args) => runTool(db, context.product.id, runWrites(db, runId), name, args, state, card => emit({ t: 'card', card }), semantic))
  } catch (error) {
    await fail(error instanceof Error ? error.message : String(error))
    return
  }
  const cards = [...sourceCards(state), ...state.cards]
  for (const card of cards) if (card.type !== 'post') emit({ t: 'card', card })
  const saved = await db.feedbackSaveAiReply(runId, {
    text: answer.text.trim(), cards, model, usage: answer.usage, toolCalls: answer.toolCalls,
    handoff: state.handoff && { reason: state.handoff.reason, ruleId: state.handoff.ruleId },
  })
  if (saved.saved && state.handoff) emit({ t: 'handoff' })
  emit({ t: 'done' })
}

export const turnState = (): TurnState => ({ read: new Map(), readPages: new Map(), cited: [], citedPages: [], cards: [], handoff: null })

/** The system prompt and the history, as the model reads them. */
export const turnMessages = (context: Omit<AgentContext, 'run'>): ChatMessage[] => [
  { role: 'system', content: systemPrompt(context) },
  ...context.history.map((message): ChatMessage => message.role === 'visitor' ? { role: 'user', content: message.body }
    : message.role === 'system' ? { role: 'user', content: `[system note: ${message.body}]` }
      : { role: 'assistant', content: message.role === 'staff' ? `[team member] ${message.body}` : withPosts(message.body, message.posts) }),
]

export type LoopResult = { text: string; usage: { input: number; output: number }; toolCalls: number; rounds: number }

/**
 * The model with tools, shared by a visitor's turn and an admin's test: at most 6 tool rounds and 90 seconds, a hand-off
 * alone, and its notice added to the text. `tool` runs one call; a provider error or the timeout throws.
 */
export async function modelLoop(provider: ProviderConfig, messages: ChatMessage[], state: TurnState, emit: (event: AgentEvent) => void,
  tool: (name: string, args: string) => Promise<string>): Promise<LoopResult> {
  const usage = { input: 0, output: 0 }
  let text = ''
  let toolCalls = 0
  let rounds = 0
  const signal = AbortSignal.timeout(TURN_TIMEOUT_MS)
  for (let round = 0; ; round++) {
    const last = round >= MAX_TOOL_ROUNDS
    rounds++
    const result = await complete(provider, messages, last ? [] : TOOLS, delta => {
      text += delta
      emit({ t: 'delta', text: delta })
    }, signal)
    usage.input += result.usage.input
    usage.output += result.usage.output
    if (!result.toolCalls.length) break
    messages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls })
    const alone = result.toolCalls.length === 1
    for (const call of result.toolCalls) {
      toolCalls++
      const name = call.function.name
      if (TOOL_STATUS[name]) emit({ t: 'status', text: TOOL_STATUS[name] })
      const output = name === 'handoff_to_human' && !alone
        ? JSON.stringify({ error: 'handoff_to_human must be called alone. Call it again by itself if still needed.' })
        : await tool(name, call.function.arguments)
      messages.push({ role: 'tool', tool_call_id: call.id, content: output })
    }
    if (state.handoff) break
  }
  if (state.handoff) {
    const notice = state.handoff.notice
    emit({ t: 'delta', text: (text ? '\n\n' : '') + notice })
    text += (text ? '\n\n' : '') + notice
  }
  return { text, usage, toolCalls, rounds }
}

/** An earlier AI reply as the model reads it again: with the feedback it recorded, so that is not recorded twice. */
const withPosts = (body: string, posts: { post_id: number; title: string; action: string }[]) => posts.length
  ? `${body}\n\n[Recorded in this reply: ${posts.map(post => `post ${post.post_id} "${post.title.replace(/"/g, '')}" (${post.action})`).join('; ')}]`
  : body

import { DurableObject } from 'cloudflare:workers'
import { Agent, type AgentMessage } from '@earendil-works/pi-agent-core'
import { createModels, createProvider, type Model } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { database } from '@/server/db'
import { AI_NOT_CONFIGURED, type AiConfig } from '@/features/ai/contract'
import { createTools } from '@/features/meals/agent-tools'
import { ATTACHMENTS_MARKER, type ChatEvent, type ChatMessage, type ChatRow, type ContentBlock } from '@/features/meals/types'

/** A chat session ends after this much inactivity; the next message starts a fresh one. */
const SESSION_GAP_MS = 6 * 60 * 60 * 1000
/** History is read in pages of this many rows, newest first. */
const PAGE_ROWS = 40
/** Upper bound on the rows handed to the agent as history. */
const MAX_SESSION_ROWS = 1000
/** Thrown when a turn is already running. The route maps it to 409. */
export const BUSY_MESSAGE = 'Giliran sebelumnya masih berjalan. Tunggu sebentar.'

type ChatRaw = { id: number; message: string; created_at: number }

export interface ChatInput {
  text: string
  fileIds: string[]
  timeZone: string
}

function systemPrompt(timeZone: string) {
  const now = new Date()
  const date = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(now)
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(now)
  return `You are a meal-planning assistant. You manage the user's recipes, meal plan, grocery lists, and pantry using your tools.

Today is ${weekday}, ${date} (${timeZone}).

How to work:
- Data lives only in the tools. Look things up before answering questions about it, and never invent ids.
- When the user mentions a recipe, meal, list, or pantry item that may already exist, search first and update rather than duplicate.
- Save recipes with structured ingredients (numeric quantity, unit, name) so they can be scaled and added to grocery lists.
- When the user attaches files, call view_file to read them. When you transcribe a recipe from a file, pass its file_id to create_recipe.
- Link things: plan meals with recipe_id, and set recipe_id on grocery items bought for a recipe.
- Before building a grocery list for planned meals, check the pantry and leave out what the user already has, unless they ask otherwise.
- Make the changes the user asks for without asking for confirmation, except before deleting things they did not mention.
- Keep replies short. The user sees every object you create or change in a side pane, so summarise instead of repeating whole recipes or lists.
- Reply in the language the user writes in.`
}

/** Image bytes stay in R2, not in chat history. */
function forStorage(message: ChatMessage): ChatMessage {
  if (message.role !== 'toolResult') return message
  return {
    ...message,
    content: message.content.map((block): ContentBlock =>
      block.type === 'image' ? { type: 'text', text: '[Image omitted from history. Call view_file again to see it.]' } : block),
  }
}

/**
 * One object per user. It owns the user's chat history (its own SQLite) and runs the agent. The agent's
 * tools call the shared `Db` object over RPC. A turn keeps running and is saved even if the browser
 * disconnects: the stream returned to the caller is only a sink for progress events.
 */
export class Chat extends DurableObject<Cloudflare.Env> {
  private running = false

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.createSchema()
  }

  private createSchema() {
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`)
  }

  /**
   * Messages of the current session: the run since the last gap longer than SESSION_GAP_MS, or none once that
   * gap has passed. Reads newest first in small pages and stops at the gap, so the cost follows the size of the
   * session, not of the whole history (SQLite rows read are billed on the Free plan). MAX_SESSION_ROWS bounds a
   * session that never pauses.
   */
  session(): ChatRow[] {
    const sql = this.ctx.storage.sql
    const rows: ChatRaw[] = []
    let newer = Date.now() // the gap is measured from now for the newest message, then between neighbours
    let before = Number.MAX_SAFE_INTEGER
    while (rows.length < MAX_SESSION_ROWS) {
      const page = sql.exec<ChatRaw>('SELECT id, message, created_at FROM chat_messages WHERE id < ? ORDER BY id DESC LIMIT ?', before, PAGE_ROWS).toArray()
      for (const row of page) {
        if (newer - row.created_at > SESSION_GAP_MS) return rows.reverse().map(toRow)
        rows.push(row)
        newer = row.created_at
      }
      if (page.length < PAGE_ROWS) break
      before = page[page.length - 1].id
    }
    return rows.reverse().map(toRow)
  }

  private append(message: ChatMessage): ChatRow {
    return toRow(this.ctx.storage.sql.exec<ChatRaw>(
      'INSERT INTO chat_messages (message, created_at) VALUES (?, ?) RETURNING id, message, created_at', JSON.stringify(message), Date.now()).one())
  }

  /** Starts a fresh conversation by deleting the history. Refused while a turn is running, which would otherwise save into the emptied history. */
  reset(): void {
    if (this.running) throw new Error(BUSY_MESSAGE)
    this.ctx.storage.sql.exec('DELETE FROM chat_messages')
  }

  /** Deletes this user's chat history. Called when the account is deleted. */
  erase() {
    this.ctx.storage.deleteAll()
    this.createSchema() // the instance stays in memory until it is evicted
  }

  /** Starts one turn and returns a server-sent-event stream of its progress. Throws if a turn is already running. */
  async send(userId: number, input: ChatInput): Promise<ReadableStream<Uint8Array>> {
    if (this.running) throw new Error(BUSY_MESSAGE)
    this.running = true
    const { readable, writable } = new TransformStream<Uint8Array>()
    const writer = writable.getWriter()
    const encoder = new TextEncoder()
    // Writes are chained so events reach the client in the order they were emitted; a closed reader is ignored.
    let writes: Promise<unknown> = Promise.resolve()
    const write = (chunk: string) => { writes = writes.then(() => writer.write(encoder.encode(chunk))).catch(() => {}) }
    const emit = (event: ChatEvent) => write(`data: ${JSON.stringify(event)}\n\n`)
    const ping = setInterval(() => write(': ping\n\n'), 15_000)

    void (async () => {
      try {
        await this.run(userId, input, emit)
        emit({ type: 'done' })
      } catch (error) {
        console.error(error)
        emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      } finally {
        clearInterval(ping)
        this.running = false
        await writes
        await writer.close().catch(() => {})
      }
    })()
    return readable
  }

  private async run(userId: number, input: ChatInput, emit: (event: ChatEvent) => void) {
    const db = database(this.env)
    // The connection settings live in Db, so they are read at the start of every turn: a change in /admin/settings applies to the next message.
    const config = await db.aiConfig()
    if (!config.apiKey || !config.baseUrl) throw new Error(AI_NOT_CONFIGURED)
    const apiKey = config.apiKey
    const attached = await Promise.all(input.fileIds.map((id) => db.mealsGetFile(userId, id)))
    const text = attached.length
      ? `${input.text}${ATTACHMENTS_MARKER}${attached.map((f) => `- ${f.name} (file_id: ${f.id}, ${f.contentType})`).join('\n')}`
      : input.text

    const models = createModels()
    const model = this.model(config)
    models.setProvider(createProvider({
      id: 'ai',
      name: 'AI provider',
      auth: { apiKey: { name: 'API key', resolve: async () => ({ auth: { apiKey } }) } },
      models: [model],
      api: openAICompletionsApi(),
    }))

    const agent = new Agent({
      initialState: {
        systemPrompt: systemPrompt(input.timeZone),
        model,
        thinkingLevel: 'off',
        tools: createTools(userId, { db, files: this.env.FILES }),
        messages: this.session().map((row) => row.message as AgentMessage),
      },
      // Retries the request before the stream starts on network errors, 408/409/429 and 5xx (e.g. a 502 from the
      // provider's proxy), with backoff of about 0.5s, 1s, 2s, up to the setting ai.maxRetries. A stream that fails midway is not retried.
      streamFn: (model, context, options) => models.streamSimple(model, context, { ...options, maxRetries: config.maxRetries }),
    })

    agent.subscribe(async (event) => {
      switch (event.type) {
        case 'message_start':
          if (event.message.role === 'assistant') emit({ type: 'assistant_start' })
          break
        case 'message_update': {
          const e = event.assistantMessageEvent
          if (e.type === 'text_delta' || e.type === 'thinking_delta') {
            emit({ type: 'delta', kind: e.type === 'text_delta' ? 'text' : 'thinking', contentIndex: e.contentIndex, delta: e.delta })
          }
          break
        }
        case 'message_end': {
          const message = event.message as ChatMessage
          if (message.role === 'user' || message.role === 'assistant' || message.role === 'toolResult') {
            emit({ type: 'row', row: this.append(forStorage(message)) })
          }
          break
        }
        case 'tool_execution_start':
          emit({ type: 'tool_start', toolCallId: event.toolCallId, toolName: event.toolName, args: event.args })
          break
        case 'tool_execution_end':
          emit({ type: 'tool_end', toolCallId: event.toolCallId, isError: event.isError, details: event.isError ? null : event.result.details })
          break
      }
    })

    await agent.prompt({ role: 'user', content: text, timestamp: Date.now() })
  }

  /** An OpenAI-compatible chat-completions endpoint, configured by the AI settings. */
  private model(config: AiConfig): Model<'openai-completions'> {
    return {
      id: config.model,
      name: config.model,
      api: 'openai-completions',
      provider: 'ai',
      baseUrl: config.baseUrl,
      reasoning: false,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: config.contextWindow,
      maxTokens: config.maxTokens,
      compat: {
        supportsStore: false,
        supportsDeveloperRole: false,
        supportsReasoningEffort: false,
        supportsStrictMode: false,
        maxTokensField: 'max_tokens',
      },
    }
  }
}

const toRow = (r: ChatRaw): ChatRow => ({
  id: String(r.id),
  createdAt: new Date(r.created_at).toISOString(),
  message: JSON.parse(r.message),
})

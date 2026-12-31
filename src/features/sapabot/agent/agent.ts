// Per-conversation AI agent Durable Object (docs/sapabot/SPEC.md).
// One instance per `channel:channelUserId`: stores each message in `Db` as it arrives, buffers rapid messages via alarm,
// executes up to 6 LLM + tool rounds, and sends chunked replies back through the channel adapter.
import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import {
  attachmentLine, type AiCall, type ChannelConfig, type ChannelId, type IncomingAttachment, type IncomingMessage, type ModelTier, type ReceivedMessage,
} from '../contract'
import { NEW_MEMORY, type AutoMemory } from '../auto/limits'
import { DAILY_CAP_MESSAGE, SPAM_SNOOZE_MS } from '../conversations'
import { sendErrorOf } from '../channels/send-error'
import { fetchInTime, notifyTicket, sendChannelReply, sendFixedReply } from '../channels/sender'
import { acknowledgeTelegramPress } from '../channels/telegram'
import { transcribeAudio } from '../media/transcribe'
import { applyBudgetGuard, costOfUsage } from '../pricing'
import { chunkReply } from '../replies/chunker'
import { completeWithFailover, type ChatMessage } from './client'
import { attachmentsNote, buildSystemPrompt, chatHistory, customerMemory, fixedRepliesNote } from './prompt'
import { resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier } from './provider'
import { enabledToolDefinitions, executeTool } from './tools'
import { answerWithTools, ROUND_TIMEOUT_MS } from './turn'

const STATE_KEY = 'agent_state'
const FAILED_REPLY = 'Maaf, terjadi gangguan sementara di sisi kami. Silakan coba lagi beberapa saat.'

/** How many rows of the conversation the AI may see, and how many messages they become once a burst is joined. */
const HISTORY_ROWS = 40
const HISTORY_MESSAGES = 20

/** How many handled deliveries the agent remembers. An older one is still known by its message row. */
const DELIVERIES_KEPT = 50

/** A stored customer message that waits for the AI. Without `id` it comes from v0.1.0, which stored it only when answering. */
type PendingMessage = { id?: string; text: string; receivedAt: number }

export interface AgentBufferState {
  conversationId: string | null
  channel: ChannelId | ''
  channelUserId: string
  pendingMessages: PendingMessage[]
  toolCallsInLast2Turns: number
  lastSearchKbScore: number
  imageRetryCount: number
  /** The channel's ids of the last deliveries handled, newest last. Missing in the state of v0.1.0. */
  deliveries: string[]
  /** What the auto replies remember of the conversation. Missing in the state of v0.1.1. */
  auto: AutoMemory
}

const DEFAULT_STATE: AgentBufferState = {
  conversationId: null,
  channel: '',
  channelUserId: '',
  pendingMessages: [],
  toolCallsInLast2Turns: 0,
  lastSearchKbScore: 1,
  imageRetryCount: 0,
  deliveries: [],
  auto: NEW_MEMORY,
}

type TurnState = AgentBufferState & { conversationId: string; channel: ChannelId }

type IngestResult = { acknowledged: true; ignored?: true; paused?: true; duplicate?: true }

export class SapabotAgent extends DurableObject<Cloudflare.Env> {
  /** The last in line: what changes the auto replies' memory runs one at a time, messages in order of arrival. */
  #line: Promise<unknown> = Promise.resolve()
  /** The messages a running AI turn is answering. They stay in the buffer until the answer is stored. */
  #answering = new Set<string>()

  async ping(): Promise<{ ok: true }> {
    return { ok: true }
  }

  private async loadState(): Promise<AgentBufferState> {
    const saved = await this.ctx.storage.get<AgentBufferState>(STATE_KEY)
    return saved ? { ...DEFAULT_STATE, ...saved } : { ...DEFAULT_STATE }
  }

  /**
   * Changes the state as it is now. An AI turn and new messages run at the same time, so neither may save a copy it read
   * before waiting for something else. `change` must not wait: nothing else runs between the read and the write.
   */
  private async updateState(change: (state: AgentBufferState) => void): Promise<AgentBufferState> {
    const state = await this.loadState()
    change(state)
    await this.ctx.storage.put(STATE_KEY, state)
    return state
  }

  /** Called by webhook routes when a message arrives for this `(channel, channelUserId)`. Does not wait for an AI turn. */
  ingest(payload: IncomingMessage): Promise<IngestResult> {
    return this.inLine(() => this.receive(payload))
  }

  private inLine<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#line.then(run)
    this.#line = result.catch(() => {})
    return result
  }

  private async receive(payload: IncomingMessage): Promise<IngestResult> {
    const db = database(this.env)
    const { deliveryId } = payload
    // A delivery counts as handled once its message is stored, and is saved together with the buffer: when something
    // fails before that, the channel's next try goes through.
    const handled = (state: AgentBufferState) => {
      if (deliveryId) state.deliveries = [...state.deliveries, deliveryId].slice(-DELIVERIES_KEPT)
    }
    if (deliveryId && (await this.loadState()).deliveries.includes(deliveryId)) {
      await this.acknowledgePress(payload)
      return { acknowledged: true, duplicate: true }
    }

    // Owner replied directly (e.g. GOWA is_from_me) → pause bot for 1 hour
    if (payload.isOwnerMessage) {
      const conv = await db.sapabotGetOrCreateConv(payload.channel, payload.channelUserId, payload.displayName)
      await db.sapabotSetConvPaused(conv.id, Date.now() + SPAM_SNOOZE_MS)
      await this.updateState(handled)
      return { acknowledged: true, paused: true }
    }

    const { content, unreadable } = await this.readContent(payload)
    if (!content) return { acknowledged: true, ignored: true }

    const { auto } = await this.storeOldPending()
    const message = await db.sapabotReceive({
      channel: payload.channel,
      channelUserId: payload.channelUserId,
      waUserId: payload.waUserId,
      displayName: payload.displayName,
      content,
      typed: !payload.audioUrl && !payload.attachment,
      unreadable,
      photoId: payload.attachment?.photoId,
      press: payload.press,
      deliveryId,
      sentAt: payload.sentAt,
      auto,
    })

    const state = await this.updateState(state => {
      handled(state)
      if (message.next === 'late' || message.next === 'duplicate') return
      state.conversationId = message.conversationId
      state.channel = payload.channel
      state.channelUserId = payload.channelUserId
      state.auto = message.auto
      // In a pause the team answers: nothing waits for the AI any more. Everything is in the history when it returns.
      if (message.next === 'paused' || message.dropWaiting) state.pendingMessages = []
      else if (message.next === 'answer' && state.pendingMessages.every(m => m.id !== message.messageId)) {
        state.pendingMessages = [...state.pendingMessages, { id: message.messageId, text: content, receivedAt: message.createdAt }]
      }
    })
    const silent = message.next === 'paused' && message.replies.length === 0
    await this.acknowledgePress(payload, silent ? 'Tim kami sedang menangani percakapan ini.' : undefined)
    if (message.next === 'duplicate') return { acknowledged: true, duplicate: true }
    if (message.next === 'late') return { acknowledged: true }

    // The alarm first: it must be set even when a send hangs.
    if (message.next === 'answer') await this.setBufferAlarm(state, message.bufferSeconds)
    await this.sendFixed(payload, message)
    return message.next === 'paused' ? { acknowledged: true, paused: true } : { acknowledged: true }
  }

  private async acknowledgePress({ pressId }: IncomingMessage, notice?: string): Promise<void> {
    if (!pressId) return
    const { telegramBotToken } = await database(this.env).sapabotChannelConfig()
    await acknowledgeTelegramPress(pressId, telegramBotToken, notice)
  }

  private async setBufferAlarm(state: AgentBufferState, bufferSeconds: number): Promise<void> {
    const now = Date.now()
    const bufferMs = Math.max(1, bufferSeconds) * 1000
    const oldestAt = state.pendingMessages.find(m => !this.#answering.has(m.id ?? ''))?.receivedAt ?? now
    // Stranded-message rescue: if oldest buffered message waited > 2x buffer window, fire almost immediately
    const delayMs = now - oldestAt > bufferMs * 2 ? 500 : bufferMs
    await this.ctx.storage.setAlarm(now + delayMs)
  }

  /**
   * Sends fixed replies, each in one message. They are stored and the delivery counts as handled, so a refused send is not
   * tried again: the reason is kept with the message. Then tells the owner, when the team is called.
   */
  private async sendFixed(
    { channel, channelUserId }: Pick<IncomingMessage, 'channel' | 'channelUserId'>,
    { replies, alert, conversationId }: Pick<ReceivedMessage, 'replies' | 'alert' | 'conversationId'>,
  ): Promise<void> {
    if (replies.length === 0 && !alert) return
    const db = database(this.env)
    const channelCfg = await db.sapabotChannelConfig()
    for (const reply of replies) {
      try {
        const waId = await sendFixedReply(channel, channelUserId, reply, channelCfg, fetchInTime())
        if (waId) await this.keepWaId(waId, reply.id, channelCfg)
      } catch (err) {
        const error = sendErrorOf(err, channelCfg)
        console.error('[SapabotAgent] fixed reply not sent:', error)
        const failedAlert = await db.sapabotSetSendError(reply.id, error)
        if (failedAlert) await notifyTicket(this.env, channelCfg, failedAlert, failedAlert.conversationId)
      }
    }
    if (alert) await notifyTicket(this.env, channelCfg, alert, conversationId)
  }

  /** Nobody could answer these messages: the text for that, a menu, and a ticket for the team (SPEC 7.6). */
  private async answerWithoutAi(state: TurnState, failed: boolean): Promise<void> {
    const { conversationId, pendingMessages: turn } = state
    await this.inLine(async () => {
      const { auto } = await this.loadState()
      const result = await database(this.env).sapabotNoAnswer({
        conversationId, messageId: turn[0]!.id!, text: turn.map(m => m.text).join('\n'), failed, auto,
      })
      await this.updateState(current => { current.auto = result.auto })
      await this.sendFixed(state, { ...result, conversationId })
    })
  }

  /** The text of a message: typed, transcribed from a voice note, or the line that stands for an attachment, with its caption. */
  private async readContent(payload: IncomingMessage): Promise<{ content: string; unreadable?: string }> {
    const typed = payload.text?.trim() ?? ''
    let attachment: IncomingAttachment | undefined = payload.attachment
    if (payload.audioUrl) {
      try {
        const { telegramBotToken } = await database(this.env).sapabotChannelConfig()
        const spoken = await transcribeAudio(payload.audioUrl, this.env, telegramBotToken)
        if (spoken) return { content: typed ? `${typed}\n${spoken}` : spoken }
      } catch (err) {
        console.error('[SapabotAgent] transcription failed:', err)
      }
      attachment = { what: 'pesan suara' }
    }
    if (!attachment) return { content: typed }
    const line = attachmentLine(attachment)
    return typed ? { content: `${line}\n${typed}` } : { content: line, unreadable: attachment.what }
  }

  /**
   * Stores what v0.1.0 left in the buffer (it stored messages only when answering them). The ids are derived from the
   * buffer, so a repeat after a failure, or at the same time from a message and an alarm, stores nothing twice.
   */
  private async storeOldPending(): Promise<AgentBufferState> {
    const state = await this.loadState()
    const { conversationId } = state
    if (!conversationId || state.pendingMessages.every(m => m.id)) return state
    const oldId = (m: PendingMessage, index: number) => m.id ?? `${conversationId}:v0.1.0:${m.receivedAt}:${index}`
    for (const [index, m] of state.pendingMessages.entries()) {
      if (m.id) continue
      await database(this.env).sapabotAppendMessage({
        conversationId, role: 'user', content: m.text, id: oldId(m, index), createdAt: m.receivedAt,
      })
    }
    return this.updateState(current => {
      current.pendingMessages = current.pendingMessages.map((m, index) => ({ ...m, id: oldId(m, index) }))
    })
  }

  override async alarm(): Promise<void> {
    await this.processBuffer()
  }

  /**
   * Answers the buffered messages with the multi-round LLM + tool loop, stores the reply + usage, and delivers chunked
   * bubbles via the channel adapter. Messages leave the buffer only when that is decided: after a restart in between,
   * the alarm runs again and finds them.
   */
  async processBuffer(): Promise<{ processed: boolean; reply?: string }> {
    const state = await this.storeOldPending()
    const turn = state.pendingMessages
    const { conversationId, channel } = state
    if (turn.length === 0 || !conversationId || !channel) return { processed: false }

    const ids = new Set(turn.map(m => m.id!))
    this.#answering = ids
    try {
      return await this.answerTurn({ ...state, conversationId, channel }, ids, change =>
        this.updateState(current => {
          current.pendingMessages = current.pendingMessages.filter(m => !ids.has(m.id ?? ''))
          Object.assign(current, change)
        }),
      )
    } finally {
      this.#answering = new Set()
    }
  }

  /** `done` takes the turn's messages out of the buffer, and saves what the next turn wants to know about this one. */
  private async answerTurn(
    state: TurnState,
    ids: Set<string>,
    done: (change?: Partial<AgentBufferState>) => Promise<unknown>,
  ): Promise<{ processed: boolean; reply?: string }> {
    const { conversationId: convId, channel, pendingMessages: turn } = state
    const combined = turn.map(m => m.text).join('\n').trim()
    const db = database(this.env)

    const start = await db.sapabotStartTurn(convId)
    if (start !== 'go') {
      await done()
      if (start !== 'paused') await this.send(state, start.overLimit, [DAILY_CAP_MESSAGE], 0, await db.sapabotChannelConfig())
      return { processed: false }
    }

    const [rows, aiCfg, behavior, channelCfg, customerFacts, learnedLessons] = await Promise.all([
      db.sapabotLastMessages(convId, HISTORY_ROWS),
      db.sapabotAiConfig(),
      db.sapabotAgentBehavior(),
      db.sapabotChannelConfig(),
      db.sapabotCustomerFacts(convId, 8),
      db.sapabotGetLessons(),
    ])

    let tier: ModelTier =
      aiCfg.modelOverride === 'fast' || aiCfg.modelOverride === 'smart'
        ? aiCfg.modelOverride
        : selectTier({
            toolCallsInLast2Turns: state.toolCallsInLast2Turns,
            lastUserText: combined,
            botLanguage: behavior.botLanguage,
            hasImage: false,
            imageRetryCount: state.imageRetryCount,
            lastSearchKbScore: state.lastSearchKbScore,
          })

    const budget = applyBudgetGuard(tier, aiCfg.monthSpentUsd, aiCfg.monthlyBudgetUsd)
    tier = budget.tier

    const primary = resolvePrimaryEndpoint(aiCfg, tier)
    if (!primary) {
      await this.answerWithoutAi(state, false)
      await done()
      return { processed: false }
    }
    const fallback = resolveFallbackEndpoint(aiCfg, tier)

    const tools = enabledToolDefinitions(behavior.disabledTools)
    const systemPrompt = buildSystemPrompt(behavior, {
      enabledTools: tools.map(t => t.function.name),
      learnedLessons,
    })
    const systemBlocks = [systemPrompt, ...customerMemory(customerFacts)]

    // The turn's messages come last, once. Customer messages written since are answered in the next turn, unless a fixed
    // reply answered them already: then both are history.
    const since = turn[0]!.receivedAt
    const earlier = rows.filter(m => !ids.has(m.id) && !(m.role === 'user' && m.created_at >= since && !m.auto_ref))
    systemBlocks.push(...fixedRepliesNote(earlier), ...attachmentsNote([...earlier.map(m => m.content), combined]))
    const chatMessages: ChatMessage[] = chatHistory([...earlier, { role: 'user', content: combined }]).slice(-HISTORY_MESSAGES)

    let assistantText = ''
    const calls: AiCall[] = []
    let usedModelId = primary.modelId
    const toolCallsMade: { toolName: string; input: unknown }[] = []
    let bestKbScore = state.lastSearchKbScore
    let ownPause: number | null = null
    let failed = false

    try {
      const answer = await answerWithTools({
        system: systemBlocks,
        messages: chatMessages,
        tools,
        temperature: aiCfg.temperature,
        ask: request => completeWithFailover(primary, fallback, request, {
          signal: AbortSignal.timeout(ROUND_TIMEOUT_MS),
          onUsage: call => {
            calls.push(call)
            usedModelId = call.model
          },
        }),
        useTool: async (name, rawArgs) => {
          const { output, parsedArgs } = await executeTool(name, rawArgs, {
            env: this.env,
            conversationId: convId,
            channelUserId: state.channelUserId,
            channelCfg,
            onKbScore: score => {
              bestKbScore = score
            },
            onPause: until => {
              ownPause = until
            },
          })
          toolCallsMade.push({ toolName: name, input: parsedArgs })
          return output
        },
      })
      if (answer.noAnswer) {
        failed = true
        assistantText = FAILED_REPLY
      } else {
        assistantText = answer.text
      }
      usedModelId = answer.modelId
    } catch (err) {
      console.error('[SapabotAgent] LLM turn failed:', err)
      failed = true
      assistantText = FAILED_REPLY
    }

    const total = (key: keyof AiCall['usage']) => calls.reduce((sum, { usage }) => sum + usage[key], 0)
    const messageId = await db.sapabotFinishTurn(
      {
        conversationId: convId,
        role: 'assistant',
        content: assistantText,
        toolCalls: toolCallsMade,
        modelUsed: usedModelId,
        inputTokens: total('input'),
        outputTokens: total('output'),
        cachedInputTokens: total('cached'),
        costUsd: calls.reduce((sum, { model, usage }) => sum + costOfUsage(model, usage, aiCfg.customPrices), 0),
      },
      ownPause,
      calls,
    )
    await done({ toolCallsInLast2Turns: toolCallsMade.length, lastSearchKbScore: bestKbScore })
    // A pause began while the AI worked: the team has the conversation now.
    if (!messageId) return { processed: false }

    await this.send(state, messageId, chunkReply(assistantText, behavior.maxChunks), behavior.interChunkDelayMs, channelCfg)
    if (failed) await this.answerWithoutAi(state, true)
    return { processed: true, reply: assistantText }
  }

  /** For WhatsApp's later report about it. The message is out: a database that is out of reach must not call it failed. */
  private async keepWaId(waId: string, messageId: string, channelCfg: ChannelConfig, part?: number, parts?: number): Promise<void> {
    try {
      const alert = await database(this.env).sapabotKeepWaId(waId, messageId, part, parts)
      if (alert) await notifyTicket(this.env, channelCfg, alert, alert.conversationId)
    } catch (err) {
      console.error('[SapabotAgent] WhatsApp id not kept:', err)
    }
  }

  /** The reply is stored already: a refused send is not repeated, and its reason is kept with the message. */
  private async send(
    to: { channel: ChannelId; channelUserId: string },
    messageId: string,
    chunks: string[],
    interChunkDelayMs: number,
    channelCfg: ChannelConfig,
  ): Promise<void> {
    if (chunks.length === 0) return
    const { channel, channelUserId } = to
    try {
      const onSent = (waId: string, part: number, parts: number) => this.keepWaId(waId, messageId, channelCfg, part, parts)
      await sendChannelReply({ channel, channelUserId, chunks, interChunkDelayMs, onSent }, channelCfg, fetchInTime())
    } catch (err) {
      const error = sendErrorOf(err, channelCfg)
      console.error('[SapabotAgent] reply not sent:', error)
      const alert = await database(this.env).sapabotSetSendError(messageId, error)
      if (alert) await notifyTicket(this.env, channelCfg, alert, alert.conversationId)
    }
  }
}

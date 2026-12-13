// Per-conversation AI agent Durable Object (docs/sapabot/SPEC.md).
// One instance per `channel:channelUserId`: buffers rapid messages via alarm, runs anti-spam,
// executes up to 6 LLM + tool rounds, and sends chunked replies back through the channel adapter.
import { DurableObject } from 'cloudflare:workers'
import { database } from '@/server/db'
import type { ChannelId, IncomingMessage, ModelTier } from '../contract'
import { DAILY_CAP_MESSAGE, DAILY_CAP_SNOOZE_MS, SPAM_SNOOZE_MS } from '../conversations'
import { sendChannelReply } from '../channels/sender'
import { maskTelegramToken } from '../channels/shared'
import { transcribeAudio } from '../media/transcribe'
import { applyBudgetGuard, costOfUsage } from '../pricing'
import { chunkReply } from '../replies/chunker'
import { completeWithFailover, type ChatMessage } from './client'
import { buildSystemPrompt } from './prompt'
import { resolveFallbackEndpoint, resolvePrimaryEndpoint, selectTier } from './provider'
import { enabledToolDefinitions, executeTool } from './tools'

const STATE_KEY = 'agent_state'
const MAX_TOOL_ROUNDS = 6

export interface AgentBufferState {
  conversationId: string | null
  channel: ChannelId | ''
  channelUserId: string
  pendingMessages: { text: string; receivedAt: number }[]
  toolCallsInLast2Turns: number
  lastSearchKbScore: number
  imageRetryCount: number
}

const DEFAULT_STATE: AgentBufferState = {
  conversationId: null,
  channel: '',
  channelUserId: '',
  pendingMessages: [],
  toolCallsInLast2Turns: 0,
  lastSearchKbScore: 1,
  imageRetryCount: 0,
}

export class SapabotAgent extends DurableObject<Cloudflare.Env> {
  async ping(): Promise<{ ok: true }> {
    return { ok: true }
  }

  private async loadState(): Promise<AgentBufferState> {
    const saved = await this.ctx.storage.get<AgentBufferState>(STATE_KEY)
    return saved ? { ...DEFAULT_STATE, ...saved } : { ...DEFAULT_STATE }
  }

  private async saveState(state: AgentBufferState): Promise<void> {
    await this.ctx.storage.put(STATE_KEY, state)
  }

  /**
   * Called by webhook routes when a message arrives for this `(channel, channelUserId)`.
   * Handles owner takeover pause, anti-spam, audio transcription, and debounce alarm arming.
   */
  async ingest(payload: IncomingMessage): Promise<{ acknowledged: true; ignored?: boolean; paused?: boolean }> {
    const db = database(this.env)
    const conv = await db.sapabotGetOrCreateConv(payload.channel, payload.channelUserId, payload.displayName)

    const state = await this.loadState()
    state.conversationId = conv.id
    state.channel = payload.channel
    state.channelUserId = payload.channelUserId

    // Owner replied directly (e.g. GOWA is_from_me) → pause bot for 1 hour
    if (payload.isOwnerMessage) {
      await db.sapabotSetConvPaused(conv.id, Date.now() + SPAM_SNOOZE_MS)
      await this.saveState(state)
      return { acknowledged: true, paused: true }
    }

    // Conversation paused → stay silent
    if (await db.sapabotIsConvPaused(conv.id)) {
      await this.saveState(state)
      return { acknowledged: true, ignored: true }
    }

    // Anti-spam & daily cap checks for plain text turns
    if (payload.text && !payload.audioUrl && !payload.imageUrl) {
      try {
        const spam = await db.sapabotCheckSpam(conv.id, payload.text)
        if (spam.repeatSpam) {
          await db.sapabotSetConvPaused(conv.id, Date.now() + SPAM_SNOOZE_MS)
          await this.saveState(state)
          return { acknowledged: true, ignored: true }
        }
        if (spam.overDailyCap) {
          await db.sapabotSetConvPaused(conv.id, Date.now() + DAILY_CAP_SNOOZE_MS)
          await db.sapabotAppendMessage({ conversationId: conv.id, role: 'assistant', content: DAILY_CAP_MESSAGE })
          const channelCfg = await db.sapabotChannelConfig()
          await sendChannelReply(
            { channel: payload.channel, channelUserId: payload.channelUserId, chunks: [DAILY_CAP_MESSAGE] },
            channelCfg,
          ).catch(err => console.error('[SapabotAgent] daily cap reply failed:', err))
          await this.saveState(state)
          return { acknowledged: true, ignored: true }
        }
      } catch (err) {
        console.warn('[SapabotAgent] spam check failed:', err)
      }
    }

    // Media preprocessing
    let processedText = payload.text?.trim() ?? ''
    if (payload.audioUrl) {
      try {
        const channelCfg = await db.sapabotChannelConfig()
        const tr = await transcribeAudio(payload.audioUrl, this.env, channelCfg.telegramBotToken)
        processedText = processedText
          ? `${processedText}\n${tr.text || '(audio tanpa transkripsi)'}`
          : tr.text || '(audio tanpa transkripsi)'
      } catch (err) {
        console.error('[SapabotAgent] transcription failed:', err)
        processedText = processedText || '(tidak dapat memahami pesan suara)'
      }
    }

    let hasImage = false
    if (payload.imageUrl) {
      hasImage = true
      processedText = `${processedText || '(pelanggan mengirim gambar)'}\n[IMAGE_URL: ${maskTelegramToken(payload.imageUrl)}]`
    }

    if (!processedText) {
      await this.saveState(state)
      return { acknowledged: true, ignored: true }
    }

    const now = Date.now()
    state.pendingMessages = [...state.pendingMessages, { text: processedText, receivedAt: now }]
    if (hasImage) state.imageRetryCount = 0
    await this.saveState(state)

    const behavior = await db.sapabotAgentBehavior()
    if (behavior.botPaused) {
      return { acknowledged: true, paused: true }
    }

    const bufferMs = Math.max(1, behavior.bufferSeconds) * 1000
    const oldestAt = state.pendingMessages[0]?.receivedAt ?? now
    // Stranded-message rescue: if oldest buffered message waited > 2x buffer window, fire almost immediately
    const delayMs = now - oldestAt > bufferMs * 2 ? 500 : bufferMs
    await this.ctx.storage.setAlarm(now + delayMs)

    return { acknowledged: true }
  }

  override async alarm(): Promise<void> {
    await this.processBuffer()
  }

  /**
   * Drains buffered user messages, executes the multi-round LLM + tool loop,
   * persists the reply + usage, and delivers chunked bubbles via the channel adapter.
   */
  async processBuffer(): Promise<{ processed: boolean; reply?: string }> {
    const state = await this.loadState()
    const buffered = [...state.pendingMessages]
    state.pendingMessages = []
    await this.saveState(state)

    if (buffered.length === 0 || !state.conversationId || !state.channel) {
      return { processed: false }
    }

    const combined = buffered
      .map(m => m.text)
      .join('\n')
      .trim()
    if (!combined) return { processed: false }

    const db = database(this.env)
    const convId = state.conversationId
    const channel = state.channel

    await db.sapabotAppendMessage({ conversationId: convId, role: 'user', content: combined })

    const [history, aiCfg, behavior, channelCfg, customerFacts, learnedLessons] = await Promise.all([
      db.sapabotLastMessages(convId, 20),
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
            hasImage: combined.includes('[IMAGE_URL:'),
            imageRetryCount: state.imageRetryCount,
            lastSearchKbScore: state.lastSearchKbScore,
          })

    const budget = applyBudgetGuard(tier, aiCfg.monthSpentUsd, aiCfg.monthlyBudgetUsd)
    tier = budget.tier

    const primary = resolvePrimaryEndpoint(aiCfg, tier)
    if (!primary) {
      console.warn('[SapabotAgent] AI provider not configured — skipping reply')
      return { processed: false }
    }
    const fallback = resolveFallbackEndpoint(aiCfg, tier)

    const tools = enabledToolDefinitions(behavior.disabledTools)
    const systemPrompt = buildSystemPrompt(behavior, {
      enabledTools: tools.map(t => t.function.name),
      learnedLessons,
    })
    const systemBlocks = [systemPrompt]
    if (customerFacts.length > 0) {
      systemBlocks.push(
        `<memori_pelanggan>\nFakta pelanggan dari percakapan sebelumnya:\n${customerFacts.map(f => `- ${f}`).join('\n')}\n</memori_pelanggan>`,
      )
    }

    const chatMessages: ChatMessage[] = history.map(m => ({
      role: (m.role === 'owner' ? 'assistant' : m.role === 'tool' ? 'user' : m.role) as 'user' | 'assistant',
      content: m.content,
    }))

    let assistantText = ''
    let totalInput = 0
    let totalCached = 0
    let totalOutput = 0
    let usedModelId = primary.modelId
    const toolCallsMade: { toolName: string; input: unknown }[] = []
    let bestKbScore = state.lastSearchKbScore

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const res = await completeWithFailover(
          primary,
          fallback,
          {
            system: systemBlocks,
            messages: chatMessages,
            tools,
            temperature: aiCfg.temperature,
          },
          { signal: AbortSignal.timeout(30_000) },
        )
        totalInput += res.usage.input
        totalCached += res.usage.cached
        totalOutput += res.usage.output
        usedModelId = res.modelId

        if (res.toolCalls.length === 0) {
          assistantText = res.content.trim()
          break
        }

        chatMessages.push({ role: 'assistant', content: res.content || null, tool_calls: res.toolCalls })
        for (const tc of res.toolCalls) {
          const exec = await executeTool(tc.function.name, tc.function.arguments, {
            env: this.env,
            conversationId: convId,
            channelUserId: state.channelUserId,
            channelCfg,
            onKbScore: s => {
              bestKbScore = s
            },
          })
          toolCallsMade.push({ toolName: tc.function.name, input: exec.parsedArgs })
          chatMessages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(exec.output),
          })
        }
      }
      if (!assistantText) {
        assistantText = 'Maaf, saya belum bisa memproses permintaan ini. Silakan coba lagi sebentar.'
      }
    } catch (err) {
      console.error('[SapabotAgent] LLM turn failed:', err)
      assistantText = 'Maaf, terjadi gangguan sementara di sisi kami. Silakan coba lagi beberapa saat.'
    }

    const costUsd = costOfUsage(usedModelId, { input: totalInput, cached: totalCached, output: totalOutput }, aiCfg.customPrices)
    await db.sapabotAppendMessage({
      conversationId: convId,
      role: 'assistant',
      content: assistantText,
      toolCalls: toolCallsMade,
      modelUsed: usedModelId,
      inputTokens: totalInput,
      outputTokens: totalOutput,
      cachedInputTokens: totalCached,
      costUsd,
    })

    state.toolCallsInLast2Turns = toolCallsMade.length
    state.lastSearchKbScore = bestKbScore
    await this.saveState(state)

    const chunks = chunkReply(assistantText, behavior.maxChunks)
    if (chunks.length > 0) {
      await sendChannelReply(
        {
          channel,
          channelUserId: state.channelUserId,
          chunks,
          interChunkDelayMs: behavior.interChunkDelayMs,
        },
        channelCfg,
      )
    }

    return { processed: true, reply: assistantText }
  }
}

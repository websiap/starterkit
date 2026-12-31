// Shared types and input validation for SapaBot (safe on client and server).
import type { AutoRow } from './auto/decide'
import type { AutoMemory } from './auto/limits'

export type LlmProvider = 'anthropic' | 'openai' | 'xai'
export type LlmProviderSetting = 'auto' | LlmProvider
export type FallbackProviderSetting = 'none' | LlmProvider
export type ModelTier = 'fast' | 'smart'
/** What the monthly budget does once it is used up: go on with the cheaper model, or stop the AI. */
export type OverBudget = 'economy' | 'stop'
export type ModelOverride = 'auto' | ModelTier
export type BotTone = 'ramah' | 'profesional' | 'santai'
export type BotLanguage = 'id' | 'en'

export interface SapabotStatus {
  ok: true
  ready: boolean
  aiConfigured: boolean
  /** How many auto replies and menus are switched on. */
  autoReplies: number
  botName: string
  businessName: string
  botPaused: boolean
  monthSpentUsd: number
  monthlyBudgetUsd: number
  conversations: number
  openTickets: number
  leads: number
  kbDocs: number
  catalogItems: number
  /** Channels whose settings are complete. Whether they work is for Koneksi Kanal to say. */
  connectedChannels: number
  /** A Telegram token is saved, and no messages are taken in: the bot has no secret (up to v0.1.2 it needed none). */
  telegramSilent: boolean
}

export interface AiPriceRow {
  model_id: string
  input_per_1m: number
  cached_per_1m: number
  output_per_1m: number
}

export interface ResolvedAiConfig {
  provider: LlmProviderSetting
  baseUrl: string
  apiKey: string
  fallbackProvider: FallbackProviderSetting
  fallbackBaseUrl: string
  fallbackApiKey: string
  modelFast: string
  modelSmart: string
  modelOverride: ModelOverride
  temperature: number
  gatewayToken: string
  monthlyBudgetUsd: number
  monthSpentUsd: number
  overBudget: OverBudget
  customPrices: AiPriceRow[]
}

export interface AgentBehaviorConfig {
  botName: string
  businessName: string
  niche: string
  businessContext: string
  tone: BotTone
  botLanguage: BotLanguage
  botPaused: boolean
  bufferSeconds: number
  maxChunks: number
  interChunkDelayMs: number
  escalationKeywords: string[]
  customInstructions: string
  systemPromptOverride: string
  disabledTools: string[]
}

/** What everyone who signs in sees on Agen Saya. `values` holds `TEAM_KEYS` (agent/settings.ts) only. */
export interface AgentSummary {
  values: Record<string, string | number | boolean>
  /** There is a key, and the monthly limit does not stop the AI. */
  aiReady: boolean
  disabledTools: string[]
  allTools: string[]
}

export interface ConnectionCheck { name: string; ok: boolean; text: string }
/** The answer of "Uji koneksi". `error` when there is nothing to ask. */
export interface ConnectionTest { ok: boolean; error?: string; checks: ConnectionCheck[] }

export interface PlaygroundMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface PlaygroundInput {
  messages: PlaygroundMessage[]
}

export interface PlaygroundResult {
  reply: string
  /** Set when the AI gave no text (empty response or tool rounds exhausted). */
  noAnswer?: 'empty' | 'rounds'
  /** For the Pemilik only. */
  modelId?: string
  tier: ModelTier
  downgradedByBudget: boolean
  failedOver: boolean
  usage: { input: number; cached: number; output: number }
  costUsd: number
  ms: number
  /** What the AI would have done for a customer, in words. Nothing of it was done. */
  instead: string[]
}

export const MAX_PLAYGROUND_MESSAGES = 20
export const MAX_PLAYGROUND_CHARS = 4000

export function parsePlaygroundInput(body: unknown): PlaygroundInput | null {
  if (!body || typeof body !== 'object') return null
  const raw = (body as { messages?: unknown }).messages
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PLAYGROUND_MESSAGES) return null
  const messages: PlaygroundMessage[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null
    const role = (item as { role?: unknown }).role
    const content = (item as { content?: unknown }).content
    if (role !== 'user' && role !== 'assistant') return null
    if (typeof content !== 'string') return null
    const trimmed = content.trim()
    if (!trimmed || trimmed.length > MAX_PLAYGROUND_CHARS) return null
    messages.push({ role, content: trimmed })
  }
  if (messages[messages.length - 1]?.role !== 'user') return null
  return { messages }
}

// --- Knowledge Base & Catalog ------------------------------------------------

export const SEMANTIC_DIMENSIONS = 256
export const MAX_KB_TITLE_CHARS = 200
export const MAX_KB_CONTENT_CHARS = 25_000

export type KbSourceType = 'manual' | 'web' | 'flywheel'

export interface KbDoc {
  id: string
  title: string
  content: string
  source_type: KbSourceType
  source_url: string | null
  updated_at: number
  chunk_count?: number
}

export interface KbDocInput {
  id?: string
  title: string
  content: string
  sourceType?: KbSourceType
  sourceUrl?: string | null
}

export interface KbSearchHit {
  chunkId: number
  docId: string
  docTitle: string
  heading: string
  content: string
  score: number
}

export interface SemanticStatus {
  enabled: boolean
  bindingsReady: boolean
  totalChunks: number
  indexedChunks: number
  pendingDeletes: number
}

export function parseKbDocInput(body: unknown): KbDocInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.title !== 'string' || typeof b.content !== 'string') return null
  const title = b.title.trim()
  const content = b.content.trim()
  if (!title || title.length > MAX_KB_TITLE_CHARS) return null
  if (!content || content.length > MAX_KB_CONTENT_CHARS) return null
  const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 100) : undefined
  const sourceType = b.sourceType === 'web' || b.sourceType === 'flywheel' ? b.sourceType : 'manual'
  const sourceUrl = typeof b.sourceUrl === 'string' && b.sourceUrl.trim() ? b.sourceUrl.trim().slice(0, 500) : null
  return { id, title, content, sourceType, sourceUrl }
}

export interface CatalogItem {
  id: string
  sku: string | null
  name: string
  description: string
  price: number
  currency: string
  active: boolean
  updated_at: number
}

export interface CatalogItemInput {
  id?: string
  sku?: string | null
  name: string
  description: string
  price: number
  currency?: string
  active?: boolean
}

export function parseCatalogItemInput(body: unknown): CatalogItemInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.name !== 'string') return null
  const name = b.name.trim()
  if (!name || name.length > 160) return null
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 2000) : ''
  const sku = typeof b.sku === 'string' && b.sku.trim() ? b.sku.trim().slice(0, 64) : null
  const price = typeof b.price === 'number' ? b.price : Number(b.price ?? 0)
  if (!Number.isFinite(price) || price < 0 || price > 1_000_000_000_000) return null
  const currency = typeof b.currency === 'string' && b.currency.trim() ? b.currency.trim().toUpperCase().slice(0, 8) : 'IDR'
  const active = b.active === undefined ? true : Boolean(b.active)
  const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 100) : undefined
  return { id, sku, name, description, price: Math.round(price), currency, active }
}

// --- Channels, Conversations, Leads, Tickets ---------------------------------

export type ChannelId = 'telegram' | 'whatsapp' | 'gowa'

/**
 * True for a WhatsApp business-scoped user id (`ID.13491208655302741918`). It stands in for the phone number of a customer
 * who hides it, and is no contact that staff can use.
 */
export function isWaUserId(channelUserId: string): boolean {
  return /^[A-Z]{2}\.[A-Za-z0-9]/.test(channelUserId)
}

/** The customer's number or chat id, as pages show it. */
export function customerNumber(channelUserId: string): string {
  return isWaUserId(channelUserId) ? 'Nomor disembunyikan' : channelUserId
}

/** `what` in Indonesian, as it reads in the Inbox: `stiker`, `foto`, `dokumen`. */
export interface IncomingAttachment {
  what: string
  /** What the channel says about it: the name of a file or contact, or the coordinates of a place. */
  detail?: string
  /** Telegram's `file_id` of a photo, with which staff can open it. */
  photoId?: string
}
export const OTHER_ATTACHMENT = 'pesan jenis lain'
const ATTACHMENT_START = '(pelanggan mengirim '

/** The line that stands for an attachment in the thread. */
export const attachmentLine = ({ what, detail }: IncomingAttachment) =>
  `${ATTACHMENT_START}${what}${detail?.trim() ? `: ${detail.trim().slice(0, 200)}` : ''})`
export const hasAttachmentLine = (content: string) => content.includes(ATTACHMENT_START)

/** What the bot answers to an attachment without a caption. */
export const unreadableText = (what: string) =>
  `Maaf, asisten otomatis kami belum bisa membaca ${what === OTHER_ATTACHMENT ? 'pesan jenis ini' : what}. Silakan tulis pesan Anda dalam bentuk teks.`

export interface IncomingMessage {
  channel: ChannelId
  channelUserId: string
  /** WhatsApp Cloud API: the customer's business-scoped user id, there with and without a phone number. */
  waUserId?: string
  displayName?: string
  text?: string
  audioUrl?: string
  /** What came with the message and the app does not show: a sticker, a photo. `text` is then its caption. */
  attachment?: IncomingAttachment
  isOwnerMessage?: boolean
  /** What a pressed menu button stands for, as the bot sent it: `option:31`, `back:4`, `home:1`. `text` is its label. */
  press?: string
  /** Telegram: the press to acknowledge. */
  pressId?: string
  /** The channel's id of this delivery, the same when it delivers it again. */
  deliveryId?: string
  /** When the customer sent it, where the channel says so (WhatsApp Cloud API). */
  sentAt?: number
}

/** A WhatsApp customer has a new phone number, and with it a new user id. */
export interface WaIdentityChange {
  oldPhone?: string
  oldUserId?: string
  /** Missing when the customer hides the number. */
  newPhone?: string
  newUserId: string
}

export interface ConversationRow {
  id: string
  channel: ChannelId
  channel_user_id: string
  display_name: string | null
  started_at: number
  last_message_at: number
  paused_until: number | null
  open_ticket_id: string | null
  metadata_json: string | null
  wa_user_id: string | null
}

export interface MessageRow {
  id: string
  conversation_id: string
  role: 'user' | 'assistant' | 'owner' | 'tool'
  content: string
  tool_calls_json: string | null
  model_used: string | null
  input_tokens: number | null
  output_tokens: number | null
  cached_input_tokens: number | null
  audio_seconds: number | null
  image_count: number | null
  cost_usd: number | null
  created_at: number
  auto_ref: string | null
  send_error: string | null
  /** Telegram's `file_id` of the photo in this message. */
  media_ref: string | null
}

/** A message as the Inbox shows it. */
export interface ThreadMessage extends Omit<MessageRow, 'media_ref'> {
  /** Staff can open the customer's photo. */
  has_photo: boolean
  /** What `send_error` (the channel's own words, without secrets) means and what to do. Null when nothing went wrong. */
  send_problem: string | null
  /** The message may have arrived all the same. */
  send_uncertain: boolean
  /** What `auto_ref` stands for: the name of the reply or menu, or the label of the chosen option. Null when it is deleted. */
  auto_name: string | null
}

export interface AppendMessageInput {
  conversationId: string
  role: 'user' | 'assistant' | 'owner' | 'tool'
  content: string
  toolCalls?: { toolName: string; input: unknown }[]
  modelUsed?: string
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  audioSeconds?: number
  imageCount?: number
  costUsd?: number
  /** A fixed id: storing the same message again does nothing. Default: a new one. */
  id?: string
  /** When it was written (ms). Default: now. */
  createdAt?: number
  /** The auto reply that handled or sent it (SPEC 7.2). */
  autoRef?: string | null
  mediaRef?: string | null
}

/** What WhatsApp Cloud API reports about a message it took: it arrived (`error` null), or why it did not. */
export interface WaReport {
  waId: string
  error: string | null
}

export interface ReceiveInput {
  channel: ChannelId
  channelUserId: string
  waUserId?: string
  displayName?: string
  content: string
  /** Typed text only, no voice note or attachment: the rule against repeated messages applies. */
  typed: boolean
  /** `content` is only the line of an attachment, whose `what` this is: there is nothing to give to the AI. */
  unreadable?: string
  photoId?: string
  press?: string
  deliveryId?: string
  sentAt?: number
  /** What the agent remembers of the conversation's auto replies. */
  auto: AutoMemory
}

/** The buffer ended, and nobody could answer it (SPEC 7.6). */
export interface NoAnswerInput {
  conversationId: string
  /** The first message of the burst: the ids of the replies come from it. */
  messageId: string
  /** What the customer wrote, for the ticket. */
  text: string
  /** The AI was asked and failed. Its apology is sent already, so only the menu follows. */
  failed: boolean
  auto: AutoMemory
}

export interface ReceivedMessage {
  conversationId: string
  messageId: string
  createdAt: number
  /**
   * What the agent does next, besides sending `replies`: answer with the AI after the buffer, nothing more (`done`),
   * stay silent because the bot is paused here, leave a message that came too late to be answered (`late`), or nothing at
   * all because this delivery was handled before (`duplicate`).
   */
  next: 'answer' | 'done' | 'paused' | 'late' | 'duplicate'
  bufferSeconds: number
  /** Fixed replies to send now, each in one message. They are stored already, under these ids. */
  replies: FixedReply[]
  /** Without AI a fixed reply also ends the wait of earlier messages: the customer has just had an answer (SPEC 7.3). */
  dropWaiting: boolean
  /** Tell the owner about this ticket. */
  alert: TicketAlert | null
  /** What the agent remembers from now on. */
  auto: AutoMemory
}

/** A fixed reply as it is stored, under this id: `text` holds the body and the options as numbered lines. */
export interface FixedReply {
  id: string
  text: string
  body: string
  rows: AutoRow[]
}

export interface TicketAlert {
  ticketId: string
  category: TicketCategory
  reason: string
  summary: string
}

export interface ConversationTicketAlert extends TicketAlert {
  conversationId: string
}

export type LeadStatus = 'new' | 'contacted' | 'sold' | 'lost'

export interface LeadInput {
  conversationId?: string | null
  name?: string | null
  contact?: string | null
  channelUserId?: string | null
  intent: string
  notes?: string | null
  metadata?: Record<string, unknown> | null
}

export type TicketCategory = 'billing' | 'product' | 'complaint' | 'other'

export interface TicketInput {
  conversationId?: string | null
  category: TicketCategory
  summary: string
  transcript?: string
}

export interface ChannelConfig {
  telegramBotToken: string
  telegramWebhookSecret: string
  ownerTelegramChatId: string
  waPhoneNumberId: string
  waAccessToken: string
  waVerifyToken: string
  waAppSecret: string
  gowaBaseUrl: string
  gowaUsername: string
  gowaPassword: string
  gowaDeviceId: string
  gowaWebhookSecret: string
  ownerEmail: string
}

export interface CalcomConfig {
  apiKey: string
  eventTypeId: string
  eventTypesJson: string
  timeZone: string
}

export interface ChannelsSummary {
  telegram: {
    configured: boolean
    ownerAlertReady: boolean
    ownerTelegramChatId: string
  }
  whatsapp: {
    configured: boolean
    phoneNumberId: string
    hasAccessToken: boolean
    hasVerifyToken: boolean
    hasAppSecret: boolean
  }
  gowa: {
    configured: boolean
    baseUrl: string
    username: string
    deviceId: string
    hasPassword: boolean
    hasWebhookSecret: boolean
  }
  calcom: {
    configured: boolean
    hasApiKey: boolean
    eventTypeId: string
    eventTypesJson: string
    timeZone: string
  }
  ownerEmail: string
  ownerAlertChannels: string[]
}

export interface InboxConversationItem extends ConversationRow {
  last_message: string | null
  last_role: string | null
  message_count: number
  is_paused: boolean
  has_open_ticket: boolean
  /** Set when the newest outgoing message failed or may not have arrived. */
  last_send_state: 'failed' | 'uncertain' | null
}

export interface LeadRow {
  id: string
  conversation_id: string | null
  name: string | null
  contact: string | null
  channel_user_id: string | null
  intent: string
  notes: string | null
  status: LeadStatus
  metadata_json: string | null
  created_at: number
  updated_at: number
}

export interface TicketRow {
  id: string
  conversation_id: string | null
  category: TicketCategory
  summary: string
  transcript: string
  status: 'open' | 'resolved'
  resolved_at: number | null
  resolved_by_user_id: number | null
  resolved_by_name: string | null
  created_at: number
}

// --- AI usage ------------------------------------------------------------------

/** What a request to the owner's AI was for, as Biaya AI names it. Stored in `sb_ai_usage`: never rename a key. */
export const AI_PURPOSES = {
  answer: 'Jawaban ke pelanggan',
  analysis: 'Analisis percakapan',
  improvement: 'Pencarian perbaikan',
  followup: 'Tindak lanjut otomatis',
  suggestion: 'Saran balasan untuk tim',
  playground: 'Uji bot',
  test: 'Uji koneksi AI',
}
export type AiPurpose = keyof typeof AI_PURPOSES

/** One request that the provider charged. `usage.input` includes the cached tokens. */
export type AiCall = { model: string; usage: { input: number; cached: number; output: number } }

// --- Automation: Insights, Flywheel, Follow-up -------------------------------

export type Sentiment = 'positive' | 'neutral' | 'frustrated' | 'angry'
export type Resolution = 'resolved' | 'unresolved' | 'escalated' | 'abandoned'
export type AutonomyLevel = 'manual' | 'copilot'

export interface InsightRow {
  conversation_id: string
  display_name: string | null
  channel: string
  analyzed_at: number
  sentiment: Sentiment
  resolution: Resolution
  bot_score: number
  topics: string[]
  summary: string
  missed_kb: string | null
  sale_opportunity: boolean
}

export interface SuggestionPayload {
  question?: string
  title?: string
  content?: string
  lesson?: string
  conversationId?: string
}

export interface ImprovementSuggestion {
  id: string
  kind: 'kb_entry' | 'leccion'
  fingerprint: string
  title: string
  payload: SuggestionPayload
  evidence: string | null
  status: 'proposed' | 'applied' | 'dismissed'
  created_at: number
  applied_at: number | null
}



// --- Connecting Telegram -----------------------------------------------------

export interface TelegramBot {
  name: string
  username: string
}

/** What Telegram itself says about the bot now. Only `connected` may be called "Terhubung". */
export interface TelegramStatus {
  state:
    | 'none' // no token is saved
    | 'connected' // the token works, and messages come here with the secret
    | 'elsewhere' // messages go to another address
    | 'unregistered' // messages go nowhere
    | 'unsecured' // registered by hand without a secret, so nothing is taken in
    | 'refused' // Telegram does not know the token
    | 'unreachable' // Telegram did not answer
  bot: TelegramBot | null
  /** Where messages go. */
  host: string | null
  /** Why messages wait at Telegram, in plain words. Null when none do. */
  problem: string | null
  /** The webhook leaves out presses on menu buttons. */
  missesPresses: boolean
}

// Conversations, messages, leads, tickets, anti-spam, and webhook dedupe DB operations.
// Runs inside Durable Object `Db` (synchronous SQLite).
import { getSetting } from '@/features/settings/read'
import { recordAiUsage } from './ai-usage'
import { noAnswer, numberedText, type AutoSend } from './auto/decide'
import { answerWithin, type AutoMemory } from './auto/limits'
import { activeEntries, countUse, namesOf } from './auto/server'
import { explainSendError, withoutSecrets } from './channels/send-error'
import { isWaUserId } from './contract'
import type {
  AiCall,
  AppendMessageInput,
  ChannelId,
  ConversationRow,
  ConversationTicketAlert,
  FixedReply,
  InboxConversationItem,
  LeadInput,
  LeadRow,
  LeadStatus,
  MessageRow,
  NoAnswerInput,
  ReceivedMessage,
  ReceiveInput,
  ThreadMessage,
  TicketAlert,
  TicketCategory,
  TicketInput,
  TicketRow,
  WaIdentityChange,
} from './contract'

export const SPAM_SNOOZE_MS = 60 * 60 * 1000 // 1 hour
/** WhatsApp takes answers for 24 hours after a message; Meta may deliver one days late. An hour is kept in hand. */
const TOO_LATE_MS = 23 * 60 * 60 * 1000
/** A channel tries again within minutes. A fixed reply that is older was sent, even when the agent does not know it. */
const RETRY_MS = 10 * 60 * 1000
/** At most one "we cannot answer this", and one "we read only text", per conversation in this time. */
const FALLBACK_EVERY_MS = 10 * 60 * 1000
/** At most one owner alert per outage kind (`ai` or `send`) across all conversations in this time. */
export const OUTAGE_ALERT_THROTTLE_MS = 30 * 60 * 1000
const OUTAGE_ALERT_NOTE = 'Percakapan lain mungkin ikut terdampak. Periksa Tiket Eskalasi.'
export const DAILY_CAP_SNOOZE_MS = 12 * 60 * 60 * 1000 // 12 hours
export const DAILY_TURN_CAP = 60
export const DAILY_CAP_MESSAGE =
  'Terima kasih sudah menghubungi kami hari ini. Batas percakapan harian sudah tercapai—silakan hubungi kembali nanti atau tunggu tim kami membalas.'

type RawConv = {
  id: string
  channel: string
  channel_user_id: string
  display_name: string | null
  started_at: number
  last_message_at: number
  paused_until: number | null
  open_ticket_id: string | null
  metadata_json: string | null
  wa_user_id: string | null
}

function toConv(r: RawConv): ConversationRow {
  return { ...r, channel: r.channel as ChannelId }
}

function findConversation(sql: SqlStorage, channel: ChannelId, channelUserId: string): RawConv | undefined {
  return sql
    .exec<RawConv>('SELECT * FROM sb_conversations WHERE channel = ? AND channel_user_id = ?', channel, channelUserId)
    .toArray()[0]
}

export function getOrCreateConversation(
  sql: SqlStorage,
  channel: ChannelId,
  channelUserId: string,
  displayName?: string,
  now = Date.now(),
): ConversationRow {
  const existing = findConversation(sql, channel, channelUserId)
  if (existing) {
    if (displayName && displayName !== existing.display_name) {
      sql.exec('UPDATE sb_conversations SET display_name = ? WHERE id = ?', displayName, existing.id)
      return toConv({ ...existing, display_name: displayName })
    }
    return toConv(existing)
  }

  const id = crypto.randomUUID()
  sql.exec(
    `INSERT INTO sb_conversations (id, channel, channel_user_id, display_name, started_at, last_message_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    id,
    channel,
    channelUserId,
    displayName ?? null,
    now,
    now,
  )
  return toConv(sql.exec<RawConv>('SELECT * FROM sb_conversations WHERE id = ?', id).toArray()[0]!)
}

/** Under which `channel_user_id` a WhatsApp customer is known: the phone number, or the user id when that came first. */
export function waChannelUserId(sql: SqlStorage, waUserId: string): string | null {
  return sql
    .exec<{ channel_user_id: string }>('SELECT channel_user_id FROM sb_conversations WHERE wa_user_id = ?', waUserId)
    .toArray()[0]?.channel_user_id ?? null
}

/**
 * Gives a conversation the customer's new WhatsApp number and user id. One who wrote from the new number already has a
 * conversation there: then both stay as they are.
 */
export function changeWaIdentity(sql: SqlStorage, { oldPhone, oldUserId, newPhone, newUserId }: WaIdentityChange) {
  const known = oldUserId ? waChannelUserId(sql, oldUserId) : null
  const old = findConversation(sql, 'whatsapp', known ?? oldPhone ?? '')
  // A phone number can pass to someone else: another user id on it is another customer.
  if (!old || (!known && oldUserId && old.wa_user_id)) return
  sql.exec('UPDATE OR IGNORE sb_conversations SET channel_user_id = ?, wa_user_id = ? WHERE id = ?', newPhone ?? newUserId, newUserId, old.id)
}

export function getConversationById(sql: SqlStorage, id: string): ConversationRow | null {
  const row = sql.exec<RawConv>('SELECT * FROM sb_conversations WHERE id = ?', id).toArray()[0]
  return row ? toConv(row) : null
}

export function setConversationPausedUntil(sql: SqlStorage, id: string, pausedUntil: number | null) {
  sql.exec('UPDATE sb_conversations SET paused_until = ? WHERE id = ?', pausedUntil, id)
}

export function isConversationPaused(sql: SqlStorage, id: string, now = Date.now()): boolean {
  const row = sql
    .exec<{ paused_until: number | null }>('SELECT paused_until FROM sb_conversations WHERE id = ?', id)
    .toArray()[0]
  return Boolean(row?.paused_until && row.paused_until > now)
}

/** The pause of all of the bot, or of this conversation. */
function isBotPaused(sql: SqlStorage, conversationId: string, now: number): boolean {
  return getSetting(sql, 'sapabot.botPaused') || isConversationPaused(sql, conversationId, now)
}

export function touchConversation(sql: SqlStorage, id: string, now = Date.now()) {
  sql.exec('UPDATE sb_conversations SET last_message_at = MAX(last_message_at, ?) WHERE id = ?', now, id)
}

export function setOpenTicket(sql: SqlStorage, id: string, ticketId: string | null) {
  sql.exec('UPDATE sb_conversations SET open_ticket_id = ? WHERE id = ?', ticketId, id)
}

/** Stores a message and returns its id. A message whose `id` is stored already is left as it is. */
export function appendMessage(sql: SqlStorage, input: AppendMessageInput): string {
  const id = input.id ?? crypto.randomUUID()
  const createdAt = input.createdAt ?? Date.now()
  if (insertMessage(sql, { ...input, id, createdAt })) touchConversation(sql, input.conversationId, createdAt)
  return id
}

function insertMessage(sql: SqlStorage, input: AppendMessageInput & { id: string; createdAt: number }): boolean {
  const { rowsWritten } = sql.exec(
    `INSERT OR IGNORE INTO sb_messages
       (id, conversation_id, role, content, tool_calls_json, model_used, input_tokens, output_tokens, cached_input_tokens, audio_seconds, image_count, cost_usd, created_at, auto_ref, media_ref)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.id,
    input.conversationId,
    input.role,
    input.content,
    input.toolCalls && input.toolCalls.length > 0 ? JSON.stringify(input.toolCalls) : null,
    input.modelUsed ?? null,
    input.inputTokens ?? null,
    input.outputTokens ?? null,
    input.cachedInputTokens ?? null,
    input.audioSeconds ?? null,
    input.imageCount ?? null,
    input.costUsd ?? 0,
    input.createdAt,
    input.autoRef ?? null,
    input.mediaRef ?? null,
  )
  return rowsWritten > 0
}

/**
 * Stores a message of the bot with what became of it (`error` null: it was sent). Another try with the same `id` replaces
 * the one that failed: the thread shows one message.
 */
export function storeSent(sql: SqlStorage, message: { id: string; conversationId: string; content: string; modelUsed?: string }, error: string | null, now = Date.now()) {
  sql.exec('DELETE FROM sb_messages WHERE id = ?', message.id)
  insertMessage(sql, { ...message, role: 'assistant', createdAt: now })
  if (error !== null) setSendError(sql, message.id, error)
  touchConversation(sql, message.conversationId, now)
}

/** Why the channel refused a stored message, for the Inbox. */
export function setSendError(sql: SqlStorage, id: string, error: string) {
  sql.exec('UPDATE sb_messages SET send_error = ? WHERE id = ?', error, id)
}

/** True for a campaign message id (`<convId>:campaign:<key>`). */
export const isCampaignMessage = (messageId: string) => /^[^:]+:campaign:/s.test(messageId)

/**
 * Opens one ticket for a failed ordinary reply (not a campaign), unless the conversation already has an open ticket.
 * Always creates the ticket; throttles owner alerts to once per 30 minutes across all conversations via `sb_rate`.
 * Caller notifies the owner outside `Db`'s write lock.
 */
export function openFailedSendTicket(sql: SqlStorage, conversationId: string, error: string, now = Date.now()): ConversationTicketAlert | null {
  const conv = getConversationById(sql, conversationId)
  if (!conv || conv.open_ticket_id) return null
  const { problem, uncertain } = explainSendError(conv.channel, error)
  const alert = openTicket(sql, conv, uncertain ? 'Belum pasti terkirim' : 'Gagal terkirim', problem)
  if (!claimWebhookRequestId(sql, 'outage-alert:send', OUTAGE_ALERT_THROTTLE_MS, now)) return null
  return { ...alert, summary: `${alert.summary}\n${OUTAGE_ALERT_NOTE}`, conversationId }
}

/** Stores why a send failed and, for the first failure of an ordinary reply, opens a ticket unless one is already open. */
export function recordSendError(sql: SqlStorage, id: string, error: string, now = Date.now()): ConversationTicketAlert | null {
  const msg = sql.exec<{ conversation_id: string; send_error: string | null }>(
    'SELECT conversation_id, send_error FROM sb_messages WHERE id = ?', id,
  ).toArray()[0]
  setSendError(sql, id, error)
  if (!msg || msg.send_error !== null || isCampaignMessage(id)) return null
  return openFailedSendTicket(sql, msg.conversation_id, error, now)
}

/**
 * Handles one incoming customer message in one step, all or nothing: finds or creates the conversation, stores the message
 * (also in a paused conversation, so staff see it), stores the fixed reply it gets (SPEC 7.3), and says what is left to do.
 */
export function receiveMessage(storage: DurableObjectStorage, input: ReceiveInput, hasAi: boolean, now = Date.now()): ReceivedMessage {
  return storage.transactionSync(() => receive(storage.sql, input, hasAi, now))
}

function receive(sql: SqlStorage, input: ReceiveInput, hasAi: boolean, now: number): ReceivedMessage {
  const isNew = !findConversation(sql, input.channel, input.channelUserId)
  const conv = getOrCreateConversation(sql, input.channel, input.channelUserId, input.displayName, now)
  if (input.waUserId && input.waUserId !== conv.wa_user_id) {
    sql.exec('UPDATE OR IGNORE sb_conversations SET wa_user_id = ? WHERE id = ?', input.waUserId, conv.id)
  }
  const late = input.sentAt !== undefined && now - input.sentAt >= TOO_LATE_MS
  const messageId = input.deliveryId ? `${conv.id}:${input.deliveryId}` : crypto.randomUUID()
  const before = storedMessage(sql, messageId)
  const createdAt = before?.created_at ?? (late ? input.sentAt! : now)
  const received = {
    conversationId: conv.id, messageId, createdAt, bufferSeconds: getSetting(sql, 'sapabot.bufferSeconds'),
    replies: [], dropWaiting: false, alert: null, auto: input.auto,
  }
  const store = (autoRef: string | null, content = input.content) => {
    if (before) return
    insertMessage(sql, { id: messageId, conversationId: conv.id, role: 'user', content, createdAt, autoRef, mediaRef: input.photoId })
    // A late message keeps its own time in the thread, and still brings the conversation to the top of the Inbox.
    touchConversation(sql, conv.id, now)
  }

  // Stored before, but the agent does not know it. Long ago, or it stopped right after storing: then nothing was sent,
  // and with the same memory as then it gets the same answer now.
  if (before && (late || isAnswered(sql, conv.id, before.created_at) || (before.auto_ref && now - before.created_at >= RETRY_MS))) {
    return { ...received, next: 'duplicate' }
  }
  if (late) {
    store(null)
    return { ...received, next: 'late' }
  }

  // The pause that this message itself began, before the agent stopped: its answer is still to be sent.
  const ownPause = !!before?.auto_ref && [SPAM_SNOOZE_MS, DAILY_CAP_SNOOZE_MS].some(ms => conv.paused_until === before.created_at + ms)
  const paused = ownPause ? getSetting(sql, 'sapabot.botPaused') : isBotPaused(sql, conv.id, now)
  const answer = answerWithin(
    { channel: input.channel, text: input.content, typed: input.typed, unreadable: input.unreadable, press: input.press, first: isNew || before?.created_at === conv.started_at },
    withMenuOnScreen(sql, conv.id, input.auto),
    {
      entries: activeEntries(sql),
      hasAi,
      escalationKeywords: getSetting(sql, 'sapabot.escalationKeywords').split(','),
      toldUnreadable: input.unreadable !== undefined && isRecentlySent(sql, conv.id, 'unreadable', now, messageId),
      paused,
      now,
    },
  )
  const next = (): ReceivedMessage['next'] => {
    if (answer.limit) {
      setConversationPausedUntil(sql, conv.id, now + (answer.limit === 'day' ? DAILY_CAP_SNOOZE_MS : SPAM_SNOOZE_MS))
      return 'paused'
    }
    if (answer.callHuman) {
      setConversationPausedUntil(sql, conv.id, now + SPAM_SNOOZE_MS)
      return 'paused'
    }
    if (answer.handledBy) return answer.toBuffer ? 'answer' : 'done'
    if (input.unreadable !== undefined && !paused) return 'done'
    if (!answer.toBuffer) return 'paused'
    if (before || !input.typed || !isRepeatSpam(sql, conv.id, input.content)) return 'answer'
    setConversationPausedUntil(sql, conv.id, now + SPAM_SNOOZE_MS)
    return 'paused'
  }
  const result = { ...received, next: next(), auto: answer.state }
  store(answer.handledBy ?? (input.unreadable === undefined ? null : 'unreadable'), input.press === undefined ? input.content : answer.choice?.label)

  const sends = answer.limit === 'day' ? [{ ref: 'limit', text: DAILY_CAP_MESSAGE, rows: [] }] : answer.sends
  const replies = storeReplies(sql, conv.id, messageId, sends, now, !before)
  // The text of an option that calls the team or the AI carries the option's own ref: `storeReplies` counted it.
  if (answer.choice && !before && sends.every(send => send.ref !== answer.choice!.ref)) countUse(sql, answer.choice.ref, now)
  const reason = answer.choice ? `Pilihan "${answer.choice.label}"` : 'Kata kunci eskalasi'
  return {
    ...result,
    replies,
    dropWaiting: !hasAi && result.next === 'done' && replies.length > 0 && input.unreadable === undefined,
    alert: answer.callHuman ? openTicket(sql, conv, reason, input.content) : null,
  }
}

/** Stores fixed replies to a message. Their ids come from it, so a retry stores nothing twice. */
function storeReplies(sql: SqlStorage, conversationId: string, messageId: string, sends: AutoSend[], now: number, count: boolean): FixedReply[] {
  return sends.map((send, index) => {
    const reply = { id: `${messageId}:reply${index}`, text: numberedText(send), body: send.text, rows: send.rows }
    insertMessage(sql, { id: reply.id, conversationId, role: 'assistant', content: reply.text, createdAt: now, autoRef: send.ref })
    if (count) countUse(sql, send.ref, now)
    return reply
  })
}

/** The conversation's ticket: the one that is open, or a new one. */
function openTicket(sql: SqlStorage, conv: ConversationRow, reason: string, text: string): TicketAlert {
  const category = 'other'
  const summary = text.slice(0, 500)
  const ticketId = conv.open_ticket_id ?? createTicket(sql, { conversationId: conv.id, category, summary: `[${reason}] ${summary}` })
  return { ticketId, category, reason, summary }
}

/**
 * The buffer ended without an AI to ask, or the AI failed: the customer gets the text for that and a menu, and the team a
 * ticket (at most one open ticket per conversation). For AI failures, owner alerts are throttled to once per 30 minutes
 * across all conversations. Not twice within 10 minutes when there is no AI.
 */
export function answerWithoutAi(storage: DurableObjectStorage, input: NoAnswerInput, now = Date.now()): Pick<ReceivedMessage, 'replies' | 'alert' | 'auto'> {
  const { sql } = storage
  return storage.transactionSync(() => {
    const { conversationId, failed } = input
    const conv = getConversationById(sql, conversationId)
    const auto = withMenuOnScreen(sql, conversationId, input.auto)
    if (!conv || isBotPaused(sql, conversationId, now) || (!failed && isRecentlySent(sql, conversationId, 'fallback', now))) return { replies: [], alert: null, auto }

    const { sends, state } = noAnswer(failed ? null : getSetting(sql, 'sapabot.fallbackMessage'), auto, { entries: activeEntries(sql), now })
    const replies = storeReplies(sql, conversationId, `${input.messageId}:unanswered`, sends, now, true)
    if (replies.length > 0) touchConversation(sql, conversationId, now)
    let alert: TicketAlert | null = null
    if (!conv.open_ticket_id) {
      const opened = openTicket(sql, conv, failed ? 'Gangguan AI' : 'Pesan belum terjawab', input.text)
      if (!failed) alert = opened
      else if (claimWebhookRequestId(sql, 'outage-alert:ai', OUTAGE_ALERT_THROTTLE_MS, now)) {
        alert = { ...opened, summary: `${opened.summary}\n${OUTAGE_ALERT_NOTE}` }
      }
    }
    return { replies, alert, auto: { ...auto, ...state, last: null, found: null } }
  })
}

/** Whether the bot sent this fixed text within the last 10 minutes, other than as the answer to `messageId`. */
function isRecentlySent(sql: SqlStorage, conversationId: string, ref: string, now: number, messageId = ''): boolean {
  return sql.exec(
    "SELECT 1 FROM sb_messages WHERE conversation_id = ? AND created_at > ? AND auto_ref = ? AND role = 'assistant' AND id != ? LIMIT 1",
    conversationId, now - FALLBACK_EVERY_MS, ref, `${messageId}:reply0`,
  ).toArray().length > 0
}

/**
 * An open menu closes when the AI, the team, or a follow-up wrote after it: a "2" may then answer their question. The
 * agent does not see all of these, so the thread decides.
 */
function withMenuOnScreen(sql: SqlStorage, conversationId: string, auto: AutoMemory): AutoMemory {
  if (!auto.menu) return auto
  // A campaign or follow-up that did not arrive closes nothing: the customer still sees the menu.
  const last = sql.exec<{ auto_ref: string | null }>(
    `SELECT auto_ref FROM sb_messages WHERE conversation_id = ? AND role != 'user' AND (send_error IS NULL OR auto_ref IS NOT NULL)
     ORDER BY created_at DESC, rowid DESC LIMIT 1`, conversationId,
  ).toArray()[0]
  return last?.auto_ref ? auto : { ...auto, menu: null }
}

function storedMessage(sql: SqlStorage, id: string) {
  return sql.exec<{ created_at: number; auto_ref: string | null }>('SELECT created_at, auto_ref FROM sb_messages WHERE id = ?', id).toArray()[0]
}

/** Whether the AI or the team wrote in the conversation at or after this time. A fixed reply answers only its own message. */
function isAnswered(sql: SqlStorage, conversationId: string, since: number): boolean {
  return sql.exec(
    "SELECT 1 FROM sb_messages WHERE conversation_id = ? AND created_at >= ? AND role != 'user' AND auto_ref IS NULL LIMIT 1", conversationId, since,
  ).toArray().length > 0
}

/**
 * Before an AI turn: whether it may run. Over the daily limit it stores the text that says so to the customer, pauses,
 * and returns the id of that text.
 */
export function startTurn(sql: SqlStorage, conversationId: string, now = Date.now()): 'go' | 'paused' | { overLimit: string } {
  if (isBotPaused(sql, conversationId, now)) return 'paused'
  if (!isOverDailyCap(sql, conversationId, DAILY_TURN_CAP, now)) return 'go'
  setConversationPausedUntil(sql, conversationId, now + DAILY_CAP_SNOOZE_MS)
  return { overLimit: appendMessage(sql, { conversationId, role: 'assistant', content: DAILY_CAP_MESSAGE, createdAt: now }) }
}

/**
 * After an AI turn: stores the answer and returns its id, unless a pause began while the AI worked. Then it returns null,
 * and the answer is not sent either. `ownPause` is the pause the AI set itself in this turn, which does not hold back its last words.
 * What the turn cost counts either way.
 */
export function finishTurn(sql: SqlStorage, answer: AppendMessageInput, ownPause: number | null, calls: AiCall[] = [], now = Date.now()): string | null {
  recordAiUsage(sql, 'answer', calls, now)
  const pausedUntil = getConversationById(sql, answer.conversationId)?.paused_until ?? 0
  if (getSetting(sql, 'sapabot.botPaused') || (pausedUntil > now && pausedUntil !== ownPause)) return null
  return appendMessage(sql, answer)
}

type RawMessage = {
  id: string
  conversation_id: string
  role: string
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
  media_ref: string | null
}

/** Up to v0.1.2 a photo was stored with an address that nobody could open. */
const withoutOldPhoto = (content: string) => content.replace(/\n?\[IMAGE_URL: [^\]]*\]/g, '')

export function lastMessages(sql: SqlStorage, conversationId: string, limit = 20): MessageRow[] {
  const rows = sql
    .exec<RawMessage>(
      'SELECT * FROM sb_messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
      conversationId,
      limit,
    )
    .toArray()
    .reverse()
  return rows.map(r => ({ ...r, content: withoutOldPhoto(r.content), role: r.role as MessageRow['role'] }))
}

/** The last messages as the Inbox shows them: with the names of the auto replies behind them. */
export function threadMessages(sql: SqlStorage, conversationId: string, limit: number): ThreadMessage[] {
  const rows = lastMessages(sql, conversationId, limit)
  const names = namesOf(sql, rows.flatMap(row => row.auto_ref ?? []))
  const channel = getConversationById(sql, conversationId)?.channel
  return rows.map(({ media_ref, send_error, ...row }) => {
    const failed = channel && send_error !== null ? explainSendError(channel, send_error) : null
    return {
      ...row,
      has_photo: media_ref !== null,
      auto_name: names.get(row.auto_ref ?? '') ?? null,
      send_error: send_error && withoutSecrets(send_error),
      send_problem: failed?.problem ?? null,
      send_uncertain: failed?.uncertain ?? false,
    }
  })
}

/** Telegram's id of the photo in a message of this conversation. */
export function photoOf(sql: SqlStorage, conversationId: string, messageId: string): string | null {
  return sql
    .exec<{ media_ref: string | null }>('SELECT media_ref FROM sb_messages WHERE id = ? AND conversation_id = ?', messageId, conversationId)
    .toArray()[0]?.media_ref ?? null
}

const normalized = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * True when the customer already sent this same text in two of the last five exchanges, so this is the third time.
 * An exchange is all they wrote before an answer: "halo" three times in one burst is one exchange, still unanswered.
 * What fixed replies answered does not count: choosing "1" three times is normal, and they have limits of their own.
 */
export function isRepeatSpam(sql: SqlStorage, conversationId: string, incomingText: string): boolean {
  const text = normalized(incomingText)
  if (!text) return false
  const recent = sql
    .exec<{ role: string; content: string; auto_ref: string | null }>(
      'SELECT role, content, auto_ref FROM sb_messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20',
      conversationId,
    )
    .toArray()
  const exchanges: string[][] = []
  let answered = false
  let open = false
  for (const message of recent) {
    if (message.auto_ref) continue
    if (message.role !== 'user') {
      answered = true
      open = false
      continue
    }
    if (!answered) continue
    if (!open) exchanges.push([])
    open = true
    exchanges.at(-1)!.unshift(message.content)
  }
  return exchanges.slice(0, 5).filter(messages => normalized(messages.join(' ')) === text).length >= 2
}

/** True when the AI has answered this conversation `cap` times in the last 24 hours. */
export function isOverDailyCap(sql: SqlStorage, conversationId: string, cap = DAILY_TURN_CAP, now = Date.now()): boolean {
  const since = now - 24 * 60 * 60 * 1000
  const row = sql
    .exec<{ n: number }>(
      `SELECT COUNT(*) AS n FROM sb_messages
       WHERE conversation_id = ? AND role = 'assistant' AND model_used IS NOT NULL AND created_at >= ?`,
      conversationId,
      since,
    )
    .toArray()[0]
  return (row?.n ?? 0) >= cap
}

/**
 * Atomically claims a webhook delivery ID in `sb_rate` so duplicate retries are dropped.
 * Returns `true` if newly claimed, `false` if already seen and unexpired.
 */
export function claimWebhookRequestId(sql: SqlStorage, key: string, ttlMs = 3600_000, now = Date.now()): boolean {
  const existing = sql.exec<{ reset_at: number }>('SELECT reset_at FROM sb_rate WHERE key = ?', key).toArray()[0]
  if (existing && existing.reset_at > now) return false
  sql.exec(
    'INSERT INTO sb_rate (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
    key,
    now + ttlMs,
  )
  return true
}

export function createLead(sql: SqlStorage, input: LeadInput): string {
  const id = crypto.randomUUID()
  const now = Date.now()
  sql.exec(
    `INSERT INTO sb_leads (id, conversation_id, name, contact, channel_user_id, intent, notes, status, metadata_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)`,
    id,
    input.conversationId ?? null,
    input.name ?? null,
    input.contact ?? null,
    input.channelUserId ?? null,
    input.intent,
    input.notes ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    now,
    now,
  )
  return id
}

export function createTicket(sql: SqlStorage, input: TicketInput): string {
  const id = crypto.randomUUID()
  const now = Date.now()
  sql.exec(
    `INSERT INTO sb_tickets (id, conversation_id, category, summary, transcript, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    id,
    input.conversationId ?? null,
    input.category,
    input.summary,
    input.transcript ?? '',
    now,
  )
  if (input.conversationId) {
    setOpenTicket(sql, input.conversationId, id)
  }
  return id
}

// --- Inbox, Leads, and Tickets queries ---------------------------------------

type RawInboxItem = RawConv & {
  last_message: string | null
  last_role: string | null
  last_out_error: string | null
  message_count: number
}

export function listConversations(
  sql: SqlStorage,
  opts: { q?: string; filter?: string; channel?: string; limit?: number } = {},
  now = Date.now(),
): InboxConversationItem[] {
  const where: string[] = []
  const params: unknown[] = []

  if (opts.channel && ['telegram', 'whatsapp', 'gowa'].includes(opts.channel)) {
    where.push('c.channel = ?')
    params.push(opts.channel)
  }
  if (opts.filter === 'paused') {
    where.push('c.paused_until IS NOT NULL AND c.paused_until > ?')
    params.push(now)
  } else if (opts.filter === 'escalated') {
    where.push('c.open_ticket_id IS NOT NULL')
  }
  if (opts.q?.trim()) {
    const pat = `%${opts.q.trim().toLowerCase().replace(/[\\%_]/g, ch => `\\${ch}`)}%`
    where.push("(LOWER(COALESCE(c.display_name, '')) LIKE ? ESCAPE '\\' OR LOWER(c.channel_user_id) LIKE ? ESCAPE '\\')")
    params.push(pat, pat)
  }

  const limit = Math.max(1, Math.min(100, opts.limit ?? 50))
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const rows = sql
    .exec<RawInboxItem>(
      `SELECT c.*,
              (SELECT m.content FROM sb_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message,
              (SELECT m.role FROM sb_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_role,
              (SELECT m.send_error FROM sb_messages m WHERE m.conversation_id = c.id AND m.role IN ('assistant', 'owner') ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_out_error,
              (SELECT COUNT(*) FROM sb_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM sb_conversations c
       ${clause}
       ORDER BY c.last_message_at DESC
       LIMIT ?`,
      ...params,
      limit,
    )
    .toArray()

  return rows.map(r => ({
    ...toConv(r),
    last_message: r.last_message && withoutOldPhoto(r.last_message),
    last_role: r.last_role,
    message_count: Number(r.message_count ?? 0),
    is_paused: Boolean(r.paused_until && r.paused_until > now),
    has_open_ticket: Boolean(r.open_ticket_id),
    last_send_state: r.last_out_error === null ? null : explainSendError(r.channel as ChannelId, r.last_out_error).uncertain ? 'uncertain' : 'failed',
  }))
}

type RawLead = {
  id: string
  conversation_id: string | null
  name: string | null
  contact: string | null
  channel_user_id: string | null
  intent: string
  notes: string | null
  status: string
  metadata_json: string | null
  created_at: number
  updated_at: number
}

export function listLeads(sql: SqlStorage, opts: { q?: string; status?: string } = {}): LeadRow[] {
  const where: string[] = []
  const params: unknown[] = []
  if (opts.status && ['new', 'contacted', 'sold', 'lost'].includes(opts.status)) {
    where.push('status = ?')
    params.push(opts.status)
  }
  if (opts.q?.trim()) {
    const pat = `%${opts.q.trim().toLowerCase().replace(/[\\%_]/g, ch => `\\${ch}`)}%`
    where.push(
      "(LOWER(COALESCE(name, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(contact, '')) LIKE ? ESCAPE '\\' OR LOWER(intent) LIKE ? ESCAPE '\\')",
    )
    params.push(pat, pat, pat)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return sql
    .exec<RawLead>(`SELECT * FROM sb_leads ${clause} ORDER BY created_at DESC LIMIT 200`, ...params)
    .toArray()
    .map(r => ({ ...r, status: r.status as LeadStatus }))
}

export function updateLeadStatus(sql: SqlStorage, id: string, status: LeadStatus): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sb_leads WHERE id = ?', id).toArray()[0]
  if (!exists) return false
  sql.exec('UPDATE sb_leads SET status = ?, updated_at = ? WHERE id = ?', status, Date.now(), id)
  return true
}

export function deleteLead(sql: SqlStorage, id: string): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sb_leads WHERE id = ?', id).toArray()[0]
  if (!exists) return false
  sql.exec('DELETE FROM sb_leads WHERE id = ?', id)
  return true
}

function csvCell(val: string | number | null | undefined): string {
  const s = val == null ? '' : String(val)
  // Guard against spreadsheet formula injection (=, +, -, @)
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function exportLeadsCsv(sql: SqlStorage): string {
  const leads = listLeads(sql)
  const header = ['id', 'nama', 'kontak', 'kebutuhan', 'status', 'catatan', 'dibuat_pada'].join(',')
  const lines = leads.map(l =>
    [
      csvCell(l.id),
      csvCell(l.name),
      csvCell(l.contact || (isWaUserId(l.channel_user_id ?? '') ? '' : l.channel_user_id)),
      csvCell(l.intent),
      csvCell(l.status),
      csvCell(l.notes),
      csvCell(new Date(l.created_at).toISOString()),
    ].join(','),
  )
  return [header, ...lines].join('\r\n')
}

type RawTicket = {
  id: string
  conversation_id: string | null
  category: string
  summary: string
  transcript: string
  status: string
  resolved_at: number | null
  resolved_by_user_id: number | null
  resolved_by_name: string | null
  created_at: number
}

export function listTickets(sql: SqlStorage, status?: string): TicketRow[] {
  const clause = status === 'open' || status === 'resolved' ? 'WHERE t.status = ?' : ''
  const params = clause ? [status] : []
  return sql
    .exec<RawTicket>(
      `SELECT t.*, COALESCE(NULLIF(u.display_name, ''), u.username) AS resolved_by_name
       FROM sb_tickets t
       LEFT JOIN users u ON u.id = t.resolved_by_user_id
       ${clause}
       ORDER BY CASE WHEN t.status = 'open' THEN 0 ELSE 1 END, t.created_at DESC
       LIMIT 200`,
      ...params,
    )
    .toArray()
    .map(r => ({
      ...r,
      category: r.category as TicketCategory,
      status: r.status === 'resolved' ? 'resolved' : 'open',
    }))
}

export function resolveTicket(sql: SqlStorage, id: string, userId: number | null): boolean {
  const row = sql
    .exec<{ id: string; conversation_id: string | null }>('SELECT id, conversation_id FROM sb_tickets WHERE id = ?', id)
    .toArray()[0]
  if (!row) return false
  sql.exec(
    "UPDATE sb_tickets SET status = 'resolved', resolved_at = ?, resolved_by_user_id = ? WHERE id = ?",
    Date.now(),
    userId,
    id,
  )
  if (row.conversation_id) {
    sql.exec('UPDATE sb_conversations SET open_ticket_id = NULL WHERE id = ? AND open_ticket_id = ?', row.conversation_id, id)
  }
  return true
}

// Conversations, messages, leads, tickets, anti-spam, and webhook dedupe DB operations.
// Runs inside Durable Object `Db` (synchronous SQLite).
import type { AppendMessageInput, ChannelId, ConversationRow, LeadInput, MessageRow, TicketInput } from './contract'

export const SPAM_SNOOZE_MS = 60 * 60 * 1000 // 1 hour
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
}

function toConv(r: RawConv): ConversationRow {
  return { ...r, channel: r.channel as ChannelId }
}

export function getOrCreateConversation(
  sql: SqlStorage,
  channel: ChannelId,
  channelUserId: string,
  displayName?: string,
): ConversationRow {
  const existing = sql
    .exec<RawConv>(
      'SELECT * FROM sb_conversations WHERE channel = ? AND channel_user_id = ?',
      channel,
      channelUserId,
    )
    .toArray()[0]
  if (existing) {
    if (displayName && displayName !== existing.display_name) {
      sql.exec('UPDATE sb_conversations SET display_name = ? WHERE id = ?', displayName, existing.id)
      return toConv({ ...existing, display_name: displayName })
    }
    return toConv(existing)
  }

  const id = crypto.randomUUID()
  const now = Date.now()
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

export function touchConversation(sql: SqlStorage, id: string, now = Date.now()) {
  sql.exec('UPDATE sb_conversations SET last_message_at = ? WHERE id = ?', now, id)
}

export function setOpenTicket(sql: SqlStorage, id: string, ticketId: string | null) {
  sql.exec('UPDATE sb_conversations SET open_ticket_id = ? WHERE id = ?', ticketId, id)
}

export function appendMessage(sql: SqlStorage, input: AppendMessageInput): string {
  const id = crypto.randomUUID()
  const now = Date.now()
  sql.exec(
    `INSERT INTO sb_messages
       (id, conversation_id, role, content, tool_calls_json, model_used, input_tokens, output_tokens, cached_input_tokens, audio_seconds, image_count, cost_usd, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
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
    now,
  )
  touchConversation(sql, input.conversationId, now)
  return id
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
}

export function lastMessages(sql: SqlStorage, conversationId: string, limit = 20): MessageRow[] {
  const rows = sql
    .exec<RawMessage>(
      `SELECT * FROM (
         SELECT * FROM sb_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?
       ) ORDER BY created_at ASC`,
      conversationId,
      limit,
    )
    .toArray()
  return rows.map(r => ({ ...r, role: r.role as MessageRow['role'] }))
}

/** True when the same normalized text already appeared >= 2 times among the last 5 user messages (making this the 3rd). */
export function isRepeatSpam(sql: SqlStorage, conversationId: string, incomingText: string): boolean {
  const norm = incomingText.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!norm) return false
  const recent = sql
    .exec<{ content: string }>(
      "SELECT content FROM sb_messages WHERE conversation_id = ? AND role = 'user' ORDER BY created_at DESC LIMIT 5",
      conversationId,
    )
    .toArray()
  let matches = 0
  for (const r of recent) {
    if (r.content.trim().toLowerCase().replace(/\s+/g, ' ') === norm) matches++
  }
  return matches >= 2
}

/** True when the conversation has reached the daily user-turn cap in the last 24 hours. */
export function isOverDailyCap(sql: SqlStorage, conversationId: string, cap = DAILY_TURN_CAP, now = Date.now()): boolean {
  const since = now - 24 * 60 * 60 * 1000
  const row = sql
    .exec<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sb_messages WHERE conversation_id = ? AND role = 'user' AND created_at >= ?",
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

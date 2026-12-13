// Conversations, messages, leads, tickets, anti-spam, and webhook dedupe DB operations.
// Runs inside Durable Object `Db` (synchronous SQLite).
import type {
  AppendMessageInput,
  ChannelId,
  ConversationRow,
  InboxConversationItem,
  LeadInput,
  LeadRow,
  LeadStatus,
  MessageRow,
  TicketCategory,
  TicketInput,
  TicketRow,
} from './contract'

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

// --- Inbox, Leads, and Tickets queries ---------------------------------------

type RawInboxItem = RawConv & {
  last_message: string | null
  last_role: string | null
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
              (SELECT m.content FROM sb_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
              (SELECT m.role FROM sb_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_role,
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
    last_message: r.last_message,
    last_role: r.last_role,
    message_count: Number(r.message_count ?? 0),
    is_paused: Boolean(r.paused_until && r.paused_until > now),
    has_open_ticket: Boolean(r.open_ticket_id),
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
      csvCell(l.contact || l.channel_user_id),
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

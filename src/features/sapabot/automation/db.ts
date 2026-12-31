// SQLite helpers for Phase 6 automation (insights, customer facts, flywheel suggestions, follow-ups, watchdog, purge).
// Runs inside Durable Object `Db`.
import { getSetting } from '@/features/settings/read'
import type { SendOutcome } from '../channels/sender'
import { claimWebhookRequestId, storeSent } from '../conversations'
import { followupMessageId, keepWaId } from '../delivery'
import type { AutonomyLevel, ImprovementSuggestion, InsightRow, Resolution, Sentiment, SuggestionPayload } from '../contract'

export const IDLE_FOR_INSIGHTS_MS = 3 * 60 * 60 * 1000 // 3h
export const FOLLOWUP_MIN_IDLE_MS = 3 * 60 * 60 * 1000 // 3h
export const FOLLOWUP_MAX_IDLE_MS = 20 * 60 * 60 * 1000 // 20h
export const PURGE_AGE_MS = 90 * 24 * 60 * 60 * 1000 // 90 days
/** Messages deleted in one write, so that customers' messages get in between. */
export const PURGE_BATCH = 500
/**
 * Messages deleted in one night. One costs a row written, and at most one more for each index of the table, and the Free
 * Plan has 100,000 a day for everything: the first night of an old installation may find years of messages, and must
 * leave room for the next day's customers.
 */
export const PURGE_PER_NIGHT = 6_000
export const MAX_LESSONS = 15

// --- Insights & Customer Facts ----------------------------------------------

/**
 * The conversation has an exchange to grade: a customer message, and an answer (bot or team) since the last analysis.
 * One that did not reach the customer is no answer. Customer messages alone, such as those stored while the conversation is paused, do not cost an AI call. One that the AI
 * graded in an unusable form waits for a new message: the same text would mostly fail, and be paid for, again.
 */
const HAS_NEW_ANSWER = `c.last_message_at > COALESCE(c.grade_failed_at, 0)
         AND EXISTS (SELECT 1 FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user')
         AND EXISTS (SELECT 1 FROM sb_messages m WHERE m.conversation_id = c.id AND m.role != 'user'
                       AND m.auto_ref IS NULL AND m.send_error IS NULL AND m.created_at > COALESCE(i.analyzed_at, 0))`

export function pickPendingInsights(sql: SqlStorage, now = Date.now(), limit = 10): { id: string; last_message_at: number; open_tickets: number }[] {
  return sql
    .exec<{ id: string; last_message_at: number; open_tickets: number }>(
      `SELECT c.id, c.last_message_at,
              (SELECT COUNT(*) FROM sb_tickets t WHERE t.conversation_id = c.id AND t.status != 'resolved') AS open_tickets
       FROM sb_conversations c
       LEFT JOIN sb_conversation_insights i ON i.conversation_id = c.id
       WHERE c.last_message_at < ?
         AND ${HAS_NEW_ANSWER}
       ORDER BY c.last_message_at DESC
       LIMIT ?`,
      now - IDLE_FOR_INSIGHTS_MS,
      limit,
    )
    .toArray()
}

export function countPendingInsights(sql: SqlStorage, now = Date.now()): number {
  return (
    sql
      .exec<{ n: number }>(
        `SELECT COUNT(*) AS n
         FROM sb_conversations c
         LEFT JOIN sb_conversation_insights i ON i.conversation_id = c.id
         WHERE c.last_message_at < ?
           AND ${HAS_NEW_ANSWER}`,
        now - IDLE_FOR_INSIGHTS_MS,
      )
      .toArray()[0]?.n ?? 0
  )
}

/** The AI's grade was unusable; `upTo` is the last message it read. */
export function gradeFailed(sql: SqlStorage, conversationId: string, upTo: number) {
  sql.exec('UPDATE sb_conversations SET grade_failed_at = ? WHERE id = ?', upTo, conversationId)
}

export function upsertInsight(
  sql: SqlStorage,
  input: {
    conversationId: string
    analyzedAt: number
    sentiment: Sentiment
    resolution: Resolution
    botScore: number
    topics: string[]
    summary: string
    missedKb: string | null
    saleOpportunity: boolean
    customerFacts: string[]
  },
) {
  sql.exec(
    `INSERT INTO sb_conversation_insights
       (conversation_id, analyzed_at, sentiment, resolution, bot_score, topics_json, summary, missed_kb, sale_opportunity)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       analyzed_at = excluded.analyzed_at,
       sentiment = excluded.sentiment,
       resolution = excluded.resolution,
       bot_score = excluded.bot_score,
       topics_json = excluded.topics_json,
       summary = excluded.summary,
       missed_kb = excluded.missed_kb,
       draft_failed = 0,
       sale_opportunity = excluded.sale_opportunity`,
    input.conversationId,
    input.analyzedAt,
    input.sentiment,
    input.resolution,
    input.botScore,
    JSON.stringify(input.topics),
    input.summary,
    input.missedKb,
    input.saleOpportunity ? 1 : 0,
  )
  for (const fact of input.customerFacts) {
    const clean = fact.trim().slice(0, 200)
    if (!clean) continue
    sql.exec(
      'INSERT OR IGNORE INTO sb_customer_facts (conversation_id, fact, learned_at) VALUES (?, ?, ?)',
      input.conversationId,
      clean,
      input.analyzedAt,
    )
  }
}

export function listInsights(sql: SqlStorage, limit = 50): InsightRow[] {
  const rows = sql
    .exec<{
      conversation_id: string
      display_name: string | null
      channel: string
      analyzed_at: number
      sentiment: string
      resolution: string
      bot_score: number
      topics_json: string | null
      summary: string | null
      missed_kb: string | null
      sale_opportunity: number
    }>(
      `SELECT i.*, c.display_name, c.channel
       FROM sb_conversation_insights i
       JOIN sb_conversations c ON c.id = i.conversation_id
       ORDER BY i.analyzed_at DESC
       LIMIT ?`,
      limit,
    )
    .toArray()
  return rows.map(r => {
    let topics: string[] = []
    if (r.topics_json) {
      try {
        const parsed = JSON.parse(r.topics_json)
        if (Array.isArray(parsed)) topics = parsed.filter(t => typeof t === 'string')
      } catch {
        topics = []
      }
    }
    return {
      conversation_id: r.conversation_id,
      display_name: r.display_name,
      channel: r.channel,
      analyzed_at: r.analyzed_at,
      sentiment: (r.sentiment as Sentiment) || 'neutral',
      resolution: (r.resolution as Resolution) || 'resolved',
      bot_score: r.bot_score ?? 3,
      topics,
      summary: r.summary ?? '',
      missed_kb: r.missed_kb,
      sale_opportunity: r.sale_opportunity === 1,
    }
  })
}

export function getCustomerFacts(sql: SqlStorage, conversationId: string, limit = 8): string[] {
  return sql
    .exec<{ fact: string }>(
      'SELECT fact FROM sb_customer_facts WHERE conversation_id = ? ORDER BY learned_at DESC LIMIT ?',
      conversationId,
      limit,
    )
    .toArray()
    .map(r => r.fact)
}

/**
 * Questions the bot could not answer, without those that have a proposal already, whatever became of it, and those whose
 * draft was unusable and that nobody asked since.
 */
export function listMissedKbQuestions(sql: SqlStorage, sinceMs: number, limit = 10): { question: string; n: number }[] {
  return sql
    .exec<{ question: string; n: number }>(
      `SELECT missed_kb AS question, COUNT(*) AS n
       FROM sb_conversation_insights
       WHERE missed_kb IS NOT NULL AND TRIM(missed_kb) != '' AND analyzed_at >= ?
         AND NOT EXISTS (SELECT 1 FROM sb_improvement_suggestions s WHERE s.kind = 'kb_entry' AND s.fingerprint = missed_kb)
       GROUP BY missed_kb
       HAVING MIN(draft_failed) = 0
       ORDER BY n DESC
       LIMIT ?`,
      sinceMs,
      limit,
    )
    .toArray()
}

/** The AI's draft for this question was unusable: it waits until a newly graded conversation asks it again. */
export function draftFailed(sql: SqlStorage, question: string) {
  sql.exec('UPDATE sb_conversation_insights SET draft_failed = 1 WHERE missed_kb = ? AND draft_failed = 0', question)
}

/**
 * Conversations where the team wrote, the latest first, without those that have a proposal already and those where the
 * AI found no lesson, or gave an unusable answer, up to the team's last message (`last_at`).
 */
export function listRecentTakeoverConvs(sql: SqlStorage, sinceMs: number, limit = 10): { conversation_id: string; display_name: string | null; last_at: number }[] {
  return sql
    .exec<{ conversation_id: string; display_name: string | null; last_at: number }>(
      `SELECT m.conversation_id, c.display_name, MAX(m.created_at) AS last_at
       FROM sb_messages m
       JOIN sb_conversations c ON c.id = m.conversation_id
       WHERE m.role = 'owner' AND m.created_at >= ?
         AND m.created_at > COALESCE(c.lesson_checked_at, 0)
         AND NOT EXISTS (SELECT 1 FROM sb_improvement_suggestions s WHERE s.kind = 'leccion' AND s.fingerprint = m.conversation_id)
       GROUP BY m.conversation_id
       ORDER BY last_at DESC
       LIMIT ?`,
      sinceMs,
      limit,
    )
    .toArray()
}

export function noLessonIn(sql: SqlStorage, conversationId: string, upTo: number) {
  sql.exec('UPDATE sb_conversations SET lesson_checked_at = ? WHERE id = ?', upTo, conversationId)
}

// --- One run at a time ------------------------------------------------------

/** Longer than a run by hand can take; one that was cut off blocks the button no longer than this. */
const AI_RUN_MS = 10 * 60_000
/** The rest after a run, so that pressing again and again does not spend the owner's money. */
export const AI_REST_MS = 60_000

/** False while another run of this kind goes on, or one just ended: two at once would pay twice for the same rows. */
export const claimAiRun = (sql: SqlStorage, kind: string, now = Date.now()) => claimWebhookRequestId(sql, `ai-run:${kind}`, AI_RUN_MS, now)
export function endAiRun(sql: SqlStorage, kind: string, now = Date.now()) {
  sql.exec('UPDATE sb_rate SET reset_at = ? WHERE key = ?', now + AI_REST_MS, `ai-run:${kind}`)
}

// --- Flywheel Suggestions & Learned Lessons ---------------------------------

export function suggestionExists(sql: SqlStorage, kind: 'kb_entry' | 'leccion', fingerprint: string): boolean {
  return (
    sql
      .exec<{ id: string }>('SELECT id FROM sb_improvement_suggestions WHERE kind = ? AND fingerprint = ?', kind, fingerprint)
      .toArray().length > 0
  )
}

export function createSuggestionIfNew(
  sql: SqlStorage,
  input: {
    kind: 'kb_entry' | 'leccion'
    fingerprint: string
    title: string
    payload: SuggestionPayload
    evidence?: string
  },
): string | null {
  if (suggestionExists(sql, input.kind, input.fingerprint)) return null
  const id = crypto.randomUUID()
  sql.exec(
    `INSERT OR IGNORE INTO sb_improvement_suggestions
       (id, kind, fingerprint, title, payload_json, evidence, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'proposed', ?)`,
    id,
    input.kind,
    input.fingerprint,
    input.title.slice(0, 200),
    JSON.stringify(input.payload),
    input.evidence ?? null,
    Date.now(),
  )
  return id
}

export function listSuggestions(sql: SqlStorage, status?: string): ImprovementSuggestion[] {
  const clause = status && ['proposed', 'applied', 'dismissed'].includes(status) ? 'WHERE status = ?' : ''
  const params = clause ? [status] : []
  return sql
    .exec<{
      id: string
      kind: string
      fingerprint: string
      title: string
      payload_json: string
      evidence: string | null
      status: string
      created_at: number
      applied_at: number | null
    }>(`SELECT * FROM sb_improvement_suggestions ${clause} ORDER BY created_at DESC LIMIT 100`, ...params)
    .toArray()
    .map(r => {
      let payload: SuggestionPayload = {}
      try {
        payload = JSON.parse(r.payload_json) as SuggestionPayload
      } catch {
        payload = {}
      }
      return {
        id: r.id,
        kind: r.kind === 'leccion' ? 'leccion' : 'kb_entry',
        fingerprint: r.fingerprint,
        title: r.title,
        payload,
        evidence: r.evidence,
        status: (r.status as ImprovementSuggestion['status']) || 'proposed',
        created_at: r.created_at,
        applied_at: r.applied_at,
      }
    })
}

export function getSuggestion(sql: SqlStorage, id: string): ImprovementSuggestion | null {
  return listSuggestions(sql).find(s => s.id === id) ?? null
}

export function setSuggestionStatus(sql: SqlStorage, id: string, status: 'applied' | 'dismissed'): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sb_improvement_suggestions WHERE id = ?', id).toArray()[0]
  if (!exists) return false
  sql.exec(
    'UPDATE sb_improvement_suggestions SET status = ?, applied_at = ? WHERE id = ?',
    status,
    status === 'applied' ? Date.now() : null,
    id,
  )
  return true
}

export function getLearnedLessons(sql: SqlStorage): string[] {
  try {
    const raw = getSetting(sql, 'sapabot.learnedLessons')
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function saveLearnedLessons(sql: SqlStorage, lessons: string[]) {
  const trimmed = [...new Set(lessons.map(l => l.trim()).filter(Boolean))].slice(-MAX_LESSONS)
  const value = JSON.stringify(JSON.stringify(trimmed))
  sql.exec(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('sapabot.learnedLessons', ?, datetime('now'), NULL)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    value,
  )
}

export function getAutonomyLevel(sql: SqlStorage): AutonomyLevel {
  return getSetting(sql, 'sapabot.autonomyLevel') === 'copilot' ? 'copilot' : 'manual'
}

export function setAutonomyLevel(sql: SqlStorage, level: AutonomyLevel) {
  sql.exec(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES ('sapabot.autonomyLevel', ?, datetime('now'), NULL)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    JSON.stringify(level),
  )
}

// --- Follow-up, Watchdog, & 90-day Purge ------------------------------------

export interface FollowupCandidate {
  id: string
  channel: string
  channel_user_id: string
  display_name: string | null
  reason: 'hot' | 'active'
}

/** How often a follow-up is tried in all, one sweep (30 minutes) apart. */
export const FOLLOWUP_ATTEMPTS = 3

/** Customers for a follow-up: those who never had one, then those whose follow-up failed and has tries left. */
export function pickFollowupCandidates(sql: SqlStorage, now = Date.now(), limit = 6): FollowupCandidate[] {
  const rows = sql
    .exec<{
      id: string
      channel: string
      channel_user_id: string
      display_name: string | null
      sale_opportunity: number | null
      exchanges: number
    }>(
      `SELECT * FROM (
         SELECT c.id, c.channel, c.channel_user_id, c.display_name,
                i.sale_opportunity, COALESCE(f.attempts, 0) AS attempts,
                (SELECT MAX(created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS last_user_at,
                (SELECT COUNT(*) FROM (
                   SELECT role, LAG(role) OVER (ORDER BY m.created_at, m.rowid) AS previous
                   FROM sb_messages m WHERE m.conversation_id = c.id
                     AND (m.role != 'user' OR m.auto_ref IS NULL OR m.auto_ref LIKE 'reply:%')
                 ) WHERE role = 'user' AND previous IS NOT 'user') AS exchanges,
                (SELECT role FROM sb_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_role
         FROM sb_conversations c
         LEFT JOIN sb_conversation_insights i ON i.conversation_id = c.id
         LEFT JOIN sb_followup_sends f ON f.conversation_id = c.id
         WHERE (f.conversation_id IS NULL OR (f.status = 'failed' AND f.attempts < ${FOLLOWUP_ATTEMPTS}))
           AND (c.paused_until IS NULL OR c.paused_until < ?)
       )
       WHERE last_user_at IS NOT NULL
         AND last_user_at <= ? AND last_user_at >= ?
         AND last_role = 'assistant'
         AND (COALESCE(sale_opportunity, 0) = 1 OR exchanges >= 4)
       ORDER BY attempts, COALESCE(sale_opportunity, 0) DESC, exchanges DESC
       LIMIT ?`,
      now,
      now - FOLLOWUP_MIN_IDLE_MS,
      now - FOLLOWUP_MAX_IDLE_MS,
      limit,
    )
    .toArray()
  return rows.map(r => ({
    id: r.id,
    channel: r.channel,
    channel_user_id: r.channel_user_id,
    display_name: r.display_name,
    reason: r.sale_opportunity === 1 ? 'hot' : 'active',
  }))
}

/** Follow-ups that customers got, or may have got, for the daily limit. A failed one would otherwise block its own next try. */
export function countFollowupsSentLast24h(sql: SqlStorage, now = Date.now()): number {
  return (
    sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM sb_followup_sends WHERE sent_at >= ? AND status != 'failed'", now - 24 * 60 * 60 * 1000)
      .toArray()[0]?.n ?? 0
  )
}

/** Takes a conversation for a follow-up. False when it got one, may have got one, or has no tries left. */
export function claimFollowupSend(sql: SqlStorage, conversationId: string, reason: 'hot' | 'active', now = Date.now()): boolean {
  return sql.exec(
    `INSERT INTO sb_followup_sends (conversation_id, reason, sent_at, status) VALUES (?, ?, ?, 'unknown')
     ON CONFLICT(conversation_id) DO UPDATE SET reason = excluded.reason, sent_at = excluded.sent_at, status = 'unknown', attempts = attempts + 1
       WHERE status = 'failed' AND attempts < ${FOLLOWUP_ATTEMPTS}
     RETURNING 1`,
    conversationId, reason, now,
  ).toArray().length > 0
}

/** Keeps what became of a claimed follow-up. `message` is null when the AI wrote none: then there is nothing to show. */
export function finishFollowupSend(sql: SqlStorage, conversationId: string, message: { content: string; modelUsed?: string } | null, { status, error, waId }: SendOutcome) {
  // As for a campaign (`finishCampaignSend`): an earlier try may have arrived meanwhile.
  const open = sql.exec("UPDATE sb_followup_sends SET status = ? WHERE conversation_id = ? AND status = 'unknown' RETURNING 1", status, conversationId).toArray().length > 0
  if (!message) return null
  const id = followupMessageId(conversationId)
  storeSent(sql, { ...message, id, conversationId }, open ? error : null)
  return open && waId ? keepWaId(sql, waId, id).alert : null
}

export function countRecentBotFailures(sql: SqlStorage, windowMs = 30 * 60 * 1000, now = Date.now()): number {
  return (
    sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM sb_messages WHERE role = 'assistant' AND content LIKE 'Maaf, terjadi gangguan sementara%' AND created_at >= ?",
        now - windowMs,
      )
      .toArray()[0]?.n ?? 0
  )
}

/**
 * Deletes up to `limit` messages of more than 90 days ago, the oldest first, and says how many. The conversations with an
 * open ticket keep theirs: the team still has to read them.
 */
export function purgeOldMessages(sql: SqlStorage, limit = PURGE_BATCH, now = Date.now()): number {
  return sql.exec(
    `DELETE FROM sb_messages WHERE rowid IN (
       SELECT rowid FROM sb_messages
       WHERE created_at < ? AND conversation_id NOT IN (
         SELECT conversation_id FROM sb_tickets WHERE status = 'open' AND conversation_id IS NOT NULL)
       ORDER BY created_at LIMIT ?)
     RETURNING 1`,
    now - PURGE_AGE_MS, limit,
  ).toArray().length
}

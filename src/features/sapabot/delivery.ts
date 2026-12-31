// What WhatsApp Cloud API reports about messages it took: whether they arrived (SPEC 7.7). Runs inside `Db`.
// `sb_wa_sent` holds one row per message sent, by Meta's own id, until the first report that it arrived. So one message
// costs one row and its deletion, however many reports come, and whatever is reported after the arrival finds nothing.
import { addFailedPart, dropFailedPart, isReport } from './channels/send-error'
import type { ConversationTicketAlert, WaReport } from './contract'
import { isCampaignMessage, openFailedSendTicket } from './conversations'

/** One message per campaign and customer, and one follow-up per customer: another try takes the place of the failed one. */
export const campaignMessageId = (campaignKey: string, conversationId: string) => `${conversationId}:campaign:${campaignKey}`
export const followupMessageId = (conversationId: string) => `${conversationId}:followup`

/** Meta repeats a report for 7 days, and a phone may be off for weeks. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000

type Sent = { message_id: string | null; part: number; parts: number; error: string | null }

/**
 * Keeps the id that Meta gave to a message, or to one part of a long answer. A failure may be reported before this runs:
 * then it counts now. `changed` is true when that changed what staff see; `alert` is set when a ticket was opened.
 */
export function keepWaId(sql: SqlStorage, waId: string, messageId: string, part = 1, parts = 1, now = Date.now()): { changed: boolean; alert: ConversationTicketAlert | null } {
  const { error } = sql.exec<{ error: string | null }>(
    `INSERT INTO sb_wa_sent (wa_id, message_id, part, parts, at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(wa_id) DO UPDATE SET message_id = excluded.message_id, part = excluded.part, parts = excluded.parts
     RETURNING error`,
    waId, messageId, part, parts, now,
  ).one()
  if (error === null) return { changed: false, alert: null }
  return { changed: true, alert: markFailed(sql, messageId, part, parts, error) }
}

/** Takes in reports, which come late, twice, and in any order. `changed` is true when one changed what staff see. */
export function applyWaReports(sql: SqlStorage, reports: WaReport[], now = Date.now()): { changed: boolean; alerts: ConversationTicketAlert[] } {
  let changed = false
  const alerts: ConversationTicketAlert[] = []
  for (const { waId, error } of reports) {
    const sent = sql.exec<Sent>('SELECT message_id, part, parts, error FROM sb_wa_sent WHERE wa_id = ?', waId).toArray()[0]
    if (error === null) {
      if (!sent) continue
      sql.exec('DELETE FROM sb_wa_sent WHERE wa_id = ?', waId)
      if (sent.error === null || !sent.message_id) continue
      markArrived(sql, sent.message_id, sent.part)
    } else {
      // A repeat, also one for an earlier try of a message that went out again since.
      if (sent?.error) continue
      // An id that is not known (yet): kept for `keepWaId`. One of another app on the same number is forgotten in time.
      sql.exec('INSERT INTO sb_wa_sent (wa_id, error, at) VALUES (?, ?, ?) ON CONFLICT(wa_id) DO UPDATE SET error = excluded.error', waId, error, now)
      if (!sent?.message_id) continue
      const alert = markFailed(sql, sent.message_id, sent.part, sent.parts, error)
      if (alert) alerts.push(alert)
    }
    changed = true
  }
  return { changed, alerts }
}

export function forgetOldWaIds(sql: SqlStorage, now = Date.now()) {
  sql.exec('DELETE FROM sb_wa_sent WHERE at < ?', now - KEPT_MS)
}

const sendErrorOfMessage = (sql: SqlStorage, id: string) =>
  sql.exec<{ send_error: string | null }>('SELECT send_error FROM sb_messages WHERE id = ?', id).toArray()[0]?.send_error ?? null

const setSendError = (sql: SqlStorage, id: string, error: string | null) => sql.exec('UPDATE sb_messages SET send_error = ? WHERE id = ?', error, id)

function markFailed(sql: SqlStorage, messageId: string, part: number, parts: number, error: string): ConversationTicketAlert | null {
  const msg = sql.exec<{ conversation_id: string; send_error: string | null }>(
    'SELECT conversation_id, send_error FROM sb_messages WHERE id = ?', messageId,
  ).toArray()[0]
  const kept = msg?.send_error ?? null
  // What the sending itself ran into stays: a later part that perhaps arrived makes the whole answer uncertain.
  if (kept === null || isReport(kept)) setSendError(sql, messageId, addFailedPart(kept, error, part, parts))
  settle(sql, messageId, 'failed')
  if (!msg || kept !== null || isCampaignMessage(messageId)) return null
  return openFailedSendTicket(sql, msg.conversation_id, error)
}

/** It arrived after all: never sent again, whatever another try of it ended with. */
function markArrived(sql: SqlStorage, messageId: string, part: number) {
  if (settle(sql, messageId, 'sent')) {
    setSendError(sql, messageId, null)
    sql.exec('DELETE FROM sb_wa_sent WHERE message_id = ?', messageId)
    return
  }
  const kept = sendErrorOfMessage(sql, messageId)
  if (kept !== null && isReport(kept)) setSendError(sql, messageId, dropFailedPart(kept, part))
}

/** Keeps the result with the campaign or the follow-up of this message. False when it is of neither. */
function settle(sql: SqlStorage, messageId: string, status: 'sent' | 'failed'): boolean {
  // Conversation ids hold no colon; a campaign's code may.
  const [, conversationId, campaignKey] = /^([^:]+):(?:campaign:(.*)|followup)$/s.exec(messageId) ?? []
  if (conversationId === undefined) return false
  // `unknown` is a try that is going on or that got no answer: a report about an earlier one says only that it arrived.
  const from = status === 'sent' ? "status != 'sent'" : "status = 'sent'"
  if (campaignKey === undefined) sql.exec(`UPDATE sb_followup_sends SET status = ? WHERE conversation_id = ? AND ${from}`, status, conversationId)
  else sql.exec(`UPDATE sb_template_sends SET status = ? WHERE campaign_key = ? AND conversation_id = ? AND ${from}`, status, campaignKey, conversationId)
  return true
}

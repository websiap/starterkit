// Broadcast campaigns, audience segments, anti-duplicate send lock, and privacy-friendly tracked links.
import { database } from '@/server/db'
import { explainSendError } from './channels/send-error'
import { trySend, type SendOutcome } from './channels/sender'
import { sleepMs } from './channels/shared'
import type { ChannelId } from './contract'
import { storeSent } from './conversations'
import { campaignMessageId, keepWaId } from './delivery'

export type SegmentId = 'in_window_24h' | 'hot_opportunities' | 'telegram_all' | 'gowa_recent_7d'

export interface SegmentSummary {
  id: SegmentId
  label: string
  description: string
  count: number
}

export interface SegmentMember {
  id: string
  channel: ChannelId
  channel_user_id: string
  display_name: string | null
  in_window: boolean
}

export interface CampaignResult {
  segmentId: SegmentId
  campaignKey: string
  audience: number
  sent: number
  skippedDuplicate: number
  skippedQuota: number
  /** Refused: the next send with the same code tries them again. */
  failed: number
  /** The channel did not answer. The message may have arrived, so it is not sent again. */
  uncertain: number
}

const WINDOW_23H_MS = 23 * 60 * 60 * 1000
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
export const DEFAULT_DAILY_CAMPAIGN_CAP = 250
export const SAFE_GOWA_BATCH_CAP = 25

type RawMember = {
  id: string
  channel: string
  channel_user_id: string
  display_name: string | null
  last_user_at: number | null
}

/** DB-side helpers (run inside Durable Object `Db`). */
export function getSegmentMembers(sql: SqlStorage, segmentId: SegmentId, now = Date.now()): SegmentMember[] {
  let rows: RawMember[] = []
  if (segmentId === 'in_window_24h') {
    rows = sql
      .exec<RawMember>(
        `SELECT c.id, c.channel, c.channel_user_id, c.display_name,
                (SELECT MAX(m.created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS last_user_at
         FROM sb_conversations c
         WHERE (SELECT MAX(m.created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') >= ?
         ORDER BY c.last_message_at DESC
         LIMIT 250`,
        now - WINDOW_23H_MS,
      )
      .toArray()
  } else if (segmentId === 'hot_opportunities') {
    rows = sql
      .exec<RawMember>(
        `SELECT c.id, c.channel, c.channel_user_id, c.display_name,
                (SELECT MAX(m.created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS last_user_at
         FROM sb_conversations c
         JOIN sb_conversation_insights i ON i.conversation_id = c.id
         WHERE i.sale_opportunity = 1
         ORDER BY i.analyzed_at DESC
         LIMIT 250`,
      )
      .toArray()
  } else if (segmentId === 'telegram_all') {
    rows = sql
      .exec<RawMember>(
        `SELECT c.id, c.channel, c.channel_user_id, c.display_name,
                (SELECT MAX(m.created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS last_user_at
         FROM sb_conversations c
         WHERE c.channel = 'telegram'
         ORDER BY c.last_message_at DESC
         LIMIT 250`,
      )
      .toArray()
  } else if (segmentId === 'gowa_recent_7d') {
    rows = sql
      .exec<RawMember>(
        `SELECT c.id, c.channel, c.channel_user_id, c.display_name,
                (SELECT MAX(m.created_at) FROM sb_messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS last_user_at
         FROM sb_conversations c
         WHERE c.channel = 'gowa' AND c.last_message_at >= ?
         ORDER BY c.last_message_at DESC
         LIMIT ?`,
        now - SEVEN_DAYS_MS,
        SAFE_GOWA_BATCH_CAP,
      )
      .toArray()
  }

  return rows.map(r => ({
    id: r.id,
    channel: r.channel as ChannelId,
    channel_user_id: r.channel_user_id,
    display_name: r.display_name,
    in_window: Boolean(r.last_user_at && r.last_user_at >= now - WINDOW_23H_MS),
  }))
}

export function listSegments(sql: SqlStorage, now = Date.now()): SegmentSummary[] {
  const defs: { id: SegmentId; label: string; description: string }[] = [
    {
      id: 'in_window_24h',
      label: 'Aktif < 23 jam (semua kanal)',
      description: 'Pelanggan yang baru menghubungi dalam 23 jam terakhir. WhatsApp hanya mengizinkan pesan bebas sampai 24 jam setelah pesan terakhir pelanggan.',
    },
    {
      id: 'hot_opportunities',
      label: 'Peluang Jual Terbuka',
      description: 'Percakapan yang ditandai memiliki peluang penjualan oleh Wawasan AI.',
    },
    {
      id: 'telegram_all',
      label: 'Semua Pelanggan Telegram',
      description: 'Seluruh kontak Telegram yang pernah mengirim pesan ke bot.',
    },
    {
      id: 'gowa_recent_7d',
      label: 'Pelanggan GOWA (7 hari terakhir)',
      description: `Dibatasi maksimal ${SAFE_GOWA_BATCH_CAP} penerima per kirim dengan jeda aman anti-ban.`,
    },
  ]
  return defs.map(d => ({ ...d, count: getSegmentMembers(sql, d.id, now).length }))
}

/** Messages that customers got, or may have got, for the daily limit. */
export function countCampaignSends24h(sql: SqlStorage, now = Date.now()): number {
  return (
    sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM sb_template_sends WHERE sent_at >= ? AND status != 'failed'", now - 24 * 60 * 60 * 1000)
      .toArray()[0]?.n ?? 0
  )
}

/**
 * Takes a customer for this campaign. False for one who got the message, or may have got it (a send that is going on, or
 * that ended without an answer): the campaign's code promises that nobody gets it twice. One whom the channel refused is
 * taken again.
 */
export function claimCampaignSend(
  sql: SqlStorage,
  campaignKey: string,
  conversationId: string,
  kind: 'freeform' | 'template',
  now = Date.now(),
): boolean {
  return sql.exec(
    `INSERT INTO sb_template_sends (campaign_key, conversation_id, kind, sent_at, status) VALUES (?, ?, ?, ?, 'unknown')
     ON CONFLICT(campaign_key, conversation_id) DO UPDATE SET kind = excluded.kind, sent_at = excluded.sent_at, status = 'unknown'
       WHERE status = 'failed'
     RETURNING 1`,
    campaignKey, conversationId, kind, now,
  ).toArray().length > 0
}

/** Keeps what became of a claimed message, with the campaign and in the customer's thread. */
export function finishCampaignSend(sql: SqlStorage, campaignKey: string, conversationId: string, content: string, { status, error, waId }: SendOutcome) {
  // No longer `unknown`: WhatsApp reported meanwhile that an earlier try, which it had called failed, arrived. That counts.
  const open = sql.exec(
    "UPDATE sb_template_sends SET status = ? WHERE campaign_key = ? AND conversation_id = ? AND status = 'unknown' RETURNING 1", status, campaignKey, conversationId,
  ).toArray().length > 0
  const id = campaignMessageId(campaignKey, conversationId)
  storeSent(sql, { id, conversationId, content }, open ? error : null)
  if (open && waId) keepWaId(sql, waId, id)
}

export interface CampaignProblem {
  conversation_id: string
  display_name: string | null
  channel: ChannelId
  channel_user_id: string
  /** Null when the message, and the reason with it, is gone after 90 days, or the app stopped while sending. */
  error: string | null
  problem: string
  uncertain: boolean
}

export interface CampaignSummary {
  campaign_key: string
  sent: number
  failed: number
  uncertain: number
  last_sent_at: number
  /** Who did not get it, or perhaps not: at most 100 of each campaign. */
  problems: CampaignProblem[]
}

const PROBLEMS_SHOWN = 100

export function listRecentCampaignSends(sql: SqlStorage, limit = 50): CampaignSummary[] {
  const campaigns = sql
    .exec<Omit<CampaignSummary, 'problems'>>(
      `SELECT campaign_key, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status = 'unknown') AS uncertain, MAX(sent_at) AS last_sent_at
       FROM sb_template_sends
       GROUP BY campaign_key
       ORDER BY last_sent_at DESC
       LIMIT ?`,
      limit,
    )
    .toArray()
  return campaigns.map(campaign => ({ ...campaign, problems: campaign.failed + campaign.uncertain > 0 ? problemsOf(sql, campaign.campaign_key) : [] }))
}

function problemsOf(sql: SqlStorage, campaignKey: string): CampaignProblem[] {
  return sql
    .exec<{ conversation_id: string; display_name: string | null; channel: string; channel_user_id: string; status: string; error: string | null }>(
      `SELECT s.conversation_id, c.display_name, c.channel, c.channel_user_id, s.status, m.send_error AS error
       FROM sb_template_sends s
       JOIN sb_conversations c ON c.id = s.conversation_id
       LEFT JOIN sb_messages m ON m.id = s.conversation_id || ':campaign:' || s.campaign_key
       WHERE s.campaign_key = ? AND s.status != 'sent'
       ORDER BY s.status, s.sent_at DESC
       LIMIT ?`,
      campaignKey, PROBLEMS_SHOWN,
    )
    .toArray()
    .map(({ status, ...row }) => {
      const channel = row.channel as ChannelId
      const uncertain = status === 'unknown'
      const known = uncertain
        ? 'Hasil pengirimannya tidak diketahui. Pesan ini mungkin sudah sampai.'
        : 'Pesan ini tidak terkirim. Alasannya sudah tidak tersimpan.'
      return { ...row, channel, uncertain, problem: row.error === null ? known : explainSendError(channel, row.error).problem }
    })
}

export function createTrackedLink(
  sql: SqlStorage,
  input: { conversationId: string; target: string; targetUrl: string },
  now = Date.now(),
): string {
  const code = crypto.randomUUID().replace(/-/g, '').slice(0, 10)
  sql.exec(
    `INSERT INTO sb_tracked_links (code, conversation_id, target, target_url, clicks, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
    code,
    input.conversationId,
    input.target,
    input.targetUrl,
    now,
  )
  return code
}

export function hitTrackedLink(sql: SqlStorage, code: string, now = Date.now()): string | null {
  const row = sql.exec<{ target_url: string }>('SELECT target_url FROM sb_tracked_links WHERE code = ?', code).toArray()[0]
  if (!row) return null
  sql.exec('UPDATE sb_tracked_links SET clicks = clicks + 1, last_click_at = ? WHERE code = ?', now, code)
  return row.target_url
}

/** Worker-side campaign sender: respects daily cap, anti-duplicate lock, and safe GOWA throttling. */
export async function sendCampaign(
  env: Cloudflare.Env,
  opts: {
    segmentId: SegmentId
    campaignKey: string
    messageText: string
    dailyCap?: number
    gowaDelayMs?: number
    now?: number
    fetchImpl?: typeof fetch
  },
): Promise<CampaignResult> {
  const now = opts.now ?? Date.now()
  const cap = opts.dailyCap ?? DEFAULT_DAILY_CAMPAIGN_CAP
  const gowaDelay = opts.gowaDelayMs ?? 1200
  const db = database(env)
  const [members, spentStart, chCfg] = await Promise.all([
    db.sapabotSegmentMembers(opts.segmentId, now),
    db.sapabotCountCampaignSends24h(now),
    db.sapabotChannelConfig(),
  ])

  let spent = spentStart
  const result: CampaignResult = {
    segmentId: opts.segmentId,
    campaignKey: opts.campaignKey,
    audience: members.length,
    sent: 0,
    skippedDuplicate: 0,
    skippedQuota: 0,
    failed: 0,
    uncertain: 0,
  }

  for (const m of members) {
    // WhatsApp Cloud API requires an active 24h window for free-form messages
    if (m.channel === 'whatsapp' && !m.in_window) {
      result.skippedQuota++
      continue
    }
    if (spent >= cap) {
      result.skippedQuota++
      continue
    }

    const claimed = await db.sapabotClaimCampaignSend(opts.campaignKey, m.id, 'freeform', now)
    if (!claimed) {
      result.skippedDuplicate++
      continue
    }

    const outcome = await trySend(m.channel, m.channel_user_id, opts.messageText, chCfg, opts.fetchImpl)
    await db.sapabotFinishCampaignSend(opts.campaignKey, m.id, opts.messageText, outcome)
    if (outcome.status === 'failed') {
      result.failed++
      console.error(`[sapabot/campaigns] refused for ${m.id}:`, outcome.error)
      continue
    }
    if (outcome.status === 'sent') result.sent++
    else result.uncertain++
    spent++
    if (m.channel === 'gowa' && gowaDelay > 0) await sleepMs(gowaDelay)
  }

  return result
}

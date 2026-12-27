// Broadcast campaigns, audience segments, anti-duplicate send lock, and privacy-friendly tracked links.
import { database } from '@/server/db'
import { sendChannelReply } from './channels/sender'
import { sleepMs } from './channels/shared'
import type { ChannelId } from './contract'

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
  failed: number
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

export function countCampaignSends24h(sql: SqlStorage, now = Date.now()): number {
  return (
    sql
      .exec<{ n: number }>('SELECT COUNT(*) AS n FROM sb_template_sends WHERE sent_at >= ?', now - 24 * 60 * 60 * 1000)
      .toArray()[0]?.n ?? 0
  )
}

export function claimCampaignSend(
  sql: SqlStorage,
  campaignKey: string,
  conversationId: string,
  kind: 'freeform' | 'template',
  now = Date.now(),
): boolean {
  const exists = sql
    .exec<{ id: number }>(
      'SELECT id FROM sb_template_sends WHERE campaign_key = ? AND conversation_id = ?',
      campaignKey,
      conversationId,
    )
    .toArray()[0]
  if (exists) return false
  sql.exec(
    'INSERT OR IGNORE INTO sb_template_sends (campaign_key, conversation_id, kind, sent_at) VALUES (?, ?, ?, ?)',
    campaignKey,
    conversationId,
    kind,
    now,
  )
  return true
}

export function listRecentCampaignSends(sql: SqlStorage, limit = 50): {
  campaign_key: string
  total_sent: number
  last_sent_at: number
}[] {
  return sql
    .exec<{ campaign_key: string; total_sent: number; last_sent_at: number }>(
      `SELECT campaign_key, COUNT(*) AS total_sent, MAX(sent_at) AS last_sent_at
       FROM sb_template_sends
       GROUP BY campaign_key
       ORDER BY last_sent_at DESC
       LIMIT ?`,
      limit,
    )
    .toArray()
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

    try {
      await sendChannelReply(
        { channel: m.channel, channelUserId: m.channel_user_id, chunks: [opts.messageText], interChunkDelayMs: 0 },
        chCfg,
        opts.fetchImpl,
      )
      await db.sapabotAppendMessage({ conversationId: m.id, role: 'assistant', content: opts.messageText })
      result.sent++
      spent++
      if (m.channel === 'gowa' && gowaDelay > 0) await sleepMs(gowaDelay)
    } catch (err) {
      result.failed++
      console.error(`[sapabot/campaigns] failed for ${m.id}:`, err)
    }
  }

  return result
}

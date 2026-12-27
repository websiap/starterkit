import { database } from '@/server/db'
import { sendCampaign, type SegmentId } from '@/features/sapabot/campaigns'
import { ownerOnly } from '@/features/sapabot/owner-only'

const VALID_SEGMENTS: SegmentId[] = ['in_window_24h', 'hot_opportunities', 'telegram_all', 'gowa_recent_7d']

export const POST = ownerOnly('mengirim kampanye', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    segmentId?: unknown
    campaignKey?: unknown
    messageText?: unknown
  } | null

  const segmentId = typeof body?.segmentId === 'string' ? (body.segmentId as SegmentId) : null
  const campaignKey = typeof body?.campaignKey === 'string' ? body.campaignKey.trim().slice(0, 80) : ''
  const messageText = typeof body?.messageText === 'string' ? body.messageText.trim().slice(0, 2000) : ''

  if (!segmentId || !VALID_SEGMENTS.includes(segmentId) || !campaignKey || !messageText) {
    return c.json({ error: 'Segmen, kode kampanye, dan isi pesan wajib diisi.' }, 400)
  }

  const dailyCap = await database(c.env).sapabotDailyCampaignCap()
  const result = await sendCampaign(c.env, { segmentId, campaignKey, messageText, dailyCap })
  return c.json(result)
})

import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { timingSafeEqualStr } from '@/features/sapabot/channels/shared'
import { sendErrorOf } from '@/features/sapabot/channels/send-error'
import { fetchInTime, notifyTicket } from '@/features/sapabot/channels/sender'
import { parseWhatsAppEvents, parseWhatsAppIdentityChanges, parseWhatsAppReports, verifyWhatsAppSignature } from '@/features/sapabot/channels/whatsapp'

export const GET: Handler<Env> = async (c) => {
  const mode = c.req.query('hub.mode')
  const token = c.req.query('hub.verify_token') ?? ''
  const challenge = c.req.query('hub.challenge') ?? ''
  const cfg = await database(c.env).sapabotChannelConfig()
  if (mode === 'subscribe' && cfg.waVerifyToken && timingSafeEqualStr(token, cfg.waVerifyToken)) {
    return c.text(challenge, 200)
  }
  return c.text('forbidden', 403)
}

export const POST: Handler<Env> = async (c) => {
  const raw = await c.req.text()
  const sig = c.req.header('x-hub-signature-256')
  const db = database(c.env)
  const cfg = await db.sapabotChannelConfig()
  const valid = await verifyWhatsAppSignature(raw, sig, cfg.waAppSecret)
  if (!valid) return c.text('bad signature', 403)

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return c.text('bad json', 400)
  }

  // Reports go to the database only: no agent wakes up for one.
  const reports = parseWhatsAppReports(body).map(report => ({ ...report, error: report.error && sendErrorOf(report.error, cfg) }))
  if (reports.length > 0) {
    const alerts = await db.sapabotWaReports(reports)
    for (const alert of alerts) await notifyTicket(c.env, cfg, alert, alert.conversationId, fetchInTime())
  }

  for (const change of parseWhatsAppIdentityChanges(body)) await db.sapabotChangeWaIdentity(change)

  const origin = new URL(c.req.url).origin
  const events = await parseWhatsAppEvents(body, cfg, origin)
  for (const msg of events) {
    // The same customer comes with a phone number one time and without it the next, and keeps one conversation and agent.
    const channelUserId = (msg.waUserId && (await db.sapabotWaChannelUserId(msg.waUserId))) || msg.channelUserId
    const agent = c.env.AGENT.get(c.env.AGENT.idFromName(`${msg.channel}:${channelUserId}`))
    await agent.ingest({ ...msg, channelUserId })
  }
  return c.text('EVENT_RECEIVED', 200)
}

// Channel reply dispatcher and multi-channel owner notifications (Telegram + starter SMTP mail).
import { database } from '@/server/db'
import type { ChannelConfig, ChannelId, FixedReply, TicketAlert } from '../contract'
import { gowaAdapter } from './gowa'
import { explainSendError, sendErrorOf } from './send-error'
import { ChannelRefusal, type ChannelAdapter, type SendReplyInput } from './shared'
import { telegramAdapter, notifyOwnerTelegram } from './telegram'
import { whatsappAdapter } from './whatsapp'

const ADAPTERS: Record<ChannelId, ChannelAdapter> = {
  telegram: telegramAdapter,
  whatsapp: whatsappAdapter,
  gowa: gowaAdapter,
}

export function pickAdapter(channel: ChannelId): ChannelAdapter {
  return ADAPTERS[channel]
}

export async function sendChannelReply(
  input: SendReplyInput,
  cfg: ChannelConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await pickAdapter(input.channel).sendReply(input, cfg, fetchImpl)
}

/** Sends one text in one message. Returns the id that WhatsApp Cloud API gave it. */
export async function sendText(channel: ChannelId, channelUserId: string, text: string, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  let waId: string | undefined
  await sendChannelReply({ channel, channelUserId, chunks: [text], onSent: async id => { waId = id } }, cfg, fetchImpl)
  return waId
}

/** What became of a message: `unknown` may have arrived. `error` is the text to keep for the Inbox. */
export interface SendOutcome {
  status: 'sent' | 'failed' | 'unknown'
  error: string | null
  /** Meta's id of it, to match a later report (delivery.ts). */
  waId?: string
}

/** Sends one text that no customer waits for (a campaign, a follow-up), and says what became of it instead of throwing. */
export async function trySend(channel: ChannelId, channelUserId: string, text: string, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch): Promise<SendOutcome> {
  try {
    return { status: 'sent', error: null, waId: await sendText(channel, channelUserId, text, cfg, fetchInTime(fetchImpl)) }
  } catch (err) {
    const error = sendErrorOf(err, cfg)
    return { status: explainSendError(channel, error).uncertain ? 'unknown' : 'failed', error }
  }
}

/** A channel that hangs must not hold up what comes next. */
const CHANNEL_TIMEOUT_MS = 15_000
export const fetchInTime = (fetchImpl: typeof fetch = fetch): typeof fetch =>
  (request, init) => fetchImpl(request, { ...init, signal: AbortSignal.timeout(CHANNEL_TIMEOUT_MS) })

/**
 * Sends a fixed reply in one message, with buttons where the channel has them. A channel that refuses the buttons gets the
 * same as numbered text, once. After a timeout nothing is sent again: the first may have arrived. Returns WhatsApp's id of it.
 */
export async function sendFixedReply(
  channel: ChannelId, channelUserId: string, { text, body, rows }: FixedReply, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  const adapter = pickAdapter(channel)
  if (rows.length > 0 && adapter.sendMenu) {
    try {
      return (await adapter.sendMenu(channelUserId, { body, rows }, cfg, fetchImpl)) || undefined
    } catch (err) {
      if (!(err instanceof ChannelRefusal && err.status >= 400 && err.status < 500)) throw err
      console.warn('[sapabot] buttons refused, sending numbered text:', sendErrorOf(err, cfg))
    }
  }
  return sendText(channel, channelUserId, text, cfg, fetchImpl)
}

export interface OwnerAlert {
  subject: string
  body: string
}

/**
 * Best-effort owner notification across configured channels (Telegram DM and/or starter SMTP mail).
 * Never throws into the agent tool loop.
 */
export async function notifyOwner(
  env: Cloudflare.Env,
  cfg: ChannelConfig,
  alert: OwnerAlert,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: string[] }> {
  const sent: string[] = []

  if (cfg.telegramBotToken && cfg.ownerTelegramChatId) {
    try {
      await notifyOwnerTelegram(cfg, `${alert.subject}\n\n${alert.body}`, fetchImpl)
      sent.push('Telegram')
    } catch (err) {
      console.error('[sapabot/notifyOwner] telegram failed:', err)
    }
  }

  if (cfg.ownerEmail) {
    try {
      if (await database(env).sapabotQueueOwnerMail(cfg.ownerEmail, alert)) sent.push('Email')
    } catch (err) {
      console.error('[sapabot/notifyOwner] email failed:', err)
    }
  }

  return { sent }
}

/** Tells the owner that a conversation waits for the team. */
export function notifyTicket(
  env: Cloudflare.Env,
  cfg: ChannelConfig,
  { ticketId, category, reason, summary }: TicketAlert,
  conversationId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: string[] }> {
  return notifyOwner(
    env,
    cfg,
    {
      subject: `[SapaBot] Tiket Eskalasi (${category}): ${reason}`,
      body: `Ringkasan: ${summary}\nID Tiket: ${ticketId}\nID Percakapan: ${conversationId}`,
    },
    fetchImpl,
  )
}

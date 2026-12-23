// Channel reply dispatcher and multi-channel owner notifications (Telegram + starter SMTP mail).
import { database } from '@/server/db'
import type { ChannelConfig, ChannelId, TicketAlert } from '../contract'
import { gowaAdapter } from './gowa'
import type { ChannelAdapter, SendReplyInput } from './shared'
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

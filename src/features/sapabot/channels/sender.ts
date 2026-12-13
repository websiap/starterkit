// Channel reply dispatcher and multi-channel owner notifications (Telegram + starter SMTP mail).
import { database } from '@/server/db'
import type { ChannelConfig, ChannelId } from '../contract'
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
      // Queue via starter's built-in `mail` plugin if available
      const db = database(env) as unknown as {
        queueMail?: (input: { to: string; subject: string; text: string }) => Promise<unknown>
      }
      if (typeof db.queueMail === 'function') {
        await db.queueMail({ to: cfg.ownerEmail, subject: alert.subject, text: alert.body })
        sent.push('Email')
      }
    } catch (err) {
      console.error('[sapabot/notifyOwner] email failed:', err)
    }
  }

  return { sent }
}

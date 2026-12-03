import { PROJECT } from '@/app.config'
import { database } from '@/server/db'
import type { AlertKind, AlertStatus, AlertTarget } from './contract'

// The Bot API call and the alert messages, made outside the Db Durable Object (in the servers relay or a route).
// Plain text messages (no parse_mode): server names need no escaping. Approach from usecase/mailbox (mailbox-telegram).

const TIMEOUT_MS = 10_000

/** A refusal from Telegram. Its message never holds the token. */
export class TelegramError extends Error {}

export async function sendTelegram(target: AlertTarget, text: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(`https://api.telegram.org/bot${target.token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: target.chatId, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    // A failed fetch's error may quote the URL, which holds the token: say only what happened.
    throw new TelegramError('Telegram tidak bisa dihubungi.')
  }
  const reply = await response.json().catch(() => null) as { ok?: boolean; description?: string; parameters?: { migrate_to_chat_id?: number } } | null
  if (!response.ok || !reply?.ok) {
    const reason = reply?.description || `HTTP ${response.status}`
    const moved = reply?.parameters?.migrate_to_chat_id
    throw new TelegramError(moved ? `${reason}. Grup ini pindah: ganti chat id menjadi ${moved}.` : reason)
  }
}

/** "5 menit", "2 jam 3 menit", "1 hari 4 jam". */
export function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} menit`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} jam ${minutes % 60} menit` : `${hours} jam`
  return hours % 24 ? `${Math.floor(hours / 24)} hari ${hours % 24} jam` : `${Math.floor(hours / 24)} hari`
}

/** The message for an event; `away`: how long the agent has been (or was) away. */
export function alertText(kind: AlertKind, serverName: string, away: number): string {
  if (kind === 'down') return `🔴 ${serverName} mati\nAgent tidak terhubung sejak ${duration(away)} lalu.`
  if (kind === 'up') return `🟢 ${serverName} pulih\nAgent terhubung lagi setelah ${duration(away)} terputus.`
  return '✅ Peringatan server dari aplikasi ini sampai ke chat ini.'
}

/** Sends (when alerts are on and set up) and logs one alert. `error`: Telegram's refusal, when it failed. */
async function deliver(env: Cloudflare.Env, kind: AlertKind, serverId: number | null, away: number, force: boolean): Promise<{ status: AlertStatus; error: string | null }> {
  const db = database(env)
  const { target, serverName } = await db.alertsPrepare(serverId, force)
  let error: string | null = null
  if (target) {
    try {
      await sendTelegram(target, alertText(kind, serverName ?? `Server #${serverId}`, away))
    } catch (cause) {
      error = cause instanceof TelegramError ? cause.message : 'Gagal mengirim.'
    }
  }
  const status: AlertStatus = !target ? 'off' : error ? 'failed' : 'sent'
  await db.alertsRecord({ kind, serverId, serverName, status, error })
  return { status, error }
}

/**
 * Called by the servers relay when a server went down or came back. Never throws: the relay's own work (status,
 * sessions) must not fail because of Telegram. Logs without the token.
 */
export async function notifyServer(env: Cloudflare.Env, kind: 'down' | 'up', serverId: number, away: number): Promise<void> {
  if (PROJECT.disabled?.includes('alerts')) return
  try {
    await deliver(env, kind, serverId, away, false)
  } catch (error) {
    console.warn('alerts: not recorded', kind, serverId, error instanceof Error ? error.message : 'unexpected error')
  }
}

/** An admin's test message, sent even while alerts are off (`off` here: Telegram is not set up). */
export const sendTest = (env: Cloudflare.Env) => deliver(env, 'test', null, 0, true)

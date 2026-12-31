// The Telegram Bot API call and alert messages, made outside the Db Durable Object
// (in AgentHub waitUntil or an admin route). Plain text messages (no parse_mode).
// Adapted from usecase/server-manager's alerts plugin.
import { PROJECT } from '@/app.config'
import { database } from '@/server/db'
import type { AlertDetail, AlertKind, AlertStatus, AlertTarget } from './contract'

const TIMEOUT_MS = 10_000

/** A refusal or network error from Telegram. Its message never holds the token. */
export class TelegramError extends Error {}

function redactToken(text: string, token: string): string {
  return token ? text.replaceAll(token, '[token]') : text
}

export async function sendTelegram(target: AlertTarget, text: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(`https://api.telegram.org/bot${target.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: target.chatId, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    // A failed fetch's error may quote the URL, which holds the token: say only what happened.
    throw new TelegramError('Telegram tidak bisa dihubungi.')
  }
  const reply = await response.json().catch(() => null) as {
    ok?: boolean
    description?: string
    parameters?: { migrate_to_chat_id?: number }
  } | null
  if (!response.ok || !reply?.ok) {
    const rawReason = reply?.description || `HTTP ${response.status}`
    const reason = redactToken(rawReason, target.token)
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

const pct = (value: number | undefined) => (value !== undefined && Number.isFinite(value) ? `${value.toFixed(1).replace('.', ',')}%` : '-')

export function alertText(kind: AlertKind, serverName: string, detail: AlertDetail = {}): string {
  switch (kind) {
    case 'down':
      return `🔴 ${serverName} mati\nAgent tidak mengirim laporan sejak ${duration(detail.awayMs ?? 0)} lalu.`
    case 'up':
      return `🟢 ${serverName} pulih\nAgent mengirim laporan lagi setelah ${duration(detail.awayMs ?? 0)} terputus.`
    case 'cpu_high':
      return `🟠 CPU tinggi di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'cpu_ok':
      return `🟢 CPU normal di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'mem_high':
      return `🟠 Memori tinggi di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'mem_ok':
      return `🟢 Memori normal di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'disk_high':
      return `🟠 Disk penuh di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'disk_ok':
      return `🟢 Disk normal di ${serverName}\nRata-rata 10 menit: ${pct(detail.value)} (batas ${detail.threshold ?? 0}%).`
    case 'test':
      return '✅ Peringatan dari Pantaw sampai ke chat ini.'
  }
}

/** Sends (when alerts are on and set up) and logs one alert. Never retries failed sends. */
async function deliver(
  env: Cloudflare.Env,
  kind: AlertKind,
  serverId: number | null,
  fallbackName: string | null,
  detail: AlertDetail,
  force: boolean,
): Promise<{ status: AlertStatus; error: string | null }> {
  const db = database(env)
  const { target, serverName } = await db.alertsPrepare(serverId, force)
  const resolvedName = serverName ?? fallbackName
  let error: string | null = null
  if (target) {
    try {
      await sendTelegram(target, alertText(kind, resolvedName ?? `Server #${serverId}`, detail))
    } catch (cause) {
      error = cause instanceof TelegramError ? cause.message : 'Gagal mengirim.'
    }
  }
  const status: AlertStatus = !target ? 'off' : error ? 'failed' : 'sent'
  await db.alertsRecord({ kind, serverId, serverName: resolvedName, status, error })
  return { status, error }
}

export type AlertEvent = {
  kind: Exclude<AlertKind, 'test'>
  serverId: number
  serverName: string
  detail?: AlertDetail
}

/**
 * Called by AgentHub outside the Db write lock (via waitUntil). Never throws, so a failing or
 * slow Telegram never delays polling or breaks collection.
 */
export async function notifyEvents(env: Cloudflare.Env, events: AlertEvent[]): Promise<void> {
  if (events.length === 0 || PROJECT.disabled?.includes('alerts')) return
  for (const event of events) {
    try {
      await deliver(env, event.kind, event.serverId, event.serverName, event.detail ?? {}, false)
    } catch (error) {
      console.warn('alerts: not recorded', event.kind, event.serverId, error instanceof Error ? error.message : 'unexpected error')
    }
  }
}

/** An admin's test message, sent even while alerts are off (`off` here: Telegram is not set up). */
export const sendTest = (env: Cloudflare.Env) => deliver(env, 'test', null, null, {}, true)

// Watchdog: alerts the business owner when >= 3 assistant failures happen within 30 minutes (6h throttle).
import { database } from '@/server/db'
import { notifyOwner } from '../channels/sender'

export const WATCHDOG_THRESHOLD = 3
export const WATCHDOG_WINDOW_MS = 30 * 60 * 1000
export const WATCHDOG_THROTTLE_MS = 6 * 60 * 60 * 1000

export async function checkBotHealth(
  env: Cloudflare.Env,
  opts: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ failures: number; alerted: boolean }> {
  const now = opts.now ?? Date.now()
  const db = database(env)
  const failures = await db.sapabotCountBotFailures(WATCHDOG_WINDOW_MS, now)
  if (failures < WATCHDOG_THRESHOLD) return { failures, alerted: false }

  const claimed = await db.sapabotClaimWebhookId('watchdog:alert', WATCHDOG_THROTTLE_MS)
  if (!claimed) return { failures, alerted: false }

  const chCfg = await db.sapabotChannelConfig()
  await notifyOwner(
    env,
    chCfg,
    {
      subject: `[SapaBot] Peringatan Kesehatan Bot (${failures} kegagalan)`,
      body: `Terdeteksi ${failures} balasan bot gagal dalam 30 menit terakhir. Periksa saldo dan kunci penyedia AI Anda dengan "Uji koneksi" di Agen Saya, atau jeda bot di halaman itu.`,
    },
    opts.fetchImpl,
  )
  return { failures, alerted: true }
}

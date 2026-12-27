import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { notifyOwnerTelegram } from '@/features/sapabot/channels/telegram'

export const POST: Handler<Env> = async (c) => {
  const cfg = await database(c.env).sapabotChannelConfig()
  if (!cfg.telegramBotToken || !cfg.ownerTelegramChatId) {
    return c.json({ ok: false, error: 'Telegram Bot Token dan Chat ID Pemilik harus diisi di Koneksi Kanal.' })
  }
  try {
    await notifyOwnerTelegram(cfg, '✅ Tes notifikasi SapaBot berhasil! Alert handoff dan koneksi GOWA akan dikirim ke sini.')
    return c.json({ ok: true })
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : 'Gagal mengirim pesan tes Telegram.' })
  }
}

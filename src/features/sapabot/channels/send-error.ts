// Why a message did not reach a customer: what is kept (`send_error`: the channel's own words, without secrets), and what
// staff read about it. Reads the kept text, so messages that failed before 0.1.4 are explained too. Pure.
import type { ChannelConfig, ChannelId } from '../contract'

const TIMED_OUT = 'Kanal tidak menjawab dalam 15 detik.'
export const NOT_SET_UP: Record<ChannelId, string> = {
  telegram: 'Telegram Bot Token belum diatur.',
  whatsapp: 'Kredensial WhatsApp Cloud API belum lengkap.',
  gowa: 'GOWA Base URL belum diatur.',
}

export interface SendProblem {
  /** What happened and what to do, for staff. */
  problem: string
  /** The message may have arrived all the same: it must not be sent again by itself. */
  uncertain: boolean
}

/** Takes out what looks like a token or a password. Up to 0.1.3 the channel's words were kept as they came. */
export const withoutSecrets = (text: string) => text
  .replace(/bot\d+(?::|%3A)[\w-]+/gi, 'bot<TOKEN>')
  .replace(/\bEAA\w{10,}/g, '<TOKEN>')
  .replace(/\b(Bearer|Basic)\s+(?!auth|realm|token)[\w+/=.~-]{6,}/gi, '$1 <TOKEN>')
  .replace(/\b(access_token=)[^\s"&]+/gi, '$1<TOKEN>')
  .replace(/(https?:\/\/)[^\s/@"]+@/gi, '$1')

/** The text to keep for a failed send: short, and without the secrets of this installation. */
export function sendErrorOf(err: unknown, cfg: ChannelConfig): string {
  if (err instanceof Error && err.name === 'TimeoutError') return TIMED_OUT
  const secrets = [
    cfg.telegramBotToken, cfg.telegramWebhookSecret, cfg.waAccessToken, cfg.waAppSecret, cfg.waVerifyToken, cfg.gowaPassword, cfg.gowaWebhookSecret,
  ]
  const text = secrets
    // One of three characters would take pieces out of ordinary words.
    .filter(secret => secret?.length > 3)
    .reduce((text, secret) => text.replaceAll(secret, '<TOKEN>'), String(err instanceof Error ? err.message : err))
  return withoutSecrets(text).slice(0, 600)
}

/** Cloudflare and proxies answer with these when they did not get through to the server at all. */
const NEVER_REACHED = [503, 521, 522, 523, 525, 526, 530]

const NAMES: Record<ChannelId, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', gowa: 'GOWA' }
const MAYBE_ARRIVED = 'Pesan ini mungkin sudah sampai: pastikan dulu ke pelanggan sebelum mengirimnya lagi.'

/**
 * Explains the kept text of a failed send. Codes: https://core.telegram.org/api/errors,
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes (read on 2026-12-30), and
 * the source of go-whatsapp-web-multidevice.
 */
export function explainSendError(channel: ChannelId, error: string): SendProblem {
  const name = NAMES[channel]
  const certain = (problem: string): SendProblem => ({ problem, uncertain: false })
  const status = Number(/ HTTP (\d{3}):/.exec(error)?.[1] ?? 0)

  if (error === NOT_SET_UP[channel]) return certain(`${name} belum diatur lengkap. Pemilik perlu melengkapinya di Koneksi Kanal.`)
  if (!status || status === 408 || status === 504 || status === 524) {
    return /timed? ?out|tidak menjawab/i.test(error) || status
      ? { problem: `${name} tidak menjawab tepat waktu. ${MAYBE_ARRIVED}`, uncertain: true }
      : { problem: `Sambungan ke ${name} terputus. ${MAYBE_ARRIVED}`, uncertain: true }
  }

  // Meta's own code; the message may be cut off before it.
  const code = channel === 'whatsapp' ? Number(/"code"\s*:\s*(\d+)/.exec(error)?.[1] ?? /\(#(\d+)\)/.exec(error)?.[1] ?? -1) : -1
  const says = (words: RegExp) => words.test(error)

  if (channel === 'telegram') {
    if (says(/blocked by the user/i)) return certain('Pelanggan ini memblokir bot Anda, jadi pesan tidak bisa masuk. Hubungi lewat cara lain, atau tunggu sampai pelanggan menulis lagi ke bot.')
    if (says(/user is deactivated/i)) return certain('Akun Telegram pelanggan ini sudah dihapus. Hubungi lewat cara lain.')
    if (says(/chat not found|can't initiate/i)) return certain('Bot belum bisa menulis ke pelanggan ini. Pelanggan perlu mengirim pesan ke bot Anda lebih dulu.')
    if (status === 401 || status === 404) return certain('Telegram menolak token bot: salah atau sudah diganti. Pemilik perlu memasang token yang baru di Koneksi Kanal.')
  }
  if (channel === 'whatsapp') {
    if (code === 131047) return certain('Sudah lebih dari 24 jam sejak pesan terakhir pelanggan, dan WhatsApp tidak lagi mengizinkan balasan. Tunggu sampai pelanggan menulis lagi, atau hubungi lewat cara lain.')
    if (code === 131030) return certain('Nomor WhatsApp bisnis ini masih nomor uji coba, yang hanya bisa mengirim ke nomor terdaftar. Pemilik perlu mendaftarkan nomor pelanggan di Meta, atau memakai nomor bisnis yang asli.')
    if ([3, 10, 131005].includes(code) || (code >= 200 && code <= 299)) return certain('Token WhatsApp tidak punya izin mengirim pesan. Pemilik perlu membuat token dengan izin itu di Meta, lalu memasangnya di Koneksi Kanal.')
    if (status === 401 || code === 0 || code === 190) return certain('WhatsApp menolak token: salah atau sudah kedaluwarsa. Pemilik perlu membuat token baru di Meta, lalu memasangnya di Koneksi Kanal.')
  }
  if (channel === 'gowa') {
    if (says(/not logged ?in|not connect|contain a device|not initialized|DEVICE_NOT_FOUND/i)) return certain('Nomor WhatsApp di GOWA terputus. Pemilik perlu membuka GOWA dan menautkan nomornya lagi.')
    if (status === 401 || status === 403) return certain('GOWA menolak nama pengguna atau kata sandinya. Pemilik perlu memeriksanya di Koneksi Kanal.')
  }
  if (code === 131026 || (channel === 'gowa' && says(/not (?:registered )?on whatsapp|not registered/i))) {
    return certain('Nomor ini tidak bisa menerima pesan WhatsApp, mungkin karena tidak terdaftar di WhatsApp. Periksa nomornya, atau hubungi lewat cara lain.')
  }
  if (status === 429 || [4, 80007, 130429, 131048, 131056].includes(code)) {
    return certain(`Terlalu banyak pesan: ${name} menahan kiriman Anda untuk sementara. Tunggu beberapa menit, lalu coba lagi.`)
  }
  if (channel === 'gowa' && (status === 404 || status === 405)) return certain('Tidak ada GOWA di alamat yang tersimpan. Pemilik perlu memeriksa alamat server di Koneksi Kanal.')
  // Meta's 131000 and 131016 say that it was not sent.
  if (NEVER_REACHED.includes(status) || code === 131000 || code === 131016) {
    return certain(`Server ${name} sedang tidak bisa dihubungi. Coba lagi beberapa menit lagi.${channel === 'gowa' ? ' Kalau tetap gagal, Pemilik perlu memeriksa apakah server GOWA menyala.' : ''}`)
  }
  if (status >= 500) return { problem: `Server ${name} sedang bermasalah. ${MAYBE_ARRIVED}`, uncertain: true }
  return certain(`${name} menolak pesan ini. Coba kirim lagi. Kalau tetap gagal, tunjukkan teks aslinya kepada Pemilik.`)
}

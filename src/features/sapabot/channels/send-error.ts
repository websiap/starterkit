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

// A failure that WhatsApp Cloud API reports after it took the message. Of an answer in several parts it names those that
// did not arrive: `WhatsApp Cloud API report (part 2,3 of 3): {"code":131026,...}`.
const REPORT = 'WhatsApp Cloud API report'
const REPORT_START = new RegExp(`^${REPORT}(?: \\(part ([\\d,]+) of (\\d+)\\))?: `)

export const reportText = (reason: unknown) => `${REPORT}: ${JSON.stringify(reason)}`
export const isReport = (error: string) => REPORT_START.test(error)

/** The parts that failed, of how many. Null when there is only one part, or none arrived. */
function failedParts(error: string): { failed: number[]; of: number } | null {
  const [, parts, of] = REPORT_START.exec(error) ?? []
  return parts ? { failed: parts.split(',').map(Number), of: Number(of) } : null
}

const withParts = (error: string, failed: number[], of: number) => error.replace(REPORT_START, `${REPORT} (part ${failed.join(',')} of ${of}): `)

/** `kept` is the report about another part of the same answer. Its reason stays: mostly all have the same. */
export function addFailedPart(kept: string | null, error: string, part: number, of: number): string {
  if (of === 1) return error
  const failed = new Set([...(kept === null ? [] : failedParts(kept)?.failed ?? []), part])
  return withParts(kept ?? error, [...failed].sort((a, b) => a - b), of)
}

/** Null when every part arrived after all. */
export function dropFailedPart(kept: string, part: number): string | null {
  const parts = failedParts(kept)
  const failed = parts?.failed.filter(other => other !== part) ?? []
  return parts && failed.length > 0 ? withParts(kept, failed, parts.of) : null
}

const listed = (numbers: number[]) => numbers.join(', ').replace(/, (\d+)$/, ' dan $1')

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
  const reported = isReport(error)
  const parts = failedParts(error)
  const which = parts && parts.failed.length < parts.of ? `Bagian ${listed(parts.failed)} dari ${parts.of} tidak sampai. ` : ''
  const certain = (problem: string): SendProblem => ({ problem: which + problem, uncertain: false })
  const status = reported ? 0 : Number(/ HTTP (\d{3}):/.exec(error)?.[1] ?? 0)

  if (error === NOT_SET_UP[channel]) return certain(`${name} belum diatur lengkap. Pemilik perlu melengkapinya di Koneksi Kanal.`)
  // A report says for certain that the message did not arrive.
  if (!reported && (!status || status === 408 || status === 504 || status === 524)) {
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
    if (code === 131042) return certain('Meta tidak mengirim pesan ini karena ada masalah pembayaran. Pemilik perlu memeriksa metode pembayaran akun WhatsApp Business di Meta.')
    if (code === 368 || code === 131031 || code === 130497) return certain('Meta membatasi akun WhatsApp Business ini, jadi pesan tidak dikirim. Pemilik perlu memeriksa status akun di Meta.')
    if (code === 130403) return certain('Pelanggan ini diblokir dari akun WhatsApp Business Anda. Buka blokirnya di Meta sebelum mengirim lagi.')
    if (code === 131049 || code === 130472) return certain('WhatsApp menahan pesan ini supaya pelanggan tidak menerima terlalu banyak pesan promosi. Tunggu paling cepat 24 jam sebelum mencoba lagi.')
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

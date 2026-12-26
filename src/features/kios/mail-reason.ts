// Why the shop's mail does not go out, in words for the seller (SPEC 27). Browser-safe.

/** Failed mails are counted up to here; more shows as "lebih dari". */
export const MAIL_ROWS = 100

export type MailReason = 'settings' | 'login' | 'connect' | 'sender' | 'recipient' | 'other'
/** `since`: when the first of these mails was made. `count` is at most `MAIL_ROWS + 1`. */
export type MailTrouble = { since: number; count: number; reason: MailReason }
export type UnsentMail = { count: number; orders: string[] }
export type OrderMail = { state: 'waiting' | 'retrying' | 'failed' | 'sent'; at: number; reason: MailReason | null }

export const MAIL_REASONS: Record<MailReason, string> = {
  settings: 'Pengaturan email belum lengkap, sedang dimatikan, atau kata sandinya perlu diisi lagi.',
  login: 'Server email menolak nama pengguna atau kata sandi.',
  connect: 'Server email tidak bisa dihubungi. Periksa host, port, dan keamanan koneksi.',
  sender: 'Server email menolak alamat pengirim.',
  recipient: 'Server email menolak alamat email tujuan. Mungkin alamatnya salah ketik.',
  other: 'Server email menolak mengirim email.',
}

/** Sorts the outbox's error: `<SMTP step>: <code> <answer>`, or one of the starter's own sentences. */
export function mailReason(error: string | null): MailReason {
  if (!error) return 'connect'
  if (/^AUTH (PLAIN|LOGIN)|: 53\d /.test(error)) return 'login'
  if (/^MAIL FROM/.test(error)) return 'sender'
  // A 4xx is a server asking to wait, and a refused relay is about the account, not the address.
  if (/^RCPT TO.*: 5/.test(error) && !/relay/i.test(error)) return 'recipient'
  if (/^(Pengiriman email belum|Host SMTP dan|Kata sandi SMTP)/.test(error)) return 'settings'
  if (/^(Tidak bisa terhubung|Koneksi SMTP gagal|Server SMTP|Sapaan server|Jawaban server|EHLO|STARTTLS)/.test(error)) return 'connect'
  return 'other'
}

export const mailCount = (count: number) => (count > MAIL_ROWS ? `lebih dari ${MAIL_ROWS}` : String(count))

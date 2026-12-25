// Codes of an authenticator secret stored in a login (RFC 6238), as Bitwarden reads it: plain base32, an
// `otpauth://totp/...` link (algorithm, digits, period), or `steam://` with Steam's own alphabet.

export type Totp = { secret: Uint8Array<ArrayBuffer>; hash: 'SHA-1' | 'SHA-256' | 'SHA-512'; digits: number; period: number; steam: boolean }

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEAM = '23456789BCDFGHJKMNPQRTVWXY'

/** Base32 without its spaces, dashes, and padding; null when another character is in it or nothing is left. */
function base32(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '')
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of clean) {
    const value = BASE32.indexOf(char)
    if (value < 0) return null
    buffer = ((buffer << 5) | value) & 0xfff
    bits += 5
    if (bits >= 8) { bits -= 8; out.push((buffer >> bits) & 0xff) }
  }
  return out.length ? new Uint8Array(out) : null
}

/** The secret's settings, or null when it cannot be read. */
export function parseTotp(value: string): Totp | null {
  const text = value.trim()
  const plain = { hash: 'SHA-1', digits: 6, period: 30, steam: false } as const
  if (/^steam:\/\//i.test(text)) {
    const secret = base32(text.slice('steam://'.length))
    return secret && { ...plain, secret, digits: 5, steam: true }
  }
  if (!/^otpauth:\/\//i.test(text)) {
    const secret = base32(text)
    return secret && { ...plain, secret }
  }
  // HOTP counts uses instead of time: not supported, as in Bitwarden.
  if (!/^otpauth:\/\/totp[/?]/i.test(text)) return null
  const query = new URLSearchParams(text.slice(text.indexOf('?') + 1))
  const param = (name: string) => [...query].find(([key]) => key.toLowerCase() === name)?.[1]
  const secret = base32(param('secret') ?? '')
  const hash = ({ SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' } as const)[(param('algorithm') ?? 'SHA1').toUpperCase().replace('-', '')]
  const digits = Number(param('digits') ?? 6)
  const period = Number(param('period') ?? 30)
  if (!secret || !hash || !Number.isInteger(digits) || digits < 1 || digits > 10 || !Number.isInteger(period) || period < 1) return null
  return { secret, hash, digits, period, steam: false }
}

/** The code at `now` (ms), and how many seconds it is still valid. */
export async function totpCode(totp: Totp, now: number): Promise<{ code: string; left: number }> {
  const seconds = Math.floor(now / 1000)
  const counter = new DataView(new ArrayBuffer(8))
  counter.setBigUint64(0, BigInt(Math.floor(seconds / totp.period)))
  const key = await crypto.subtle.importKey('raw', totp.secret, { name: 'HMAC', hash: totp.hash }, false, ['sign'])
  const digest = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer))
  let number = digest.getUint32(digest.getUint8(digest.byteLength - 1) & 15) & 0x7fffffff
  const left = totp.period - seconds % totp.period
  if (!totp.steam) return { code: String(number % 10 ** totp.digits).padStart(totp.digits, '0'), left }
  let code = ''
  for (let i = 0; i < totp.digits; i++) { code += STEAM[number % STEAM.length]; number = Math.floor(number / STEAM.length) }
  return { code, left }
}

// The attendance QR token (SPEC 8.1): derived with HMAC-SHA256 from the branch's secret and the current time window,
// never stored. Server only: the secret never reaches the browser.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const encoder = new TextEncoder()

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], pair => parseInt(pair, 16))

async function mac(secretHex: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', hexBytes(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
}

function base32(bytes: Uint8Array): string {
  let bits = 0; let value = 0; let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5 }
  }
  return bits > 0 ? out + ALPHABET[(value << (5 - bits)) & 31] : out
}

/** The window number of an instant (ms): it changes every `seconds`. */
export const windowOf = (ms: number, seconds: number) => Math.floor(ms / 1000 / seconds)

/** The instant (ISO) at which the window of `ms` ends. */
export const windowEnds = (ms: number, seconds: number) => new Date((windowOf(ms, seconds) + 1) * seconds * 1000).toISOString()

/** The 10-letter token of the QR and the 6-digit code typed by hand, for one branch and window. */
export async function tokensFor(secretHex: string, branchId: number, window: number): Promise<{ token: string; code: string }> {
  const bytes = await mac(secretHex, `${branchId}:${window}`)
  const number = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0
  return { token: base32(bytes).slice(0, 10), code: String(number % 1_000_000).padStart(6, '0') }
}

/** Equal strings take as long as different ones of the same length, so a guess learns nothing from the timing. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

/** Whether `given` (a token or a 6-digit code) is valid for the current window or the one before it. */
export async function accepts(secretHex: string, branchId: number, seconds: number, now: number, given: { token?: unknown; code?: unknown }): Promise<boolean> {
  const current = windowOf(now, seconds)
  let ok = false
  for (const window of [current, current - 1]) {
    const expected = await tokensFor(secretHex, branchId, window)
    if (typeof given.token === 'string' && safeEqual(given.token.toUpperCase(), expected.token)) ok = true
    if (typeof given.code === 'string' && safeEqual(given.code.replace(/\s/g, ''), expected.code)) ok = true
  }
  return ok
}

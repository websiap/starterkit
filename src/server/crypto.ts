// WebCrypto helpers for the external API and for secrets stored in the database. Server only.

const encoder = new TextEncoder()

export const toHex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')

export const randomHex = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)))

/** Lowercase letters and digits, for public ids such as `m-7d2q8x1a`. */
export function randomId(length: number) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  return [...crypto.getRandomValues(new Uint8Array(length))].map(b => alphabet[b % alphabet.length]).join('')
}

export const sha256Hex = async (text: string) => toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))

export async function hmacSha256Hex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

/** Constant-time comparison for signatures and keys. */
export function safeEqual(a: string, b: string) {
  const x = encoder.encode(a)
  const y = encoder.encode(b)
  if (x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!
  return diff === 0
}

// Secrets that must be read back (API secrets, callback secrets, GoBiz tokens) are sealed with
// AES-256-GCM under a key derived from DATA_KEY. Losing DATA_KEY makes them unreadable.

const keys = new Map<string, Promise<CryptoKey>>()
function dataKey(secret: string) {
  let key = keys.get(secret)
  if (!key) {
    key = crypto.subtle.digest('SHA-256', encoder.encode(`gobiz-bridge:data:${secret}`))
      .then(raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']))
    keys.set(secret, key)
  }
  return key
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

export async function seal(secret: string, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await dataKey(secret), encoder.encode(plain)))
  const out = new Uint8Array(iv.length + cipher.length)
  out.set(iv)
  out.set(cipher, iv.length)
  return 'v1.' + toBase64(out)
}

export async function unseal(secret: string, sealed: string) {
  if (!sealed.startsWith('v1.')) throw new Error('Unknown sealed value format.')
  const bytes = fromBase64(sealed.slice(3))
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await dataKey(secret), bytes.slice(12))
  return new TextDecoder().decode(plain)
}

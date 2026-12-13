// Passphrase-encrypted portable token format (`cfm1:<salt>.<iv>.<ciphertext>`), shared by the Durable Object (export)
// and the browser (import). Uses standard Web Crypto PBKDF2-SHA256 (100,000 iterations — Cloudflare Workers cap) +
// AES-256-GCM. One salt is generated per export batch so PBKDF2 runs once per batch instead of once per token.

export const PORTABLE_PREFIX = 'cfm1:'
export const PBKDF2_ITERATIONS = 100_000
export const PASSPHRASE_MIN = 8
export const PASSPHRASE_MAX = 128

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Format token terenkripsi tidak valid.')
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export const isEncryptedToken = (value: string) => value.trim().startsWith(PORTABLE_PREFIX)

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

/** Encrypts a batch of plaintext tokens under `passphrase` (1 PBKDF2 derivation, unique 12-byte IV per token). */
export async function encryptPortableTokens(passphrase: string, tokens: string[]): Promise<string[]> {
  if (!tokens.length) return []
  const salt = new Uint8Array(new ArrayBuffer(16))
  crypto.getRandomValues(salt)
  const saltText = toBase64Url(salt)
  const key = await deriveKey(passphrase, salt, 'encrypt')
  const encoder = new TextEncoder()
  const out: string[] = []
  for (const token of tokens) {
    const iv = new Uint8Array(new ArrayBuffer(12))
    crypto.getRandomValues(iv)
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(token))
    out.push(`${PORTABLE_PREFIX}${saltText}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ct))}`)
  }
  return out
}

/** Decrypts a batch of `cfm1:...` tokens under `passphrase`, caching derived keys per salt. */
export async function decryptPortableTokens(passphrase: string, values: string[]): Promise<string[]> {
  const cache = new Map<string, Promise<CryptoKey>>()
  const decoder = new TextDecoder()
  const out: string[] = []
  for (const raw of values) {
    const trimmed = raw.trim()
    if (!trimmed.startsWith(PORTABLE_PREFIX)) throw new Error('Format token terenkripsi tidak valid.')
    const parts = trimmed.slice(PORTABLE_PREFIX.length).split('.')
    if (parts.length !== 3) throw new Error('Format token terenkripsi tidak valid.')
    const [saltText, ivText, ctText] = parts as [string, string, string]
    let keyPromise = cache.get(saltText)
    if (!keyPromise) {
      const salt = fromBase64Url(saltText)
      if (salt.length !== 16) throw new Error('Format token terenkripsi tidak valid.')
      keyPromise = deriveKey(passphrase, salt, 'decrypt')
      cache.set(saltText, keyPromise)
    }
    const iv = fromBase64Url(ivText)
    const ct = fromBase64Url(ctText)
    if (iv.length !== 12 || ct.length < 16) throw new Error('Format token terenkripsi tidak valid.')
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyPromise, ct)
      out.push(decoder.decode(plain))
    } catch {
      throw new Error('Passphrase salah atau data token terenkripsi rusak.')
    }
  }
  return out
}

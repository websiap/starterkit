// AES-256-GCM for secret settings. Stored form: `v1:<iv base64>:<ciphertext base64>`.
// The setting key is the additional authenticated data, so a ciphertext copied onto another key does not decrypt.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const KEY_FORMAT = /^[a-fA-F0-9]{64}$/
const STORED = /^v1:([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$/
const IV_BYTES = 12

/** True when `value` is a usable SETTINGS_KEY: 64 hex characters (32 bytes). */
export function settingsKeyUsable(value: unknown): value is string {
  return typeof value === 'string' && KEY_FORMAT.test(value)
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function importKey(keyHex: unknown): Promise<CryptoKey> {
  if (!settingsKeyUsable(keyHex)) throw new Error('SETTINGS_KEY must be set to 64 hex characters.')
  const raw = new Uint8Array(keyHex.match(/../g)!.map(byte => Number.parseInt(byte, 16)))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Throws when `keyHex` is not a usable SETTINGS_KEY. A fresh random IV is used for every call. */
export async function encryptSecret(keyHex: unknown, settingKey: string, plaintext: string): Promise<string> {
  const key = await importKey(keyHex)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(settingKey) }, key, encoder.encode(plaintext))
  return `v1:${toBase64(iv)}:${toBase64(new Uint8Array(data))}`
}

/** Throws when the key is unusable, the stored text is malformed, or authentication fails (wrong key, wrong setting key, tampering). */
export async function decryptSecret(keyHex: unknown, settingKey: string, stored: string): Promise<string> {
  const key = await importKey(keyHex)
  const parsed = STORED.exec(stored)
  if (!parsed) throw new Error('Malformed secret value.')
  const iv = fromBase64(parsed[1]!)
  if (iv.length !== IV_BYTES) throw new Error('Malformed secret value.')
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(settingKey) }, key, fromBase64(parsed[2]!))
  return decoder.decode(data)
}

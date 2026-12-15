// Bitwarden's key scheme in the browser (WebCrypto only), for /app/vault. The master password never leaves the page:
// master key = PBKDF2-SHA256(password, email, iterations); the server gets PBKDF2(master key, password, 1); the 64-byte
// user key is wrapped as EncString type 2 (AES-256-CBC + HMAC-SHA256) by the master key stretched with HKDF-Expand; the
// RSA-2048 private key (PKCS#8) is wrapped by the user key. Ported from scripts/register.ts (the spike's dev tool).

export const DEFAULT_ITERATIONS = 600_000
const text = new TextEncoder()

type Bytes = Uint8Array<ArrayBuffer>
const bytes = (value: string): Bytes => new Uint8Array(text.encode(value))
const toB64 = (value: Uint8Array) => btoa(String.fromCharCode(...value))
const fromB64 = (value: string): Bytes => Uint8Array.from(atob(value), char => char.charCodeAt(0))
const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

async function pbkdf2(secret: Bytes, salt: Bytes, iterations: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256))
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, data))
}

/** The master key stretched to 64 bytes (HKDF-Expand, one block each for `enc` and `mac`): what wraps the user key. */
async function stretch(masterKey: Bytes): Promise<Bytes> {
  return concat(await hmac(masterKey, concat(bytes('enc'), new Uint8Array([1]))), await hmac(masterKey, concat(bytes('mac'), new Uint8Array([1]))))
}

const masterKeyOf = (password: string, email: string, iterations: number) => pbkdf2(bytes(password), bytes(email.trim().toLowerCase()), iterations)

/** EncString type 2 of `plain` under a 64-byte key (32 to encrypt, 32 to authenticate). */
export async function encryptEncString(plain: Bytes, key: Bytes): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const aes = await crypto.subtle.importKey('raw', key.slice(0, 32), 'AES-CBC', false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aes, plain))
  const mac = await hmac(key.slice(32), concat(iv, ct))
  return `2.${toB64(iv)}|${toB64(ct)}|${toB64(mac)}`
}

/** The plaintext of an EncString type 2 under a 64-byte key. Throws when the MAC does not match (wrong key). */
export async function decryptEncString(value: string, key: Bytes): Promise<Bytes> {
  const match = /^2\.([^|]+)\|([^|]+)\|([^|]+)$/.exec(value)
  if (!match) throw new Error('Bukan EncString tipe 2.')
  const [iv, ct, mac] = [fromB64(match[1]!), fromB64(match[2]!), fromB64(match[3]!)]
  const expected = await hmac(key.slice(32), concat(iv, ct))
  if (expected.length !== mac.length || expected.some((byte, i) => byte !== mac[i])) throw new Error('Kata sandi utama salah.')
  const aes = await crypto.subtle.importKey('raw', key.slice(0, 32), 'AES-CBC', false, ['decrypt'])
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, aes, ct))
}

/** The master-password hash the server checks, in base64. */
export async function masterPasswordHash(password: string, email: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  return toB64(await pbkdf2(await masterKeyOf(password, email, iterations), bytes(password), 1))
}

/** The body of POST /api/vaultkit/setup (Bitwarden's register shape): new keys for a vault, made from the master password. */
export async function makeVaultKeys(password: string, email: string, iterations = DEFAULT_ITERATIONS) {
  const masterKey = await masterKeyOf(password, email, iterations)
  const userKey = crypto.getRandomValues(new Uint8Array(64))
  const pair = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['encrypt', 'decrypt'])
  const publicKey = toB64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)))
  const privateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  return {
    masterPasswordHash: toB64(await pbkdf2(masterKey, bytes(password), 1)),
    key: await encryptEncString(userKey, await stretch(masterKey)),
    kdf: 0 as const,
    kdfIterations: iterations,
    keys: { publicKey, encryptedPrivateKey: await encryptEncString(privateKey, userKey) },
  }
}

/** The 64-byte user key from its wrapped form (`Key`), with the master password. Throws on a wrong password. */
export async function openUserKey(protectedKey: string, password: string, email: string, iterations = DEFAULT_ITERATIONS): Promise<Bytes> {
  return decryptEncString(protectedKey, await stretch(await masterKeyOf(password, email, iterations)))
}

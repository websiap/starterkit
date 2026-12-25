// Bitwarden's key scheme in the browser (WebCrypto only), for the vault page (/app). The master password never leaves the page:
// master key = PBKDF2-SHA256(password, email, iterations); the server gets PBKDF2(master key, password, 1); the 64-byte
// user key is wrapped as EncString type 2 (AES-256-CBC + HMAC-SHA256) by the master key stretched with HKDF-Expand; the
// RSA-2048 private key (PKCS#8) is wrapped by the user key. Ported from scripts/register.ts (the spike's dev tool).

export const DEFAULT_ITERATIONS = 600_000
/** Bitwarden's own minimum for a master password. */
export const MASTER_MIN = 12
const text = new TextEncoder()

type Bytes = Uint8Array<ArrayBuffer>
const bytes = (value: string): Bytes => new Uint8Array(text.encode(value))
const toB64 = (value: Uint8Array) => {
  let binary = ''
  for (const byte of value) binary += String.fromCharCode(byte) // no spread: a long note has too many bytes for arguments
  return btoa(binary)
}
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

/** A 64-byte Bitwarden key (32 bytes to encrypt, 32 to authenticate) that WebCrypto holds: its bytes cannot be read back. */
export type VaultKey = { enc: CryptoKey; mac: CryptoKey }

export async function vaultKey(raw: Bytes): Promise<VaultKey> {
  if (raw.length !== 64) throw new Error('Kunci harus 64 byte.')
  return {
    enc: await crypto.subtle.importKey('raw', raw.slice(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt']),
    mac: await crypto.subtle.importKey('raw', raw.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
  }
}

/** EncString type 2 of `plain`. */
export async function encryptWith(plain: Bytes, key: VaultKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key.enc, plain))
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, concat(iv, ct)))
  return `2.${toB64(iv)}|${toB64(ct)}|${toB64(mac)}`
}

/** The plaintext of an EncString type 2. Throws on another type and when the MAC does not match (wrong key, changed data). */
export async function decryptWith(value: string, key: VaultKey): Promise<Bytes> {
  const match = /^2\.([^|]+)\|([^|]+)\|([^|]+)$/.exec(value)
  if (!match) throw new Error('Bukan EncString tipe 2.')
  const [iv, ct, mac] = [fromB64(match[1]!), fromB64(match[2]!), fromB64(match[3]!)]
  if (!await crypto.subtle.verify('HMAC', key.mac, mac, concat(iv, ct))) throw new Error('Kunci salah atau data berubah.')
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key.enc, ct))
}

export const encryptText = (value: string, key: VaultKey) => encryptWith(bytes(value), key)
export const decryptText = async (value: string, key: VaultKey) => new TextDecoder('utf-8', { fatal: true }).decode(await decryptWith(value, key))

export const encryptEncString = async (plain: Bytes, key: Bytes) => encryptWith(plain, await vaultKey(key))
export const decryptEncString = async (value: string, key: Bytes) => decryptWith(value, await vaultKey(key))

/** The key of a password-protected export. Bitwarden uses the salt's text as it is, without decoding it. */
export const makeFileKey = async (password: string, salt: string, iterations: number) => vaultKey(await stretch(await pbkdf2(bytes(password), bytes(salt), iterations)))

/** SHA-256 in base64: the `uriChecksum` of a login's website. */
export const sha256B64 = async (value: string) => toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(value))))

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

/**
 * What unlocking needs from a master password, derived once: the hash that proves it to the server, and `open`, which
 * unwraps the user key the server then gives.
 */
export async function unlockWith(password: string, email: string, iterations: number) {
  const masterKey = await masterKeyOf(password, email, iterations)
  const wrapping = await vaultKey(await stretch(masterKey))
  return {
    hash: toB64(await pbkdf2(masterKey, bytes(password), 1)),
    open: async (protectedKey: string) => vaultKey(await decryptWith(protectedKey, wrapping)),
    /**
     * The same user key wrapped with `password` instead, and that password's hash. The result is opened again from nothing but
     * the new password before it is given out: once stored, it is the only way to the vault.
     */
    async rewrap(protectedKey: string, password: string, nextIterations: number) {
      const userKey = await decryptWith(protectedKey, wrapping)
      if (userKey.length !== 64) throw new Error('Kunci harus 64 byte.')
      const nextMaster = await masterKeyOf(password, email, nextIterations)
      const key = await encryptEncString(userKey, await stretch(nextMaster))
      const again = await openUserKey(key, password, email, nextIterations)
      if (toB64(again) !== toB64(userKey)) throw new Error('Kunci baru tidak bisa dibuka lagi. Tidak ada yang diubah.')
      return { hash: toB64(await pbkdf2(nextMaster, bytes(password), 1)), key }
    },
  }
}

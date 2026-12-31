// WebCrypto Ed25519 signing/verification and OpenSSH public key encoding
// compatible with Beszel's `golang.org/x/crypto/ssh` Ed25519 signature check.

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

const ED25519_ALGO = { name: 'Ed25519' } as const
const SSH_ED25519_TYPE = 'ssh-ed25519'

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer
}

function writeSshString(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + data.byteLength)
  new DataView(out.buffer).setUint32(0, data.byteLength, false)
  out.set(data, 4)
  return out
}

function readSshString(buf: Uint8Array, offset: number): { value: Uint8Array; next: number } {
  if (offset + 4 > buf.byteLength) throw new Error('Truncated OpenSSH key')
  const len = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(offset, false)
  const start = offset + 4
  const end = start + len
  if (end > buf.byteLength) throw new Error('Truncated OpenSSH key payload')
  return { value: buf.slice(start, end), next: end }
}

/** Formats a raw 32-byte Ed25519 public key as an OpenSSH authorized_keys line. */
export function encodeOpenSshEd25519PublicKey(rawPublicKey: Uint8Array): string {
  if (rawPublicKey.byteLength !== 32) {
    throw new RangeError(`Ed25519 raw public key must be 32 bytes, got ${rawPublicKey.byteLength}`)
  }
  const typeBytes = writeSshString(textEncoder.encode(SSH_ED25519_TYPE))
  const keyBytes = writeSshString(rawPublicKey)
  const blob = new Uint8Array(typeBytes.byteLength + keyBytes.byteLength)
  blob.set(typeBytes, 0)
  blob.set(keyBytes, typeBytes.byteLength)
  return `${SSH_ED25519_TYPE} ${bytesToBase64(blob)}`
}

/** Extracts the raw 32-byte Ed25519 public key from an OpenSSH authorized_keys line. */
export function parseOpenSshEd25519PublicKey(line: string): Uint8Array {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 2 || parts[0] !== SSH_ED25519_TYPE) {
    throw new Error('Expected ssh-ed25519 OpenSSH public key')
  }
  const blob = base64ToBytes(parts[1]!)
  const typePart = readSshString(blob, 0)
  if (textDecoder.decode(typePart.value) !== SSH_ED25519_TYPE) {
    throw new Error('Mismatched key type inside OpenSSH public key blob')
  }
  const keyPart = readSshString(blob, typePart.next)
  if (keyPart.value.byteLength !== 32 || keyPart.next !== blob.byteLength) {
    throw new Error('Invalid Ed25519 public key length in OpenSSH blob')
  }
  return keyPart.value
}

export type HubKeyPair = {
  privateKeyPkcs8: string
  publicKeySsh: string
}

/** Generates a new Ed25519 keypair using WebCrypto, returning PKCS#8 private key and OpenSSH public key. */
export async function generateHubEd25519Keypair(): Promise<HubKeyPair> {
  const pair = await crypto.subtle.generateKey(ED25519_ALGO, true, ['sign', 'verify']) as CryptoKeyPair
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return {
    privateKeyPkcs8: bytesToBase64(pkcs8),
    publicKeySsh: encodeOpenSshEd25519PublicKey(rawPub),
  }
}

/** Imports a base64 PKCS#8 Ed25519 private key as a non-extractable WebCrypto signing key. */
export async function importEd25519PrivateKey(privateKeyPkcs8: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('pkcs8', toArrayBuffer(base64ToBytes(privateKeyPkcs8)), ED25519_ALGO, false, ['sign'])
}

/** Signs bytes with an already-imported Ed25519 CryptoKey, returning the raw 64-byte signature (ssh.Signature.Blob). */
export async function signEd25519WithKey(key: CryptoKey, message: string | Uint8Array): Promise<Uint8Array> {
  const data = typeof message === 'string' ? textEncoder.encode(message) : message
  return new Uint8Array(await crypto.subtle.sign(ED25519_ALGO, key, toArrayBuffer(data)))
}

/** Signs bytes with a PKCS#8 Ed25519 private key, returning the raw 64-byte signature (ssh.Signature.Blob). */
export async function signEd25519(privateKeyPkcs8: string, message: string | Uint8Array): Promise<Uint8Array> {
  const key = await importEd25519PrivateKey(privateKeyPkcs8)
  return signEd25519WithKey(key, message)
}

/** Verifies a raw 64-byte Ed25519 signature against an OpenSSH `ssh-ed25519` public key. */
export async function verifyEd25519(publicKeySsh: string, message: string | Uint8Array, signature: Uint8Array): Promise<boolean> {
  const rawPub = parseOpenSshEd25519PublicKey(publicKeySsh)
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(rawPub), ED25519_ALGO, false, ['verify'])
  const data = typeof message === 'string' ? textEncoder.encode(message) : message
  return crypto.subtle.verify(ED25519_ALGO, key, toArrayBuffer(signature), toArrayBuffer(data))
}

/** SHA-256 hex digest (used to store token hashes instead of raw tokens). */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

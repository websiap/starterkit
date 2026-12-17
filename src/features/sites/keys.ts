// A site's Ed25519 key pair (SPEC decision 8). The site keeps only the public key; the dashboard keeps the private key
// encrypted with SETTINGS_KEY. Formats match the connector: public key raw, private key PKCS #8, both base64.
import { decryptSecret, encryptSecret } from '@/features/settings/crypto'

const ED25519 = { name: 'Ed25519' }

const toBase64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))

/** The additional authenticated data ties an encrypted private key to its public key. */
const aad = (publicKey: string) => `sit_sites.private_key:${publicKey}`

/** Throws when SETTINGS_KEY is unusable. */
export async function makeKeyPair(settingsKey: unknown): Promise<{ publicKey: string; privateKeyEnc: string }> {
  const pair = await crypto.subtle.generateKey(ED25519, true, ['sign', 'verify']) as CryptoKeyPair
  const publicKey = toBase64(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer)
  const privateKey = toBase64(await crypto.subtle.exportKey('pkcs8', pair.privateKey) as ArrayBuffer)
  return { publicKey, privateKeyEnc: await encryptSecret(settingsKey, aad(publicKey), privateKey) }
}

/** The key that signs a site's commands. Throws when the stored key does not belong to `publicKey` or was altered. */
export async function signingKey(settingsKey: unknown, publicKey: string, privateKeyEnc: string): Promise<CryptoKey> {
  const privateKey = await decryptSecret(settingsKey, aad(publicKey), privateKeyEnc)
  return crypto.subtle.importKey('pkcs8', fromBase64(privateKey), ED25519, false, ['sign'])
}

// WebCrypto helpers and AES-GCM wrappers for Flowkit secrets (connections & webhook signing).
// Reuses the starter's SETTINGS_KEY AES-GCM implementation from @/features/settings/crypto.
import { decryptSecret, encryptSecret } from '@/features/settings/crypto'
import type { JsonObject } from './contract'

const encoder = new TextEncoder()

export const toHex = (bytes: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')

export const randomHex = (bytes: number): string =>
  toHex(crypto.getRandomValues(new Uint8Array(bytes)))

export function randomId(length: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  return [...crypto.getRandomValues(new Uint8Array(length))]
    .map(b => alphabet[b % alphabet.length])
    .join('')
}

export const sha256Hex = async (text: string): Promise<string> =>
  toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))

export async function hmacSha256Hex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

export function timingSafeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a)
  const right = encoder.encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!
  return diff === 0
}

const connectionAad = (userId: number, appKey: string) => `flowkit.connection.${userId}.${appKey}`
const hookSecretAad = (userId: number, hookToken: string) => `flowkit.hook.${userId}.${hookToken}`

export async function encryptConnectionCredentials(
  settingsKey: unknown,
  userId: number,
  appKey: string,
  credentials: Record<string, unknown>,
): Promise<string> {
  return encryptSecret(settingsKey, connectionAad(userId, appKey), JSON.stringify(credentials))
}

export async function decryptConnectionCredentials(
  settingsKey: unknown,
  userId: number,
  appKey: string,
  ciphertext: string,
): Promise<Record<string, unknown>> {
  const plain = await decryptSecret(settingsKey, connectionAad(userId, appKey), ciphertext)
  const parsed = JSON.parse(plain)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Stored connection credentials are not an object.')
  }
  return parsed as Record<string, unknown>
}

export async function encryptHookSecret(
  settingsKey: unknown,
  userId: number,
  hookToken: string,
  secret: string,
): Promise<string> {
  return encryptSecret(settingsKey, hookSecretAad(userId, hookToken), secret)
}

export async function decryptHookSecret(
  settingsKey: unknown,
  userId: number,
  hookToken: string,
  ciphertext: string,
): Promise<string> {
  return decryptSecret(settingsKey, hookSecretAad(userId, hookToken), ciphertext)
}

/** Produce safe masked preview metadata from credential keys without exposing secret values. */
export function maskCredentialsMeta(
  credentials: Record<string, unknown>,
  extraMeta: JsonObject = {},
): JsonObject {
  const masked: Record<string, string> = {}
  for (const [k, v] of Object.entries(credentials)) {
    if (typeof v !== 'string') continue
    if (v.length <= 4) masked[k] = '••••'
    else masked[k] = `••••${v.slice(-4)}`
  }
  return { ...extraMeta, fields: Object.keys(credentials), masked }
}

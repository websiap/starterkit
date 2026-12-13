// Shared channel utilities: WebCrypto HMAC-SHA256 verification, Telegram token masking, and reply dispatcher.
import type { ChannelConfig, ChannelId } from '../contract'

const encoder = new TextEncoder()

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function verifySha256Signature(rawMessage: string, headerValue: string | null | undefined, secret: string): Promise<boolean> {
  if (!secret || !headerValue) return false
  const received = headerValue.startsWith('sha256=') ? headerValue.slice(7).trim().toLowerCase() : headerValue.trim().toLowerCase()
  if (!received) return false
  const expected = await hmacSha256Hex(secret, rawMessage)
  return timingSafeEqualStr(expected, received)
}

/** Mask Telegram bot token inside file URLs before storing in DB. */
export function maskTelegramToken(url: string): string {
  return url.replace(/\/file\/bot[^/]+\//i, '/file/bot<TELEGRAM_TOKEN>/')
}

export function unmaskTelegramToken(url: string, token: string): string {
  if (!token) return url
  return url.replace('/file/bot<TELEGRAM_TOKEN>/', `/file/bot${token}/`)
}

export const sleepMs = (ms: number) => (ms > 0 ? new Promise<void>(r => setTimeout(r, ms)) : Promise.resolve())

export interface SendReplyInput {
  channel: ChannelId
  channelUserId: string
  chunks: string[]
  interChunkDelayMs?: number
}

export interface ChannelAdapter {
  id: ChannelId
  sendReply(input: SendReplyInput, cfg: ChannelConfig, fetchImpl?: typeof fetch): Promise<void>
}
